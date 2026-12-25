import { Component, ElementRef, Injector, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminSoporteService, DestinoEstado, DetalleSolicitud, ErrorSoporteApi, EstadoSoporte, FiltrosSoporte, MAXIMO_MENSAJE, PaginaSolicitudes, esMensajeValido, esMesValido, mensajeSoporte } from './admin-soporte.service';

@Component({
  selector: 'app-admin-soporte',
  imports: [],
  templateUrl: './admin-soporte.component.html',
  styleUrl: './admin-soporte.component.scss',
})
export class AdminSoporteComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminSoporteService(() => this.token());
  private readonly injector = inject(Injector);
  readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly tituloDetalle = viewChild<ElementRef<HTMLElement>>('tituloDetalle');
  readonly formularioRespuesta = viewChild<ElementRef<HTMLFormElement>>('formularioRespuesta');
  readonly maximoMensaje = MAXIMO_MENSAJE;
  readonly nombresEstado: Record<EstadoSoporte, string> = { pendiente: 'Pendiente', en_atencion: 'En atención', resuelta: 'Resuelta' };

  readonly filtros = signal<FiltrosSoporte>({ pagina: 1, limite: 20 });
  readonly estadoLista = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly errorLista = signal('');
  readonly lista = signal<PaginaSolicitudes | null>(null);
  readonly estadoDetalle = signal<'inactivo' | 'cargando' | 'listo' | 'error'>('inactivo');
  readonly errorDetalle = signal('');
  readonly detalle = signal<DetalleSolicitud | null>(null);
  readonly errorAccion = signal('');
  readonly avisoAccion = signal('');
  readonly ocupado = signal(false);
  readonly mensajePendiente = signal<string | null>(null);
  readonly estadoPendiente = signal<DestinoEstado | null>(null);
  private secuenciaLista = 0;
  private secuenciaDetalle = 0;

  ngOnInit(): void { void this.cargarLista(); }

  fecha(valor: string): string {
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(instante);
  }

  hayCliente(): boolean { return this.lista()?.datos.some(f => f.cliente !== undefined) ?? false; }
  hayAnterior(): boolean { return (this.lista()?.paginacion.pagina ?? 1) > 1; }
  haySiguiente(): boolean {
    const p = this.lista()?.paginacion;
    return p !== undefined && p.pagina * p.limite < p.total;
  }

  private retirarDatos(): void {
    this.lista.set(null);
    this.detalle.set(null);
    this.mensajePendiente.set(null);
    this.estadoPendiente.set(null);
    this.estadoDetalle.set('inactivo');
  }

  private fallo(error: unknown, destino: 'lista' | 'detalle' | 'accion'): void {
    const mensaje = mensajeSoporte(error);
    if (destino === 'lista') this.errorLista.set(mensaje);
    else if (destino === 'detalle') this.errorDetalle.set(mensaje);
    else this.errorAccion.set(mensaje);
    if (!(error instanceof ErrorSoporteApi)) return;
    if (error.estado === 401) {
      this.retirarDatos();
      this.sesionVencida.emit();
    } else if (error.estado === 403) {
      this.retirarDatos();
      this.estadoLista.set('sin_permiso');
    }
  }

  aplicarFiltros(evento: Event): void {
    evento.preventDefault();
    if (this.ocupado()) return;
    const datos = new FormData(evento.target as HTMLFormElement);
    const estado = String(datos.get('estado') ?? '') as EstadoSoporte | '';
    const mes = String(datos.get('mes') ?? '').trim();
    if ((estado && !(estado in this.nombresEstado)) || (mes && !esMesValido(mes))) {
      this.errorLista.set(mensajeSoporte(new ErrorSoporteApi(400, 'entrada_invalida')));
      return;
    }
    this.filtros.set({ pagina: 1, limite: 20, ...(estado ? { estado } : {}), ...(datos.has('asignada') ? { asignadaAMi: true } : {}), ...(mes ? { mes } : {}) });
    void this.cargarLista();
  }

  cambiarPagina(pagina: number): void {
    if (this.estadoLista() === 'cargando' || pagina < 1) return;
    this.filtros.update(f => ({ ...f, pagina }));
    void this.cargarLista();
  }

  async cargarLista(): Promise<void> {
    const n = ++this.secuenciaLista;
    this.estadoLista.set('cargando');
    this.errorLista.set('');
    try {
      const resultado = await this.servicio.listar(this.filtros());
      if (n !== this.secuenciaLista) return;
      this.lista.set(resultado);
      this.estadoLista.set('listo');
    } catch (error) {
      if (n !== this.secuenciaLista) return;
      this.lista.set(null);
      this.estadoLista.set('error');
      this.fallo(error, 'lista');
    }
  }

  async abrir(idSolicitud: string, enfocar = true): Promise<void> {
    const n = ++this.secuenciaDetalle;
    this.estadoDetalle.set('cargando');
    this.errorDetalle.set('');
    if (enfocar) {
      this.errorAccion.set('');
      this.avisoAccion.set('');
    }
    try {
      const resultado = await this.servicio.detalle(idSolicitud);
      if (n !== this.secuenciaDetalle) return;
      this.detalle.set(resultado);
      this.estadoDetalle.set('listo');
      if (enfocar) afterNextRender(() => this.tituloDetalle()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      if (n !== this.secuenciaDetalle) return;
      this.detalle.set(null);
      this.estadoDetalle.set('error');
      this.fallo(error, 'detalle');
    }
  }

  cerrarDetalle(): void {
    if (this.ocupado()) return;
    ++this.secuenciaDetalle;
    this.detalle.set(null);
    this.estadoDetalle.set('inactivo');
    this.errorDetalle.set('');
    this.errorAccion.set('');
    this.avisoAccion.set('');
  }

  prepararRespuesta(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    const actual = this.detalle();
    if (!actual || this.ocupado() || actual.estado === 'resuelta') return;
    this.errorAccion.set('');
    this.avisoAccion.set('');
    const mensaje = String(new FormData(evento.target as HTMLFormElement).get('mensaje') ?? '');
    if (!esMensajeValido(mensaje)) {
      this.errorAccion.set(`El mensaje es obligatorio, admite hasta ${MAXIMO_MENSAJE} caracteres y no puede contener caracteres de control.`);
      return;
    }
    this.mensajePendiente.set(mensaje.trim());
    dialogo.showModal();
  }

  cancelarRespuesta(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.mensajePendiente.set(null);
  }

  async confirmarRespuesta(dialogo: HTMLDialogElement, formulario?: HTMLFormElement): Promise<void> {
    const actual = this.detalle();
    const mensaje = this.mensajePendiente();
    if (!actual || mensaje === null || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorAccion.set('');
    try {
      await this.servicio.responder(actual.id_solicitud, mensaje);
      (formulario ?? this.formularioRespuesta()?.nativeElement)?.reset();
      this.avisoAccion.set('Respuesta enviada. La solicitud quedó en atención según el servidor.');
      this.mensajePendiente.set(null);
      dialogo.close();
      await this.abrir(actual.id_solicitud, false);
      void this.cargarLista();
    } catch (error) {
      this.fallo(error, 'accion');
      this.mensajePendiente.set(null);
      dialogo.close();
      if (error instanceof ErrorSoporteApi && error.estado === 409) await this.abrir(actual.id_solicitud, false);
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  prepararEstado(destino: DestinoEstado, dialogo: HTMLDialogElement): void {
    const actual = this.detalle();
    if (!actual || this.ocupado()) return;
    if ((destino === 'en_atencion' && actual.estado !== 'pendiente') || (destino === 'resuelta' && actual.estado !== 'en_atencion')) return;
    this.errorAccion.set('');
    this.avisoAccion.set('');
    this.estadoPendiente.set(destino);
    dialogo.showModal();
  }

  cancelarEstado(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.estadoPendiente.set(null);
  }

  async confirmarEstado(dialogo: HTMLDialogElement): Promise<void> {
    const actual = this.detalle();
    const destino = this.estadoPendiente();
    if (!actual || destino === null || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorAccion.set('');
    try {
      const resultado = await this.servicio.cambiarEstado(actual.id_solicitud, destino);
      this.avisoAccion.set(resultado.idempotente ? 'La solicitud ya estaba en ese estado; el servidor no realizó cambios.' : destino === 'resuelta' ? 'Solicitud marcada como resuelta.' : 'Solicitud pasada a en atención.');
      this.estadoPendiente.set(null);
      dialogo.close();
      await this.abrir(actual.id_solicitud, false);
      void this.cargarLista();
    } catch (error) {
      this.fallo(error, 'accion');
      this.estadoPendiente.set(null);
      dialogo.close();
      if (error instanceof ErrorSoporteApi && error.estado === 409) await this.abrir(actual.id_solicitud, false);
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }
}
