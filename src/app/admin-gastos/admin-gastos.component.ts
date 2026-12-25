import { Component, ElementRef, Injector, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { ErrorAdminApi, esMes, esTextoLibre, mensajeApi, mesActualEcuador } from '../admin-ventas/api-comun';
import { AdminGastosService, Gasto, NuevoGasto, PaginaGastos, TIPOS_GASTO, TipoGasto, esMontoGastoValido } from './admin-gastos.service';

@Component({
  selector: 'app-admin-gastos',
  imports: [],
  templateUrl: './admin-gastos.component.html',
  styleUrl: './admin-gastos.component.scss',
})
export class AdminGastosComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminGastosService(() => this.token());
  private readonly injector = inject(Injector);
  readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly tipos = TIPOS_GASTO;
  readonly ocupado = signal(false);
  readonly errorRegistro = signal('');
  readonly resultado = signal<Gasto | null>(null);
  readonly pendiente = signal<NuevoGasto | null>(null);
  readonly mesActual = mesActualEcuador();

  readonly mes = signal(mesActualEcuador());
  readonly tipoFiltro = signal<TipoGasto | ''>('');
  readonly estadoLista = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly errorLista = signal('');
  readonly lista = signal<PaginaGastos | null>(null);
  private secuencia = 0;

  ngOnInit(): void { void this.cargarLista(); }

  fecha(valor: string): string {
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(instante);
  }

  etiquetaTipo(tipo: TipoGasto): string {
    return this.tipos.find(t => t.valor === tipo)?.etiqueta ?? tipo;
  }

  private fallo(error: unknown, destino: 'registro' | 'lista'): void {
    const mensaje = mensajeApi(error);
    if (destino === 'registro') this.errorRegistro.set(mensaje);
    else this.errorLista.set(mensaje);
    if (error instanceof ErrorAdminApi && error.estado === 401) {
      this.lista.set(null);
      this.pendiente.set(null);
      this.resultado.set(null);
      this.sesionVencida.emit();
    }
  }

  prepararGasto(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    if (this.ocupado()) return;
    this.errorRegistro.set('');
    this.resultado.set(null);
    const datos = new FormData(evento.target as HTMLFormElement);
    const tipo = this.tipos.find(t => t.valor === String(datos.get('tipo') ?? ''));
    const mes = String(datos.get('mes') ?? '').trim();
    const monto = String(datos.get('monto') ?? '').trim();
    const descripcion = String(datos.get('descripcion') ?? '').trim();
    if (!tipo) {
      this.errorRegistro.set('Seleccione el tipo de gasto: combustible o transporte.');
      return;
    }
    if (!esMes(mes)) {
      this.errorRegistro.set('Indique un mes válido.');
      return;
    }
    if (!esMontoGastoValido(monto)) {
      this.errorRegistro.set('El monto debe ser mayor que 0, con hasta dos decimales (use punto).');
      return;
    }
    if (descripcion !== '' && !esTextoLibre(descripcion, 255)) {
      this.errorRegistro.set('La descripción admite hasta 255 caracteres sin caracteres de control.');
      return;
    }
    this.pendiente.set({ tipo: tipo.valor, mes, monto, ...(descripcion !== '' ? { descripcion } : {}) });
    dialogo.showModal();
  }

  cancelarGasto(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.pendiente.set(null);
  }

  async confirmarGasto(dialogo: HTMLDialogElement, formulario?: HTMLFormElement): Promise<void> {
    const nuevo = this.pendiente();
    if (!nuevo || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorRegistro.set('');
    try {
      const gasto = await this.servicio.registrar(nuevo);
      this.resultado.set(gasto);
      formulario?.reset();
      const campoMes = formulario?.elements.namedItem('mes');
      if (campoMes instanceof HTMLInputElement) campoMes.value = nuevo.mes;
      this.pendiente.set(null);
      dialogo.close();
      afterNextRender(() => this.titulo()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      this.fallo(error, 'registro');
      this.pendiente.set(null);
      dialogo.close();
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
    if (this.resultado()) void this.cargarLista();
  }

  cambiarMes(evento: Event): void { this.mes.set((evento.target as HTMLInputElement).value); }
  cambiarTipo(evento: Event): void { this.tipoFiltro.set((evento.target as HTMLSelectElement).value as TipoGasto | ''); }

  async cargarLista(pagina = 1): Promise<void> {
    const n = ++this.secuencia;
    this.estadoLista.set('cargando');
    this.errorLista.set('');
    try {
      const resultado = await this.servicio.listar({ mes: this.mes(), pagina, limite: 20, ...(this.tipoFiltro() ? { tipo: this.tipoFiltro() as TipoGasto } : {}) });
      if (n !== this.secuencia) return;
      this.lista.set(resultado);
      this.estadoLista.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      this.lista.set(null);
      this.estadoLista.set(error instanceof ErrorAdminApi && error.estado === 403 ? 'sin_permiso' : 'error');
      this.fallo(error, 'lista');
    }
  }

  hayAnterior(): boolean { return (this.lista()?.paginacion.pagina ?? 1) > 1; }

  haySiguiente(): boolean {
    const p = this.lista()?.paginacion;
    return p !== undefined && p.pagina * p.limite < p.total;
  }
}
