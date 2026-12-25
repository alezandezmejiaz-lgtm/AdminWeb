import { Component, ElementRef, Injector, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { ErrorAdminApi, esEntero, esTextoLibre, generarClave, mensajeApi, mesActualEcuador } from '../admin-ventas/api-comun';
import { AdminPerdidasService, CAUSAS_PERDIDA, CausaPerdida, NuevaPerdida, PaginaPerdidas, ResultadoPerdida } from './admin-perdidas.service';

export interface ProductoPerdida { readonly id: string; readonly name: string }

@Component({
  selector: 'app-admin-perdidas',
  imports: [],
  templateUrl: './admin-perdidas.component.html',
  styleUrl: './admin-perdidas.component.scss',
})
export class AdminPerdidasComponent implements OnInit {
  readonly token = input.required<string>();
  readonly productos = input<readonly ProductoPerdida[]>([]);
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminPerdidasService(() => this.token());
  private readonly injector = inject(Injector);
  readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly causas = CAUSAS_PERDIDA;
  readonly ocupado = signal(false);
  readonly errorRegistro = signal('');
  readonly resultado = signal<{ nombre: string; datos: ResultadoPerdida } | null>(null);
  readonly pendiente = signal<{ nombre: string; datos: NuevaPerdida } | null>(null);
  private claveIntento: { clave: string; cuerpo: string } | null = null;

  readonly mes = signal(mesActualEcuador());
  readonly estadoLista = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly errorLista = signal('');
  readonly lista = signal<PaginaPerdidas | null>(null);
  private secuencia = 0;

  ngOnInit(): void { void this.cargarLista(); }

  fecha(valor: string): string {
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(instante);
  }

  etiquetaCausa(causa: CausaPerdida): string {
    return this.causas.find(c => c.valor === causa)?.etiqueta ?? causa;
  }

  private fallo(error: unknown, destino: 'registro' | 'lista'): void {
    const mensaje = mensajeApi(error);
    if (destino === 'registro') this.errorRegistro.set(mensaje);
    else this.errorLista.set(mensaje);
    if (error instanceof ErrorAdminApi && error.estado === 401) {
      this.lista.set(null);
      this.pendiente.set(null);
      this.resultado.set(null);
      this.claveIntento = null;
      this.sesionVencida.emit();
    }
  }

  prepararPerdida(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    if (this.ocupado()) return;
    this.errorRegistro.set('');
    this.resultado.set(null);
    const datos = new FormData(evento.target as HTMLFormElement);
    const producto = this.productos().find(p => p.id === String(datos.get('producto') ?? ''));
    const causa = CAUSAS_PERDIDA.find(c => c.valor === String(datos.get('causa') ?? ''));
    const cantidadTexto = String(datos.get('cantidad') ?? '').trim();
    const cantidad = Number(cantidadTexto);
    const observacion = String(datos.get('observacion') ?? '').trim();
    if (!producto) {
      this.errorRegistro.set('Seleccione un producto del catálogo.');
      return;
    }
    if (!causa) {
      this.errorRegistro.set('Seleccione la causa: dañado, roto o caducado.');
      return;
    }
    if (!/^\d{1,7}$/.test(cantidadTexto) || !esEntero(cantidad) || cantidad < 1 || cantidad > 1000000) {
      this.errorRegistro.set('La cantidad debe ser un número entero entre 1 y 1 000 000.');
      return;
    }
    if (observacion !== '' && !esTextoLibre(observacion, 200)) {
      this.errorRegistro.set('La observación admite hasta 200 caracteres sin caracteres de control.');
      return;
    }
    const nueva: NuevaPerdida = { id_producto: producto.id, causa: causa.valor, cantidad, ...(observacion !== '' ? { observacion } : {}) };
    const cuerpo = JSON.stringify(nueva);
    if (this.claveIntento?.cuerpo !== cuerpo) this.claveIntento = { clave: generarClave(), cuerpo };
    this.pendiente.set({ nombre: producto.name, datos: nueva });
    dialogo.showModal();
  }

  cancelarPerdida(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.pendiente.set(null);
  }

  async confirmarPerdida(dialogo: HTMLDialogElement, formulario?: HTMLFormElement): Promise<void> {
    const pendiente = this.pendiente();
    if (!pendiente || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorRegistro.set('');
    const cuerpo = JSON.stringify(pendiente.datos);
    if (this.claveIntento?.cuerpo !== cuerpo) this.claveIntento = { clave: generarClave(), cuerpo };
    try {
      const datos = await this.servicio.registrar(pendiente.datos, this.claveIntento.clave);
      this.resultado.set({ nombre: pendiente.nombre, datos });
      this.claveIntento = null;
      formulario?.reset();
      this.pendiente.set(null);
      dialogo.close();
      afterNextRender(() => this.titulo()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      this.fallo(error, 'registro');
      if (error instanceof ErrorAdminApi && error.estado < 500) this.claveIntento = null;
      this.pendiente.set(null);
      dialogo.close();
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
    if (this.resultado()) void this.cargarLista();
  }

  cambiarMes(evento: Event): void { this.mes.set((evento.target as HTMLInputElement).value); }

  async cargarLista(pagina = 1): Promise<void> {
    const n = ++this.secuencia;
    this.estadoLista.set('cargando');
    this.errorLista.set('');
    try {
      const resultado = await this.servicio.listar({ mes: this.mes(), pagina, limite: 20 });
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
