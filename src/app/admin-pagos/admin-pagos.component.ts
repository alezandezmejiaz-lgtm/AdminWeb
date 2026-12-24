import { Component, ElementRef, Injector, OnDestroy, OnInit, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminPagosService, ErrorPagosApi, PagoDetalle, PaginaPagos, Verificaciones, mensajePagos } from './admin-pagos.service';

type EstadoCarga = 'cargando' | 'listo' | 'error' | 'sin_permiso';
type ClaveVerificacion = keyof Verificaciones;
type Decision = 'aprobacion' | 'rechazo';

const CLAVES_VERIFICACION: readonly ClaveVerificacion[] = ['ingreso_verificado', 'importe_verificado', 'cuenta_destino_verificada', 'sin_duplicidad_verificada'];
const CONTROL = /[\u0000-\u001f\u007f]/u;
const SIN_VERIFICACIONES: Record<ClaveVerificacion, boolean> = { ingreso_verificado: false, importe_verificado: false, cuenta_destino_verificada: false, sin_duplicidad_verificada: false };

@Component({
  selector: 'app-admin-pagos',
  imports: [],
  templateUrl: './admin-pagos.component.html',
  styleUrl: './admin-pagos.component.scss',
})
export class AdminPagosComponent implements OnInit, OnDestroy {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminPagosService(() => this.token());
  private readonly injector = inject(Injector);
  readonly tituloLista = viewChild<ElementRef<HTMLElement>>('tituloLista');
  readonly tituloDetalle = viewChild<ElementRef<HTMLElement>>('tituloDetalle');

  readonly estadoLista = signal<EstadoCarga>('cargando');
  readonly estadoDetalle = signal<EstadoCarga>('listo');
  readonly pagina = signal<PaginaPagos | null>(null);
  readonly detalle = signal<PagoDetalle | null>(null);
  readonly numeroPagina = signal(1);
  readonly error = signal('');
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  readonly comprobanteUrl = signal('');
  readonly comprobanteTipo = signal('');
  readonly comprobanteEstado = signal<'cargando' | 'listo' | 'error'>('cargando');
  readonly verificaciones = signal<Record<ClaveVerificacion, boolean>>({ ...SIN_VERIFICACIONES });
  readonly errorDecision = signal('');
  readonly decisionPendiente = signal<Decision | null>(null);
  readonly ultimaPagina = computed(() => Math.max(1, Math.ceil((this.pagina()?.paginacion.total ?? 0) / (this.pagina()?.paginacion.limite || 20))));
  readonly todasVerificadas = computed(() => CLAVES_VERIFICACION.every(clave => this.verificaciones()[clave]));
  readonly etiquetasVerificacion: Record<ClaveVerificacion, string> = {
    ingreso_verificado: 'Verifiqué el ingreso efectivo del dinero en la cuenta receptora.',
    importe_verificado: 'Verifiqué que el importe recibido coincide con el importe del pedido.',
    cuenta_destino_verificada: 'Verifiqué que la cuenta de destino es la cuenta receptora autorizada.',
    sin_duplicidad_verificada: 'Verifiqué que no hay duplicidad con otro comprobante o referencia.',
  };
  readonly claves = CLAVES_VERIFICACION;
  private botonOrigen: HTMLButtonElement | null = null;
  private secuencia = 0;

  fecha(valor: string | null): string {
    if (!valor) return 'No disponible';
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'medium', timeStyle: 'short' }).format(instante);
  }

  ngOnInit(): void { void this.cargarLista(); }
  ngOnDestroy(): void { this.liberarComprobante(); }

  private liberarComprobante(): void {
    if (this.comprobanteUrl()) URL.revokeObjectURL(this.comprobanteUrl());
    this.comprobanteUrl.set('');
    this.comprobanteTipo.set('');
  }

  private fallo(error: unknown): void {
    if (error instanceof ErrorPagosApi && error.estado === 401) {
      this.pagina.set(null);
      this.detalle.set(null);
      this.liberarComprobante();
      this.sesionVencida.emit();
      return;
    }
    if (error instanceof ErrorPagosApi && error.estado === 403) {
      this.pagina.set(null);
      this.detalle.set(null);
      this.liberarComprobante();
      this.estadoLista.set('sin_permiso');
      this.estadoDetalle.set('sin_permiso');
    }
    this.error.set(mensajePagos(error));
  }

  async cargarLista(conservarAviso = false): Promise<void> {
    const n = ++this.secuencia;
    this.pagina.set(null);
    this.detalle.set(null);
    this.liberarComprobante();
    this.estadoDetalle.set('listo');
    this.estadoLista.set('cargando');
    this.error.set('');
    if (!conservarAviso) this.aviso.set('');
    try {
      const resultado = await this.servicio.listar(this.numeroPagina());
      if (n !== this.secuencia) return;
      this.pagina.set(resultado);
      this.estadoLista.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      this.estadoLista.set('error');
      this.fallo(error);
    }
  }

  cambiarPagina(numero: number): void {
    if (this.ocupado() || numero < 1 || numero > this.ultimaPagina()) return;
    this.numeroPagina.set(numero);
    void this.cargarLista();
  }

  async abrir(idPago: string): Promise<void> {
    if (this.ocupado() || !/^[1-9]\d{0,18}$/.test(idPago)) return;
    const n = ++this.secuencia;
    this.tituloLista()?.nativeElement.focus();
    this.detalle.set(null);
    this.liberarComprobante();
    this.verificaciones.set({ ...SIN_VERIFICACIONES });
    this.estadoDetalle.set('cargando');
    this.error.set('');
    this.aviso.set('');
    try {
      const detalle = await this.servicio.detalle(idPago);
      if (n !== this.secuencia) return;
      this.detalle.set(detalle);
      this.estadoDetalle.set('listo');
      afterNextRender(() => this.tituloDetalle()?.nativeElement.focus(), { injector: this.injector });
      void this.cargarComprobante(idPago, n);
    } catch (error) {
      if (n !== this.secuencia) return;
      this.estadoDetalle.set('error');
      this.fallo(error);
    }
  }

  private async cargarComprobante(idPago: string, n: number): Promise<void> {
    this.comprobanteEstado.set('cargando');
    try {
      const archivo = await this.servicio.comprobante(idPago);
      if (n !== this.secuencia) { URL.revokeObjectURL(archivo.url); return; }
      this.comprobanteUrl.set(archivo.url);
      this.comprobanteTipo.set(archivo.tipo);
      this.comprobanteEstado.set('listo');
    } catch {
      if (n !== this.secuencia) return;
      this.comprobanteEstado.set('error');
    }
  }

  volver(): void {
    if (this.ocupado()) return;
    this.tituloLista()?.nativeElement.focus();
    void this.cargarLista();
  }

  marcar(clave: ClaveVerificacion, valor: boolean): void {
    if (this.ocupado()) return;
    this.verificaciones.update(actuales => ({ ...actuales, [clave]: valor }));
  }

  abrirComprobante(dialogo: HTMLDialogElement, origen: HTMLButtonElement): void {
    if (!this.comprobanteUrl()) return;
    this.botonOrigen = origen;
    dialogo.showModal();
  }

  devolverFoco(): void { if (this.botonOrigen?.isConnected) this.botonOrigen.focus(); }

  solicitarAprobacion(dialogo: HTMLDialogElement, origen: HTMLButtonElement): void {
    if (this.ocupado() || this.detalle()?.estado !== 'en_verificacion' || !this.todasVerificadas()) return;
    this.botonOrigen = origen;
    this.errorDecision.set('');
    this.decisionPendiente.set('aprobacion');
    dialogo.showModal();
  }

  solicitarRechazo(dialogo: HTMLDialogElement, origen: HTMLButtonElement): void {
    if (this.ocupado() || this.detalle()?.estado !== 'en_verificacion') return;
    this.botonOrigen = origen;
    this.errorDecision.set('');
    this.decisionPendiente.set('rechazo');
    dialogo.showModal();
  }

  cerrarDecision(dialogo: HTMLDialogElement): void {
    dialogo.querySelector('form')?.reset();
    this.decisionPendiente.set(null);
    this.errorDecision.set('');
  }

  async aprobar(dialogo: HTMLDialogElement): Promise<void> {
    const actual = this.detalle();
    if (!actual || this.ocupado() || actual.estado !== 'en_verificacion' || !this.todasVerificadas()) return;
    dialogo.close();
    this.decisionPendiente.set(null);
    const verificaciones: Verificaciones = { ingreso_verificado: true, importe_verificado: true, cuenta_destino_verificada: true, sin_duplicidad_verificada: true };
    await this.decidir(() => this.servicio.aprobar(actual.id_pago, verificaciones), 'Pago aprobado por el Backend. El pedido ya puede confirmarse en Pedidos.');
  }

  async rechazar(evento: Event, dialogo: HTMLDialogElement): Promise<void> {
    evento.preventDefault();
    const actual = this.detalle();
    if (!actual || this.ocupado() || actual.estado !== 'en_verificacion') return;
    const formulario = evento.target as HTMLFormElement;
    const motivo = String(new FormData(formulario).get('motivo') ?? '').trim();
    if (!motivo || Array.from(motivo).length > 255 || CONTROL.test(motivo)) {
      this.errorDecision.set('Indique un motivo de 1 a 255 caracteres antes de confirmar.');
      return;
    }
    formulario.reset();
    dialogo.close();
    this.decisionPendiente.set(null);
    await this.decidir(() => this.servicio.rechazar(actual.id_pago, motivo), 'Pago rechazado por el Backend. El pedido no se cancela automáticamente.');
  }

  private async decidir(operacion: () => Promise<{ idempotente: boolean }>, avisoExito: string): Promise<void> {
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    try {
      const resultado = await operacion();
      this.aviso.set(resultado.idempotente ? 'El Backend indicó que esta decisión ya se había registrado. No se repitieron sus efectos.' : avisoExito);
      await this.cargarLista(true);
      if (this.estadoLista() === 'listo') afterNextRender(() => this.tituloLista()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      this.fallo(error);
      if (!(error instanceof ErrorPagosApi) || [404, 409, 503].includes(error.estado)) {
        this.detalle.set(null);
        this.estadoDetalle.set('error');
      }
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }
}
