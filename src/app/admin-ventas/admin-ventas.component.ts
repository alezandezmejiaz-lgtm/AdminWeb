import { Component, ElementRef, Injector, afterNextRender, inject, input, output, signal, viewChild, computed } from '@angular/core';
import { AdminVentasService, ComprobanteVenta, DetalleVenta, EstadoVenta, MAXIMO_MOTIVO, OrigenVenta, PaginaVentas, ResultadoAnulacion, esMotivoValido } from './admin-ventas.service';
import { ErrorAdminApi, centimosATexto, generarClave, mensajeApi, mesActualEcuador, textoACentimos } from './api-comun';

export interface ProductoVenta { readonly id: string; readonly name: string; readonly precio: string }
export interface LineaCarrito { id: string; nombre: string; cantidad: number; precioCentimos: bigint | null }

@Component({
  selector: 'app-admin-ventas',
  imports: [],
  templateUrl: './admin-ventas.component.html',
  styleUrl: './admin-ventas.component.scss',
})
export class AdminVentasComponent {
  readonly token = input.required<string>();
  readonly productos = input<readonly ProductoVenta[]>([]);
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminVentasService(() => this.token());
  private readonly injector = inject(Injector);
  readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly pestana = signal<'registrar' | 'mes'>('registrar');
  readonly carrito = signal<LineaCarrito[]>([]);
  readonly edadConfirmada = signal(false);
  readonly ocupado = signal(false);
  readonly errorRegistro = signal('');
  readonly resultado = signal<ComprobanteVenta | null>(null);
  readonly pendiente = signal(false);
  private claveIntento: string | null = null;

  readonly mes = signal(mesActualEcuador());
  readonly origen = signal<OrigenVenta | ''>('');
  readonly estadoFiltro = signal<EstadoVenta | ''>('');
  readonly pagina = signal(1);
  readonly estadoMes = signal<'inactivo' | 'cargando' | 'listo' | 'error' | 'sin_permiso'>('inactivo');
  readonly errorMes = signal('');
  readonly listado = signal<PaginaVentas | null>(null);
  readonly detalle = signal<DetalleVenta | null>(null);
  readonly errorDetalle = signal('');
  private secuencia = 0;
  readonly maximoMotivo = MAXIMO_MOTIVO;
  readonly motivo = signal('');
  readonly longitudMotivo = computed(() => Array.from(this.motivo()).length);
  readonly errorMotivo = signal('');
  readonly errorAnulacion = signal('');
  readonly resultadoAnulacion = signal<ResultadoAnulacion | null>(null);
  private claveAnulacion: { clave: string; cuerpo: string } | null = null;

  readonly totalCentimos = computed<bigint | null>(() => {
    let total = 0n;
    for (const linea of this.carrito()) {
      if (linea.precioCentimos === null) return null;
      total += linea.precioCentimos * BigInt(linea.cantidad);
    }
    return total;
  });

  texto(centimos: bigint): string { return centimosATexto(centimos); }

  subtotal(linea: LineaCarrito): string {
    return linea.precioCentimos === null ? 'No disponible' : centimosATexto(linea.precioCentimos * BigInt(linea.cantidad));
  }

  precio(linea: LineaCarrito): string {
    return linea.precioCentimos === null ? 'No disponible' : centimosATexto(linea.precioCentimos);
  }

  fecha(valor: string): string {
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(instante);
  }

  nombreProducto(id: string): string {
    return this.productos().find(p => p.id === id)?.name ?? `Producto n.º ${id}`;
  }

  etiquetaOrigen(origen: OrigenVenta): string { return origen === 'pedido' ? 'Pedido' : 'Presencial'; }
  etiquetaEstado(estado: EstadoVenta): string { return estado === 'registrada' ? 'Registrada' : 'Anulada'; }

  elegirPestana(pestana: 'registrar' | 'mes'): void {
    if (this.ocupado()) return;
    this.pestana.set(pestana);
    if (pestana === 'mes' && this.estadoMes() === 'inactivo') void this.consultar();
  }

  private fallo(error: unknown, destino: 'registro' | 'mes' | 'detalle' | 'anulacion'): void {
    const mensaje = mensajeApi(error);
    if (destino === 'registro') this.errorRegistro.set(mensaje);
    else if (destino === 'mes') this.errorMes.set(mensaje);
    else if (destino === 'anulacion') this.errorAnulacion.set(mensaje);
    else this.errorDetalle.set(mensaje);
    if (error instanceof ErrorAdminApi && error.estado === 401) {
      this.carrito.set([]);
      this.listado.set(null);
      this.detalle.set(null);
      this.resultado.set(null);
      this.resultadoAnulacion.set(null);
      this.claveIntento = null;
      this.claveAnulacion = null;
      this.sesionVencida.emit();
    }
  }

  agregar(idProducto: string, cantidadTexto: string): void {
    if (this.ocupado()) return;
    this.errorRegistro.set('');
    this.resultado.set(null);
    const producto = this.productos().find(p => p.id === idProducto);
    if (!producto) {
      this.errorRegistro.set('Seleccione un producto del catálogo.');
      return;
    }
    const cantidad = Number(cantidadTexto.trim());
    if (!/^\d{1,3}$/.test(cantidadTexto.trim()) || cantidad < 1 || cantidad > 999) {
      this.errorRegistro.set('La cantidad debe ser un número entero entre 1 y 999.');
      return;
    }
    const actual = this.carrito();
    const existente = actual.find(l => l.id === producto.id);
    if (existente && existente.cantidad + cantidad > 999) {
      this.errorRegistro.set('La cantidad total de un producto no puede superar 999.');
      return;
    }
    if (!existente && actual.length >= 30) {
      this.errorRegistro.set('Una venta admite como máximo 30 productos distintos.');
      return;
    }
    this.claveIntento = null;
    this.carrito.set(existente
      ? actual.map(l => l.id === producto.id ? { ...l, cantidad: l.cantidad + cantidad } : l)
      : [...actual, { id: producto.id, nombre: producto.name, cantidad, precioCentimos: textoACentimos(producto.precio) }]);
  }

  quitar(id: string): void {
    if (this.ocupado()) return;
    this.claveIntento = null;
    this.carrito.set(this.carrito().filter(l => l.id !== id));
  }

  cambiarEdad(evento: Event): void {
    this.edadConfirmada.set((evento.target as HTMLInputElement).checked);
  }

  prepararVenta(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    if (this.ocupado()) return;
    this.errorRegistro.set('');
    this.resultado.set(null);
    if (!this.carrito().length) {
      this.errorRegistro.set('Agregue al menos un producto a la venta.');
      return;
    }
    if (!this.edadConfirmada()) {
      this.errorRegistro.set('Debe confirmar que comprobó personalmente la mayoría de edad del comprador.');
      return;
    }
    this.claveIntento ??= generarClave();
    this.pendiente.set(true);
    dialogo.showModal();
  }

  cancelarVenta(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.pendiente.set(false);
  }

  async confirmarVenta(dialogo: HTMLDialogElement): Promise<void> {
    if (!this.pendiente() || this.ocupado() || !this.carrito().length || !this.edadConfirmada()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorRegistro.set('');
    this.claveIntento ??= generarClave();
    try {
      const comprobante = await this.servicio.registrar(this.carrito().map(l => ({ id_producto: l.id, cantidad: l.cantidad })), this.claveIntento);
      this.resultado.set(comprobante);
      this.carrito.set([]);
      this.edadConfirmada.set(false);
      this.claveIntento = null;
      this.estadoMes.set('inactivo');
      this.pendiente.set(false);
      dialogo.close();
      afterNextRender(() => this.titulo()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      this.fallo(error, 'registro');
      if (error instanceof ErrorAdminApi && error.estado < 500) this.claveIntento = null;
      this.pendiente.set(false);
      dialogo.close();
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  cambiarMes(evento: Event): void { this.mes.set((evento.target as HTMLInputElement).value); }
  cambiarOrigen(evento: Event): void { this.origen.set((evento.target as HTMLSelectElement).value as OrigenVenta | ''); }
  cambiarEstadoFiltro(evento: Event): void { this.estadoFiltro.set((evento.target as HTMLSelectElement).value as EstadoVenta | ''); }

  async consultar(pagina = 1): Promise<void> {
    const n = ++this.secuencia;
    this.estadoMes.set('cargando');
    this.errorMes.set('');
    this.errorDetalle.set('');
    this.errorAnulacion.set('');
    this.resultadoAnulacion.set(null);
    this.detalle.set(null);
    try {
      const resultado = await this.servicio.listar({ mes: this.mes(), pagina, limite: 20, ...(this.origen() ? { origen: this.origen() as OrigenVenta } : {}), ...(this.estadoFiltro() ? { estado: this.estadoFiltro() as EstadoVenta } : {}) });
      if (n !== this.secuencia) return;
      this.listado.set(resultado);
      this.pagina.set(resultado.paginacion.pagina);
      this.estadoMes.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      this.listado.set(null);
      this.estadoMes.set(error instanceof ErrorAdminApi && error.estado === 403 ? 'sin_permiso' : 'error');
      this.fallo(error, 'mes');
    }
  }

  hayAnterior(): boolean { return (this.listado()?.paginacion.pagina ?? 1) > 1; }

  haySiguiente(): boolean {
    const p = this.listado()?.paginacion;
    return p !== undefined && p.pagina * p.limite < p.total;
  }

  abrirAnulacion(dialogo: HTMLDialogElement): void {
    const d = this.detalle();
    if (!d || d.estado !== 'registrada' || this.ocupado()) return;
    this.motivo.set('');
    this.errorMotivo.set('');
    this.errorAnulacion.set('');
    this.resultadoAnulacion.set(null);
    dialogo.showModal();
  }

  cambiarMotivo(evento: Event): void { this.motivo.set((evento.target as HTMLTextAreaElement).value); }

  cancelarAnulacion(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
  }

  async confirmarAnulacion(dialogo: HTMLDialogElement): Promise<void> {
    const d = this.detalle();
    if (!d || d.estado !== 'registrada' || this.ocupado()) return;
    const motivo = this.motivo().trim();
    if (!esMotivoValido(motivo)) {
      this.errorMotivo.set(`El motivo es obligatorio, admite hasta ${MAXIMO_MOTIVO} caracteres y no puede contener caracteres de control.`);
      return;
    }
    this.errorMotivo.set('');
    this.errorAnulacion.set('');
    const cuerpo = `${d.id_venta}|${motivo}`;
    if (this.claveAnulacion?.cuerpo !== cuerpo) this.claveAnulacion = { clave: generarClave(), cuerpo };
    this.ocupado.set(true);
    this.confirmando.emit(true);
    try {
      const resultado = await this.servicio.anular(d.id_venta, motivo, this.claveAnulacion.clave);
      this.claveAnulacion = null;
      this.resultadoAnulacion.set(resultado);
      this.detalle.update(actual => actual && actual.id_venta === d.id_venta ? { ...actual, estado: 'anulada' } : actual);
      this.listado.update(actual => actual ? { ...actual, datos: actual.datos.map(v => v.id_venta === d.id_venta ? { ...v, estado: 'anulada' as const } : v) } : actual);
      dialogo.close();
    } catch (error) {
      this.fallo(error, 'anulacion');
      if (error instanceof ErrorAdminApi && error.estado < 500) this.claveAnulacion = null;
      dialogo.close();
      if (error instanceof ErrorAdminApi && error.estado === 409 && error.codigo !== 'clave_idempotencia_reutilizada') {
        try {
          const recargado = await this.servicio.detalle(d.id_venta);
          this.detalle.set(recargado);
          this.listado.update(actual => actual ? { ...actual, datos: actual.datos.map(v => v.id_venta === recargado.id_venta ? { ...v, estado: recargado.estado } : v) } : actual);
        } catch (recarga) {
          this.fallo(recarga, 'detalle');
        }
      }
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  async verDetalle(idVenta: string): Promise<void> {
    this.errorDetalle.set('');
    this.errorAnulacion.set('');
    this.resultadoAnulacion.set(null);
    this.detalle.set(null);
    try {
      this.detalle.set(await this.servicio.detalle(idVenta));
    } catch (error) {
      this.fallo(error, 'detalle');
    }
  }

  tieneCosto(): boolean {
    return this.detalle()?.lineas.some(l => l.costo_unitario !== undefined) ?? false;
  }
}
