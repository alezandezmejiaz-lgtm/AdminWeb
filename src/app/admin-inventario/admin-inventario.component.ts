import { Component, ElementRef, Injector, OnDestroy, OnInit, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminInventarioService, ErrorInventarioApi, EstadoExistencia, Existencia, PaginaExistencias, PaginaMovimientos, TipoManual, mensajeInventario } from './admin-inventario.service';
import { EventosCatalogoService } from '../panel/eventos-catalogo.service';

type Operacion = TipoManual | 'minimo';

const ESTADOS: Record<EstadoExistencia, string> = {
  agotado: 'Agotado',
  bajo_minimo: 'Bajo mínimo',
  disponible: 'Disponible',
};

@Component({
  selector: 'app-admin-inventario',
  imports: [],
  templateUrl: './admin-inventario.component.html',
  styleUrl: './admin-inventario.component.scss',
})
export class AdminInventarioComponent implements OnInit, OnDestroy {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminInventarioService(() => this.token());
  private readonly injector = inject(Injector);
  private readonly eventos = inject(EventosCatalogoService);
  private cancelarEventos?: () => void;
  readonly tituloDetalle = viewChild<ElementRef<HTMLElement>>('tituloDetalle');
  readonly tituloListado = viewChild<ElementRef<HTMLElement>>('tituloListado');
  readonly pagina = signal<PaginaExistencias | null>(null);
  readonly historial = signal<PaginaMovimientos | null>(null);
  readonly producto = signal<Existencia | null>(null);
  readonly paginaActual = signal(1);
  readonly paginaHistorial = signal(1);
  readonly estado = signal<EstadoExistencia | ''>('');
  readonly q = signal('');
  readonly cargando = signal(false);
  readonly cargandoHistorial = signal(false);
  readonly ocupado = signal(false);
  readonly operacion = signal<Operacion | null>(null);
  readonly error = signal('');
  readonly errorConfirmacion = signal('');
  readonly aviso = signal('');
  readonly nuevos = signal(false);
  readonly etiquetas = ESTADOS;
  readonly ultimaPagina = computed(() => Math.max(1, Math.ceil((this.pagina()?.total ?? 0) / (this.pagina()?.limite || 20))));
  readonly ultimaPaginaHistorial = computed(() => Math.max(1, Math.ceil((this.historial()?.total ?? 0) / (this.historial()?.limite || 20))));
  private secuenciaLista = 0;
  private secuenciaHistorial = 0;
  private refrescoEnCurso: Promise<void> | null = null;

  ngOnInit(): void {
    void this.cargarLista();
    this.cancelarEventos = this.eventos.escuchar('catalogo', () => {
      if (this.operacion() || this.ocupado()) this.nuevos.set(true);
      else void this.refrescar();
    });
  }

  ngOnDestroy(): void { this.cancelarEventos?.(); }

  private async refrescar(): Promise<void> {
    if (this.refrescoEnCurso) return this.refrescoEnCurso;
    const trabajo = (async () => {
      await this.cargarLista(false);
      if (this.operacion() || this.ocupado()) { this.nuevos.set(true); return; }
      const seleccionado = this.producto();
      if (seleccionado) {
        const vigente = this.pagina()?.existencias.find(item => item.id_producto === seleccionado.id_producto);
        if (vigente) this.producto.set(vigente);
        await this.cargarMovimientos(false);
      }
    })();
    this.refrescoEnCurso = trabajo;
    try { await trabajo; } finally {
      if (this.refrescoEnCurso === trabajo) this.refrescoEnCurso = null;
      if (this.nuevos() && !this.operacion() && !this.ocupado()) this.aplicarPendientes();
    }
  }

  private aplicarPendientes(): void {
    if (!this.nuevos() || this.refrescoEnCurso) return;
    this.nuevos.set(false);
    void this.refrescar();
  }

  fechaLocal(fecha: string): string {
    const instante = new Date(fecha);
    if (Number.isNaN(instante.getTime())) return 'Fecha no disponible';
    return new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'medium', timeStyle: 'short' }).format(instante);
  }

  private fallo(error: unknown): void {
    if (error instanceof ErrorInventarioApi && error.estado === 401) {
      this.pagina.set(null);
      this.historial.set(null);
      this.producto.set(null);
      this.sesionVencida.emit();
      return;
    }
    if (error instanceof ErrorInventarioApi && error.estado === 403) {
      this.pagina.set(null);
      this.historial.set(null);
      this.producto.set(null);
    }
    this.error.set(mensajeInventario(error));
  }

  async cargarLista(limpiarMensajes = true): Promise<void> {
    const n = ++this.secuenciaLista;
    this.cargando.set(true);
    if (limpiarMensajes) this.pagina.set(null);
    if (limpiarMensajes) this.error.set('');
    try {
      const pagina = await this.servicio.listar({ pagina: this.paginaActual(), limite: 20, ...(this.estado() ? { estado: this.estado() as EstadoExistencia } : {}), ...(this.q() ? { q: this.q() } : {}) });
      if (n === this.secuenciaLista) this.pagina.set(pagina);
    } catch (error) {
      if (n === this.secuenciaLista) this.fallo(error);
    } finally {
      if (n === this.secuenciaLista) this.cargando.set(false);
    }
  }

  filtrar(evento: Event): void {
    evento.preventDefault();
    const datos = new FormData(evento.target as HTMLFormElement);
    const q = String(datos.get('q') ?? '').trim();
    if (q.length > 100) { this.error.set('La búsqueda admite hasta 100 caracteres.'); return; }
    this.estado.set(String(datos.get('estado') ?? '') as EstadoExistencia | '');
    this.q.set(q);
    this.paginaActual.set(1);
    void this.cargarLista();
  }

  cambiarPagina(numero: number): void {
    if (numero < 1 || numero > this.ultimaPagina()) return;
    this.paginaActual.set(numero);
    void this.cargarLista();
  }

  abrir(existencia: Existencia): void {
    if (this.ocupado()) return;
    this.producto.set(existencia);
    this.paginaHistorial.set(1);
    this.error.set('');
    void this.cargarMovimientos();
    afterNextRender(() => this.tituloDetalle()?.nativeElement.focus(), { injector: this.injector });
  }

  volver(): void {
    if (this.ocupado()) return;
    ++this.secuenciaHistorial;
    this.producto.set(null);
    this.historial.set(null);
    this.error.set('');
    afterNextRender(() => this.tituloListado()?.nativeElement.focus(), { injector: this.injector });
  }

  async cargarMovimientos(limpiarMensajes = true): Promise<void> {
    const producto = this.producto();
    if (!producto) return;
    const n = ++this.secuenciaHistorial;
    this.cargandoHistorial.set(true);
    if (limpiarMensajes) this.historial.set(null);
    if (limpiarMensajes) this.error.set('');
    try {
      const historial = await this.servicio.movimientos(producto.id_producto, this.paginaHistorial());
      if (n === this.secuenciaHistorial && this.producto()?.id_producto === producto.id_producto) this.historial.set(historial);
    } catch (error) {
      if (n === this.secuenciaHistorial) this.fallo(error);
    } finally {
      if (n === this.secuenciaHistorial) this.cargandoHistorial.set(false);
    }
  }

  cambiarPaginaHistorial(numero: number): void {
    if (numero < 1 || numero > this.ultimaPaginaHistorial()) return;
    this.paginaHistorial.set(numero);
    void this.cargarMovimientos();
  }

  preparar(dialogo: HTMLDialogElement, operacion: Operacion): void {
    if (!this.producto() || this.ocupado()) return;
    this.errorConfirmacion.set('');
    this.operacion.set(operacion);
    dialogo.showModal();
  }

  cerrar(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.querySelector('form')?.reset();
    this.operacion.set(null);
    dialogo.close();
    this.aplicarPendientes();
  }

  alCerrar(): void {
    this.operacion.set(null);
    if (!this.ocupado()) this.aplicarPendientes();
  }

  private numero(texto: string, operacion: Operacion): number | null {
    const formato = operacion === 'ajuste' ? /^-?[1-9]\d{0,6}$/ : operacion === 'minimo' ? /^(0|[1-9]\d{0,6})$/ : /^[1-9]\d{0,6}$/;
    if (!formato.test(texto)) return null;
    const valor = Number(texto);
    return Number.isSafeInteger(valor) && Math.abs(valor) <= 1_000_000 ? valor : null;
  }

  async confirmar(evento: Event, dialogo: HTMLDialogElement): Promise<void> {
    evento.preventDefault();
    const producto = this.producto();
    const operacion = this.operacion();
    if (!producto || !operacion || this.ocupado()) return;
    const formulario = evento.target as HTMLFormElement;
    const datos = new FormData(formulario);
    const cantidad = this.numero(String(datos.get(operacion === 'ajuste' ? 'cambio' : operacion === 'minimo' ? 'stock_minimo' : 'cantidad') ?? ''), operacion);
    const motivo = String(datos.get('motivo') ?? '').trim();
    if (cantidad === null || (operacion === 'ajuste' && !motivo) || (motivo && (Array.from(motivo).length > 255 || /[\u0000-\u001f\u007f]/u.test(motivo)))) {
      this.errorConfirmacion.set('Indique una cantidad entera válida (máximo 1.000.000) y un motivo para el ajuste.');
      return;
    }
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorConfirmacion.set('');
    this.error.set('');
    this.aviso.set('');
    try {
      if (operacion === 'minimo') {
        const resultado = await this.servicio.minimo(producto.id_producto, cantidad);
        this.producto.set({ ...producto, stock_minimo: resultado.stock_minimo, stock_actual: resultado.stock_actual, estado: resultado.estado });
        this.aviso.set(resultado.cambio ? 'Mínimo actualizado según el servidor.' : 'El mínimo ya tenía ese valor.');
        if (resultado.alerta) this.aviso.set(`${this.aviso()} Se alcanzó el mínimo: revise el inventario.`);
      } else {
        const resultado = operacion === 'entrada' ? await this.servicio.entrada(producto.id_producto, cantidad, motivo || undefined) : operacion === 'salida' ? await this.servicio.salida(producto.id_producto, cantidad, motivo || undefined) : await this.servicio.ajuste(producto.id_producto, cantidad, motivo);
        this.producto.set({ ...producto, stock_actual: resultado.stock_actual, stock_minimo: resultado.stock_minimo, estado: resultado.estado });
        this.aviso.set(resultado.repetida ? 'El servidor indicó que esta operación ya estaba registrada.' : 'Movimiento registrado según el servidor.');
        if (resultado.alerta) this.aviso.set(`${this.aviso()} Se alcanzó el mínimo: revise el inventario.`);
      }
      formulario.reset();
      dialogo.close();
      this.operacion.set(null);
      this.paginaHistorial.set(1);
      await Promise.all([this.cargarLista(false), this.cargarMovimientos(false)]);
    } catch (error) {
      this.fallo(error);
      if (error instanceof ErrorInventarioApi && (error.estado === 401 || error.estado === 403 || error.estado === 503)) {
        dialogo.close();
        this.operacion.set(null);
      } else {
        this.errorConfirmacion.set(mensajeInventario(error));
      }
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
      if (!this.operacion()) this.aplicarPendientes();
    }
  }
}
