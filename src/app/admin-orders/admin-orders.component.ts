import { Component, ElementRef, Injector, OnInit, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminOrdersService, DeclaracionEntrega, ErrorPedidosApi, EstadoPedido, PaginaPedidos, PedidoDetalle } from './admin-orders.service';

type EstadoCarga = 'cargando' | 'listo' | 'error' | 'sin_permiso';
type OperacionGestion = 'preparacion' | 'listo' | 'entrega' | 'incidencia';

const ESTADOS: Record<EstadoPedido, string> = {
  pendiente: 'Pendiente', confirmado: 'Confirmado', en_preparacion: 'En preparación',
  preparado: 'Listo para retirar o entregar', entregado: 'Entregado', cancelado: 'Cancelado',
};

/** Mensajes sin eco de datos privados ni detalles internos; cubre E6/E7/E8 Rev. 4 y la falta de red. */
export function mensajePedidos(error: unknown): string {
  if (!(error instanceof ErrorPedidosApi)) return 'No se pudo conectar o verificar la respuesta. Actualice el pedido antes de volver a intentar.';
  const mensajes: Record<string, string> = {
    entrada_invalida: 'Solicitud inválida. Revise la búsqueda o el motivo y actualice la página.',
    no_encontrado: 'Pedido no encontrado. Vuelva al listado y actualícelo.',
    sin_permiso: 'Su cuenta no tiene permiso para esta operación. Solicite acceso al responsable; no se muestran datos del pedido.',
    sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
    transicion_no_permitida: 'El estado actual no permite esta operación. Actualice el detalle del pedido.',
    estado_cambiado: 'Otro administrador cambió el estado. Actualice el pedido antes de decidir.',
    entrega_no_verificada: 'No se registró la entrega. Compruebe documento válido, mayoría de edad y coincidencia del receptor; registre una incidencia si falla la verificación.',
    pago_no_confirmado: 'No se registró la entrega porque el pago no está confirmado. Revise el pago y actualice el pedido.',
    stock_insuficiente: 'No hay existencias suficientes. Revise inventario y actualice el pedido; no se descontó stock.',
    producto_no_disponible: 'Hay productos no disponibles. Revise catálogo e inventario antes de confirmar.',
    pago_no_compatible: 'El pago no permite confirmar. Revise el estado del pago en el pedido.',
    edad_no_verificada: 'No se pudo verificar la mayoría de edad. No confirme; solicite al responsable habilitar el mecanismo autorizado.',
    fuera_de_horario: 'El local está fuera de horario. Vuelva a intentar durante el horario autorizado.',
    horario_no_configurado: 'No existe un horario válido. Solicite configurar el negocio antes de confirmar.',
    conflicto_concurrencia: 'Hubo un conflicto entre operaciones. Actualice el pedido antes de volver a intentar.',
    demasiados_intentos: 'Demasiadas solicitudes. Espere y vuelva a intentar.',
    demasiadas_solicitudes: 'Demasiadas solicitudes. Espere y vuelva a intentar.',
    no_disponible: 'Servicio no disponible. Actualice el pedido cuando se restablezca antes de volver a intentar.',
    respuesta_invalida: 'La respuesta del servicio no se pudo verificar. Actualice el pedido; no se confirma ningún resultado.',
  };
  const texto = mensajes[error.codigo] ?? 'No se pudo completar la operación. Actualice el pedido antes de volver a intentar.';
  return error.reintentarEn ? `${texto} Espere al menos ${error.reintentarEn} segundos.` : texto;
}

@Component({
  selector: 'app-admin-orders',
  imports: [],
  templateUrl: './admin-orders.component.html',
  styleUrl: './admin-orders.component.scss',
})
export class AdminOrdersComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminOrdersService(() => this.token());
  private readonly injector = inject(Injector);
  readonly tituloListado = viewChild<ElementRef<HTMLElement>>('tituloListado');
  readonly tituloDetalle = viewChild<ElementRef<HTMLElement>>('tituloDetalle');
  readonly estadoLista = signal<EstadoCarga>('cargando');
  readonly estadoDetalle = signal<EstadoCarga>('listo');
  readonly pagina = signal<PaginaPedidos | null>(null);
  readonly pedido = signal<PedidoDetalle | null>(null);
  readonly estado = signal<EstadoPedido | ''>('');
  readonly busqueda = signal('');
  readonly numeroPagina = signal(1);
  readonly error = signal('');
  readonly aviso = signal('');
  readonly devolucionPendiente = signal(false);
  readonly errorCancelacion = signal('');
  readonly errorGestion = signal('');
  readonly operacionGestion = signal<OperacionGestion | null>(null);
  readonly ocupado = signal(false);
  readonly ultimaPagina = computed(() => Math.max(1, Math.ceil((this.pagina()?.paginacion.total ?? 0) / (this.pagina()?.paginacion.limite || 20))));
  readonly etiquetas = ESTADOS;
  readonly etiquetasMetodoPago = new Map([['efectivo', 'Efectivo'], ['banca_movil', 'Banca móvil']]);
  readonly opciones: readonly EstadoPedido[] = ['pendiente', 'confirmado', 'en_preparacion', 'preparado', 'entregado', 'cancelado'];
  private secuencia = 0;

  etiquetaMetodoPago(metodo: string): string { return this.etiquetasMetodoPago.get(metodo) ?? 'Otro método'; }

  fechaLocal(fecha: string, soloDia = false): string {
    const instante = new Date(fecha);
    if (Number.isNaN(instante.getTime())) return 'Fecha no disponible';
    return new Intl.DateTimeFormat('es-EC', {
      timeZone: 'America/Guayaquil', dateStyle: 'medium', ...(!soloDia && { timeStyle: 'short' }),
    }).format(instante);
  }

  ngOnInit(): void { void this.cargarLista(); }

  private fallo(error: unknown): void {
    if (error instanceof ErrorPedidosApi && (error.estado === 401 || error.codigo === 'sesion_no_valida')) {
      this.devolucionPendiente.set(false);
      this.pagina.set(null);
      this.pedido.set(null);
      this.sesionVencida.emit();
      return;
    }
    if (error instanceof ErrorPedidosApi && error.estado === 403) {
      this.devolucionPendiente.set(false);
      this.pagina.set(null);
      this.pedido.set(null);
      this.estadoLista.set('sin_permiso');
      this.estadoDetalle.set('sin_permiso');
    }
    this.error.set(mensajePedidos(error));
  }

  async cargarLista(conservarAviso = false): Promise<void> {
    const n = ++this.secuencia;
    this.pagina.set(null);
    this.pedido.set(null);
    // E7 pudo fallar: su estado no debe ocultar E6 mientras se recupera el listado.
    this.estadoDetalle.set('listo');
    this.estadoLista.set('cargando');
    this.error.set('');
    if (!conservarAviso) {
      this.aviso.set('');
      this.devolucionPendiente.set(false);
    }
    try {
      const resultado = await this.servicio.listar({
        ...(this.estado() ? { estado: this.estado() as EstadoPedido } : {}),
        ...(this.busqueda() ? { busqueda: this.busqueda().trim() } : {}),
        pagina: this.numeroPagina(), limite: 20,
      });
      if (n !== this.secuencia) return;
      this.pagina.set(resultado);
      this.estadoLista.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      this.estadoLista.set('error');
      this.fallo(error);
    }
  }

  filtrar(evento: Event): void {
    this.estado.set((evento.target as HTMLSelectElement).value as EstadoPedido | '');
    this.numeroPagina.set(1);
    void this.cargarLista();
  }

  buscar(evento: Event): void {
    evento.preventDefault();
    const valor = ((evento.target as HTMLFormElement).elements.namedItem('busqueda') as HTMLInputElement).value.trim();
    if (valor && (valor.length < 3 || valor.length > 100)) {
      this.error.set('Escriba entre 3 y 100 caracteres para buscar, o deje el campo vacío.');
      return;
    }
    this.busqueda.set(valor);
    this.numeroPagina.set(1);
    void this.cargarLista();
  }

  cambiarPagina(numero: number): void {
    if (numero < 1 || numero > this.ultimaPagina()) return;
    this.numeroPagina.set(numero);
    void this.cargarLista();
  }

  async abrir(id: string, conservarAviso = false): Promise<void> {
    if (!/^[1-9]\d{0,18}$/.test(id)) return;
    const n = ++this.secuencia;
    // El botón de la fila desaparece al iniciar E7: conservar un foco lógico durante la carga.
    this.tituloListado()?.nativeElement.focus();
    this.pedido.set(null);
    this.estadoDetalle.set('cargando');
    this.error.set('');
    if (!conservarAviso) this.aviso.set('');
    this.devolucionPendiente.set(false);
    try {
      const pedido = await this.servicio.detalle(id);
      if (n !== this.secuencia) return;
      this.pedido.set(pedido);
      this.estadoDetalle.set('listo');
      // Angular renderiza el título nuevo antes de enfocar el detalle (también al actualizarlo).
      afterNextRender(() => this.tituloDetalle()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      if (n !== this.secuencia) return;
      this.estadoDetalle.set('error');
      this.fallo(error);
    }
  }

  volver(): void {
    if (this.ocupado()) return;
    // El botón de retorno y las filas se destruyen; el título persistente es el destino de foco.
    this.tituloListado()?.nativeElement.focus();
    void this.cargarLista();
  }

  puedeConfirmar(p: PedidoDetalle): boolean {
    return p.estado === 'pendiente' && p.modalidad_entrega === 'retiro' &&
      ((p.pago.metodo === 'efectivo' && p.pago.estado === 'pendiente') || (p.pago.metodo === 'banca_movil' && p.pago.estado === 'confirmado'));
  }

  solicitarConfirmacion(dialogo: HTMLDialogElement, origen: HTMLButtonElement): void {
    const p = this.pedido();
    if (this.ocupado() || !p || !this.puedeConfirmar(p)) return;
    this.botonOrigen = origen;
    dialogo.showModal();
  }
  private botonOrigen: HTMLButtonElement | null = null;
  devolverFoco(): void { if (this.botonOrigen?.isConnected) this.botonOrigen.focus(); }

  solicitarCancelacion(dialogo: HTMLDialogElement, origen: HTMLButtonElement): void {
    const p = this.pedido();
    if (this.ocupado() || !p || !['pendiente', 'confirmado', 'en_preparacion', 'preparado'].includes(p.estado)) return;
    this.botonOrigen = origen;
    this.errorCancelacion.set('');
    dialogo.showModal();
  }

  async cancelar(evento: Event, dialogo: HTMLDialogElement): Promise<void> {
    evento.preventDefault();
    const p = this.pedido();
    if (!p || this.ocupado() || !['pendiente', 'confirmado', 'en_preparacion', 'preparado'].includes(p.estado)) return;
    const formulario = evento.target as HTMLFormElement;
    const motivo = String(new FormData(formulario).get('motivo') ?? '').trim();
    if (!motivo || Array.from(motivo).length > 255 || /[\u0000-\u001f\u007f]/u.test(motivo)) {
      this.errorCancelacion.set('Indique un motivo válido de 1 a 255 caracteres antes de confirmar.');
      return;
    }
    formulario.reset();
    dialogo.close();
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    this.devolucionPendiente.set(false);
    try {
      const resultado = await this.servicio.cancelar(p.id_pedido, motivo);
      this.aviso.set(resultado.idempotente ? 'El Backend indicó que este pedido ya estaba cancelado. No se repuso el inventario otra vez.' : 'Pedido cancelado por el Backend. Si hubo descuento de stock, el servidor lo restituyó una sola vez.');
      this.devolucionPendiente.set(resultado.requiere_devolucion_manual);
      await this.cargarLista(true);
      if (this.estadoLista() === 'listo') afterNextRender(() => this.tituloListado()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      this.fallo(error);
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  solicitarGestion(dialogo: HTMLDialogElement, origen: HTMLButtonElement, operacion: OperacionGestion): void {
    const p = this.pedido();
    if (this.ocupado() || !p || !this.admiteGestion(p.estado, operacion)) return;
    this.botonOrigen = origen;
    this.errorGestion.set('');
    this.operacionGestion.set(operacion);
    dialogo.showModal();
  }

  cerrarGestion(dialogo: HTMLDialogElement): void {
    dialogo.querySelector('form')?.reset();
    this.operacionGestion.set(null);
    this.errorGestion.set('');
  }

  private admiteGestion(estado: EstadoPedido, operacion: OperacionGestion): boolean {
    return operacion === 'preparacion' ? estado === 'confirmado' : operacion === 'listo' ? estado === 'en_preparacion' : estado === 'preparado';
  }

  async gestionar(evento: Event, dialogo: HTMLDialogElement): Promise<void> {
    evento.preventDefault();
    const p = this.pedido();
    const operacion = this.operacionGestion();
    if (!p || !operacion || this.ocupado() || !this.admiteGestion(p.estado, operacion)) return;
    const datos = new FormData(evento.target as HTMLFormElement);
    const motivo = String(datos.get('motivo') ?? '').trim();
    if (operacion === 'incidencia' && (!motivo || Array.from(motivo).length > 255 || /[\u0000-\u001f\u007f]/u.test(motivo))) {
      this.errorGestion.set('Indique un motivo válido de 1 a 255 caracteres para registrar la incidencia.');
      return;
    }
    const requiereEfectivo = p.pago.metodo === 'efectivo' && p.pago.estado === 'pendiente';
    if (operacion === 'entrega' && (!datos.has('identidad_verificada') || !datos.has('edad_verificada') || !datos.has('receptor_coincide') || (requiereEfectivo && !datos.has('efectivo_recibido')))) {
      this.errorGestion.set('No entregue el pedido sin verificar documento válido, mayoría de edad y coincidencia del receptor. Si hay efectivo pendiente, compruebe que recibió el pago. Registre una incidencia si la verificación falla.');
      return;
    }
    (evento.target as HTMLFormElement).reset();
    dialogo.close();
    this.operacionGestion.set(null);
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    this.devolucionPendiente.set(false);
    try {
      const resultado = operacion === 'preparacion' ? await this.servicio.iniciarPreparacion(p.id_pedido)
        : operacion === 'listo' ? await this.servicio.marcarListo(p.id_pedido)
        : operacion === 'incidencia' ? await this.servicio.registrarIncidencia(p.id_pedido, motivo)
        : await this.servicio.entregar(p.id_pedido, {
          identidad_verificada: true, edad_verificada: true, receptor_coincide: true,
          ...(requiereEfectivo ? { efectivo_recibido: true } : {}),
        } satisfies DeclaracionEntrega);
      this.aviso.set(operacion === 'incidencia' ? 'Incidencia registrada por el servidor. El pedido sigue preparado; cada solicitud registra una incidencia nueva.'
        : resultado.idempotente ? 'El servidor indicó que esta transición ya se había realizado. No se repitieron sus efectos.'
        : operacion === 'preparacion' ? 'Preparación iniciada por el servidor.'
        : operacion === 'listo' ? 'Pedido marcado como listo por el servidor.' : 'Entrega registrada por el servidor. El pago en efectivo solo se confirma cuando el servidor lo indica.');
      await this.abrir(p.id_pedido, true);
    } catch (error) {
      this.fallo(error);
      if (!(error instanceof ErrorPedidosApi) || [404, 409, 503].includes(error.estado)) {
        this.pedido.set(null);
        this.estadoDetalle.set('error');
      }
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  async confirmar(dialogo: HTMLDialogElement): Promise<void> {
    const p = this.pedido();
    dialogo.close();
    if (!p || this.ocupado() || !this.puedeConfirmar(p)) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    try {
      const resultado = await this.servicio.confirmar(p.id_pedido);
      this.pedido.set({ ...p, ...resultado.pedido,
        // El resultado E8 es la autoridad para cantidades/importes; el nombre solo viene de E7 autorizado.
        detalles: resultado.pedido.detalles.map(linea => ({ ...linea,
          nombre: p.detalles.find(anterior => anterior.id_producto === linea.id_producto)?.nombre ?? 'Nombre no disponible',
        })),
      });
      this.aviso.set(resultado.idempotente ? 'El Backend indicó que este pedido ya estaba confirmado. No se descontó stock otra vez.'
        : p.pago.metodo === 'efectivo' ? 'Pedido confirmado por el Backend. El efectivo sigue pendiente; se cobra en la entrega.'
        : 'Pedido confirmado por el Backend. El pago por banca móvil ya estaba confirmado.');
      queueMicrotask(() => this.tituloDetalle()?.nativeElement.focus());
    } catch (error) {
      this.fallo(error);
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }
}
