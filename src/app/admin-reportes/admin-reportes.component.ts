import { Component, OnInit, input, output, signal } from '@angular/core';
import { AdminReportesService, ErrorReportesApi, EstadoExistencia, FiltroInventario, FiltroMovimientos, InventarioReporte, mesActualEcuador, mensajeReportes, MovimientoReporte, PaginaReporte, PedidosPorEstado, Periodo, periodoValido, TipoMovimiento } from './admin-reportes.service';

type Seccion = 'pedidos' | 'inventario' | 'movimientos';
@Component({ selector: 'app-admin-reportes', imports: [], templateUrl: './admin-reportes.component.html', styleUrl: './admin-reportes.component.scss' })
export class AdminReportesComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  private readonly servicio = new AdminReportesService(() => this.token());
  readonly seccion = signal<Seccion>('pedidos');
  readonly estado = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly error = signal('');
  readonly periodo = signal<Periodo>(mesActualEcuador());
  readonly inventarioFiltro = signal<FiltroInventario>({ pagina: 1, limite: 20 });
  readonly movimientosFiltro = signal<FiltroMovimientos>({ ...mesActualEcuador(), pagina: 1, limite: 20 });
  readonly pedidos = signal<PedidosPorEstado | null>(null);
  readonly inventario = signal<PaginaReporte<InventarioReporte> | null>(null);
  readonly movimientos = signal<(PaginaReporte<MovimientoReporte> & { periodo: Periodo }) | null>(null);
  private secuencia = 0;
  readonly nombresEstado: Record<string, string> = { pendiente: 'Pendiente', confirmado: 'Confirmado', en_preparacion: 'En preparación', preparado: 'Preparado', entregado: 'Entregado', cancelado: 'Cancelado', agotado: 'Agotado', bajo_minimo: 'Bajo mínimo', disponible: 'Disponible' };
  readonly nombresTipo: Record<TipoMovimiento, string> = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste', venta: 'Venta (movimiento de stock)', reversion: 'Reversión de stock' };

  ngOnInit(): void { void this.cargar(); }
  fecha(valor: string): string {
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'medium', timeStyle: 'short' }).format(fecha);
  }
  paginaMaxima(total: number, limite: number): number { return Math.max(1, Math.ceil(total / limite)); }
  barra(cantidad: number, total: number): number { return total ? Math.max(0, Math.min(100, cantidad * 100 / total)) : 0; }

  seleccionar(s: Seccion): void {
    if (s === this.seccion()) return;
    ++this.secuencia;
    this.seccion.set(s);
    this.error.set('');
    void this.cargar();
  }

  aplicarPeriodo(evento: Event): void {
    evento.preventDefault();
    const datos = new FormData(evento.target as HTMLFormElement);
    const periodo = { desde: String(datos.get('desde') ?? ''), hasta: String(datos.get('hasta') ?? '') };
    if (!periodoValido(periodo)) { this.error.set(mensajeReportes(new ErrorReportesApi(400, 'entrada_invalida'))); return; }
    if (this.seccion() === 'pedidos') this.periodo.set(periodo);
    else this.movimientosFiltro.update(f => ({ ...f, ...periodo, pagina: 1 }));
    void this.cargar();
  }

  aplicarInventario(evento: Event): void {
    evento.preventDefault();
    const datos = new FormData(evento.target as HTMLFormElement);
    const estado = String(datos.get('estado') ?? '') as EstadoExistencia | '';
    const producto = String(datos.get('producto') ?? '').trim();
    if ((estado && !['agotado', 'bajo_minimo', 'disponible'].includes(estado)) || (producto && !/^[1-9]\d{0,18}$/.test(producto))) { this.error.set(mensajeReportes(new ErrorReportesApi(400, 'entrada_invalida'))); return; }
    this.inventarioFiltro.set({ pagina: 1, limite: 20, ...(estado ? { estado } : {}), ...(producto ? { producto } : {}) });
    void this.cargar();
  }

  aplicarMovimientos(evento: Event): void {
    evento.preventDefault();
    const datos = new FormData(evento.target as HTMLFormElement);
    const periodo = { desde: String(datos.get('desde') ?? ''), hasta: String(datos.get('hasta') ?? '') };
    const producto = String(datos.get('producto') ?? '').trim();
    const tipo = String(datos.get('tipo') ?? '') as TipoMovimiento | '';
    if (!periodoValido(periodo) || (producto && !/^[1-9]\d{0,18}$/.test(producto)) || (tipo && !['entrada', 'salida', 'ajuste', 'venta', 'reversion'].includes(tipo))) { this.error.set(mensajeReportes(new ErrorReportesApi(400, 'entrada_invalida'))); return; }
    this.movimientosFiltro.set({ ...periodo, pagina: 1, limite: 20, ...(producto ? { producto } : {}), ...(tipo ? { tipo } : {}) });
    void this.cargar();
  }

  cambiarPagina(pagina: number): void {
    if (this.estado() === 'cargando') return;
    const actual = this.seccion() === 'inventario' ? this.inventario() : this.movimientos();
    if (!actual || pagina < 1 || pagina > this.paginaMaxima(actual.paginacion.total, actual.paginacion.limite)) return;
    if (this.seccion() === 'inventario') this.inventarioFiltro.update(f => ({ ...f, pagina }));
    else this.movimientosFiltro.update(f => ({ ...f, pagina }));
    void this.cargar();
  }

  async cargar(): Promise<void> {
    const n = ++this.secuencia;
    const seccion = this.seccion();
    this.pedidos.set(null);
    this.inventario.set(null);
    this.movimientos.set(null);
    this.estado.set('cargando');
    this.error.set('');
    try {
      if (seccion === 'pedidos') {
        const valor = await this.servicio.pedidosPorEstado(this.periodo());
        if (n !== this.secuencia) return;
        this.pedidos.set(valor);
      } else if (seccion === 'inventario') {
        const valor = await this.servicio.inventario(this.inventarioFiltro());
        if (n !== this.secuencia) return;
        this.inventario.set(valor);
      } else {
        const valor = await this.servicio.movimientos(this.movimientosFiltro());
        if (n !== this.secuencia) return;
        this.movimientos.set(valor);
      }
      this.estado.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      if (error instanceof ErrorReportesApi && error.estado === 401) { this.sesionVencida.emit(); return; }
      this.error.set(mensajeReportes(error));
      this.estado.set(error instanceof ErrorReportesApi && error.estado === 403 ? 'sin_permiso' : 'error');
    }
  }
}
