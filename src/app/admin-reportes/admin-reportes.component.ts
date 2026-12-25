import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, input, output, signal } from '@angular/core';
import { Agrupacion, AdminReportesService, DomiciliosReporte, ErrorReportesApi, EstadoExistencia, FiltroExportacion, FiltroInventario, FiltroMovimientos, FiltroProductosVendidos, FiltroUtilidades, FiltroVentas, InventarioReporte, IvaReporte, OrdenProductos, PaginaReporte, PedidosPorEstado, PerdidasReporte, Periodo, ProductosVendidosReporte, ReporteExportable, TipoMovimiento, UtilidadesReporte, VentasReporte, descargarArchivo, limiteTopValido, mensajeExportacion, mensajeReportes, mesActualEcuador, mesValido, MovimientoReporte, periodoValido } from './admin-reportes.service';

type Seccion = 'pedidos' | 'inventario' | 'movimientos' | 'ventas' | 'productos' | 'utilidades' | 'iva' | 'perdidas' | 'domicilios';
export interface BarraGrafica { etiqueta: string; texto: string; porcentaje: number; negativo: boolean }
interface DatoBarra { etiqueta: string; valor: string; texto?: string }

const REPORTE_POR_SECCION: Record<Seccion, ReporteExportable> = {
  pedidos: 'pedidos-por-estado', inventario: 'inventario', movimientos: 'movimientos', ventas: 'ventas', productos: 'productos-vendidos', utilidades: 'utilidades', iva: 'iva', perdidas: 'perdidas', domicilios: 'domicilios',
};

function aCentimos(valor: string): bigint {
  const partes = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(valor);
  if (!partes) return 0n;
  const centimos = BigInt(partes[2]) * 100n + BigInt((partes[3] ?? '').padEnd(2, '0') || '0');
  return partes[1] ? -centimos : centimos;
}

export function construirBarras(datos: readonly DatoBarra[]): BarraGrafica[] {
  const valores = datos.map(d => aCentimos(d.valor));
  const maximo = valores.reduce((m, v) => (v > m ? v : m), 0n);
  return datos.map((d, i) => ({
    etiqueta: d.etiqueta,
    texto: d.texto ?? d.valor,
    porcentaje: maximo > 0n && valores[i] > 0n ? Number((valores[i] * 1000n) / maximo) / 10 : 0,
    negativo: valores[i] < 0n,
  }));
}

@Component({ selector: 'app-admin-reportes', imports: [NgTemplateOutlet], templateUrl: './admin-reportes.component.html', styleUrl: './admin-reportes.component.scss' })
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
  readonly ventasFiltro = signal<FiltroVentas>({ ...mesActualEcuador(), agrupacion: 'dia' });
  readonly productosFiltro = signal<FiltroProductosVendidos>({ ...mesActualEcuador(), orden: 'mas', limite: 10 });
  readonly utilidadesFiltro = signal<FiltroUtilidades>({ ...mesActualEcuador(), agrupacion: 'mes', limite: 20 });
  readonly ivaFiltro = signal<Periodo>(mesActualEcuador());
  readonly perdidasFiltro = signal<Periodo>(mesActualEcuador());
  readonly domiciliosMes = signal(mesActualEcuador().desde.slice(0, 7));
  readonly pedidos = signal<PedidosPorEstado | null>(null);
  readonly inventario = signal<PaginaReporte<InventarioReporte> | null>(null);
  readonly movimientos = signal<(PaginaReporte<MovimientoReporte> & { periodo: Periodo }) | null>(null);
  readonly ventas = signal<VentasReporte | null>(null);
  readonly productos = signal<ProductosVendidosReporte | null>(null);
  readonly utilidades = signal<UtilidadesReporte | null>(null);
  readonly iva = signal<IvaReporte | null>(null);
  readonly perdidas = signal<PerdidasReporte | null>(null);
  readonly domicilios = signal<DomiciliosReporte | null>(null);
  readonly exportando = signal(false);
  readonly errorExportacion = signal('');
  readonly avisoExportacion = signal('');
  private secuencia = 0;
  readonly nombresEstado: Record<string, string> = { pendiente: 'Pendiente', confirmado: 'Confirmado', en_preparacion: 'En preparación', preparado: 'Preparado', entregado: 'Entregado', cancelado: 'Cancelado', agotado: 'Agotado', bajo_minimo: 'Bajo mínimo', disponible: 'Disponible' };
  readonly nombresTipo: Record<TipoMovimiento, string> = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste', venta: 'Venta (movimiento de stock)', reversion: 'Reversión de stock' };
  readonly nombresAgrupacion: Record<Agrupacion, string> = { dia: 'Día', semana: 'Semana (desde el lunes)', mes: 'Mes' };
  readonly nombresCausa: Record<string, string> = { danado: 'Dañado', roto: 'Roto', caducado: 'Caducado' };
  readonly nombresGasto: Record<string, string> = { combustible: 'Combustible', transporte: 'Transporte' };
  readonly nombresMetodo: Record<string, string> = { efectivo: 'Efectivo', banca_movil: 'Banca móvil' };
  readonly nombresCanal: Record<string, string> = { local: 'Ventas locales', digital: 'Ventas digitales' };

  readonly barrasVentas = computed(() => construirBarras((this.ventas()?.datos ?? []).map(d => ({ etiqueta: d.periodo, valor: d.total_vendido, texto: `USD ${d.total_vendido}` }))));
  readonly barrasCanal = computed(() => construirBarras((this.ventas()?.por_canal ?? []).map(d => ({ etiqueta: this.nombresCanal[d.canal], valor: d.total_vendido, texto: `USD ${d.total_vendido}` }))));
  readonly barrasProductos = computed(() => construirBarras((this.productos()?.datos ?? []).map(d => ({ etiqueta: d.nombre, valor: String(d.unidades), texto: `${d.unidades} unidades` }))));
  readonly barrasUtilidades = computed(() => construirBarras((this.utilidades()?.por_periodo ?? []).map(d => ({ etiqueta: d.periodo, valor: d.utilidad_bruta, texto: `USD ${d.utilidad_bruta}${d.utilidad_bruta.startsWith('-') ? ' (negativa)' : ''}` }))));
  readonly barrasIva = computed(() => construirBarras((this.iva()?.datos ?? []).map(d => ({ etiqueta: `Tarifa ${d.tarifa} %`, valor: d.iva, texto: `USD ${d.iva}` }))));
  readonly barrasPerdidas = computed(() => construirBarras((this.perdidas()?.por_causa ?? []).map(d => ({ etiqueta: this.nombresCausa[d.causa] ?? d.causa, valor: d.valor_perdida, texto: `USD ${d.valor_perdida}` }))));
  readonly barrasDomicilios = computed(() => {
    const r = this.domicilios();
    return r ? construirBarras([{ etiqueta: 'Ingresos de domicilio', valor: r.ingresos_domicilio, texto: `USD ${r.ingresos_domicilio}` }, { etiqueta: 'Gastos de domicilio', valor: r.total_gastos, texto: `USD ${r.total_gastos}` }]) : [];
  });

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
    this.errorExportacion.set('');
    this.avisoExportacion.set('');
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

  aplicarFinanciero(evento: Event): void {
    evento.preventDefault();
    const datos = new FormData(evento.target as HTMLFormElement);
    const seccion = this.seccion();
    const invalido = () => { this.error.set(mensajeReportes(new ErrorReportesApi(400, 'entrada_invalida'))); };
    if (seccion === 'domicilios') {
      const mes = String(datos.get('mes') ?? '');
      if (!mesValido(mes)) return invalido();
      this.domiciliosMes.set(mes);
      void this.cargar();
      return;
    }
    const periodo = { desde: String(datos.get('desde') ?? ''), hasta: String(datos.get('hasta') ?? '') };
    if (!periodoValido(periodo)) return invalido();
    const agrupacion = String(datos.get('agrupacion') ?? '') as Agrupacion;
    const orden = String(datos.get('orden') ?? '') as OrdenProductos;
    const limite = Number(String(datos.get('limite') ?? '').trim());
    if (seccion === 'ventas') {
      if (!['dia', 'semana', 'mes'].includes(agrupacion)) return invalido();
      this.ventasFiltro.set({ ...periodo, agrupacion });
    } else if (seccion === 'productos') {
      if (!['mas', 'menos'].includes(orden) || !limiteTopValido(limite)) return invalido();
      this.productosFiltro.set({ ...periodo, orden, limite });
    } else if (seccion === 'utilidades') {
      if (!['dia', 'semana', 'mes'].includes(agrupacion) || !limiteTopValido(limite)) return invalido();
      this.utilidadesFiltro.set({ ...periodo, agrupacion, limite });
    } else if (seccion === 'iva') {
      this.ivaFiltro.set(periodo);
    } else if (seccion === 'perdidas') {
      this.perdidasFiltro.set(periodo);
    }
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

  private filtroExportacion(): FiltroExportacion {
    switch (this.seccion()) {
      case 'pedidos': return { periodo: this.periodo() };
      case 'inventario': { const f = this.inventarioFiltro(); return { ...(f.estado ? { estado: f.estado } : {}), ...(f.producto ? { producto: f.producto } : {}) }; }
      case 'movimientos': { const f = this.movimientosFiltro(); return { periodo: { desde: f.desde, hasta: f.hasta }, ...(f.producto ? { producto: f.producto } : {}), ...(f.tipo ? { tipo: f.tipo } : {}) }; }
      case 'ventas': { const f = this.ventasFiltro(); return { periodo: { desde: f.desde, hasta: f.hasta }, agrupacion: f.agrupacion }; }
      case 'productos': { const f = this.productosFiltro(); return { periodo: { desde: f.desde, hasta: f.hasta }, orden: f.orden }; }
      case 'utilidades': { const f = this.utilidadesFiltro(); return { periodo: { desde: f.desde, hasta: f.hasta }, agrupacion: f.agrupacion }; }
      case 'iva': return { periodo: this.ivaFiltro() };
      case 'perdidas': return { periodo: this.perdidasFiltro() };
      default: return { mes: this.domiciliosMes() };
    }
  }

  async descargarCsv(): Promise<void> {
    if (this.exportando() || this.estado() === 'cargando') return;
    this.exportando.set(true);
    this.errorExportacion.set('');
    this.avisoExportacion.set('');
    try {
      const archivo = await this.servicio.exportarCsv(REPORTE_POR_SECCION[this.seccion()], this.filtroExportacion());
      descargarArchivo(archivo);
      this.avisoExportacion.set(`Archivo ${archivo.nombre} descargado.`);
    } catch (error) {
      if (error instanceof ErrorReportesApi && error.estado === 401) { this.sesionVencida.emit(); return; }
      this.errorExportacion.set(mensajeExportacion(error));
    } finally {
      this.exportando.set(false);
    }
  }

  async cargar(): Promise<void> {
    const n = ++this.secuencia;
    const seccion = this.seccion();
    this.pedidos.set(null);
    this.inventario.set(null);
    this.movimientos.set(null);
    this.ventas.set(null);
    this.productos.set(null);
    this.utilidades.set(null);
    this.iva.set(null);
    this.perdidas.set(null);
    this.domicilios.set(null);
    this.estado.set('cargando');
    this.error.set('');
    this.errorExportacion.set('');
    this.avisoExportacion.set('');
    try {
      if (seccion === 'pedidos') {
        const valor = await this.servicio.pedidosPorEstado(this.periodo());
        if (n !== this.secuencia) return;
        this.pedidos.set(valor);
      } else if (seccion === 'inventario') {
        const valor = await this.servicio.inventario(this.inventarioFiltro());
        if (n !== this.secuencia) return;
        this.inventario.set(valor);
      } else if (seccion === 'movimientos') {
        const valor = await this.servicio.movimientos(this.movimientosFiltro());
        if (n !== this.secuencia) return;
        this.movimientos.set(valor);
      } else if (seccion === 'ventas') {
        const valor = await this.servicio.ventas(this.ventasFiltro());
        if (n !== this.secuencia) return;
        this.ventas.set(valor);
      } else if (seccion === 'productos') {
        const valor = await this.servicio.productosVendidos(this.productosFiltro());
        if (n !== this.secuencia) return;
        this.productos.set(valor);
      } else if (seccion === 'utilidades') {
        const valor = await this.servicio.utilidades(this.utilidadesFiltro());
        if (n !== this.secuencia) return;
        this.utilidades.set(valor);
      } else if (seccion === 'iva') {
        const valor = await this.servicio.iva(this.ivaFiltro());
        if (n !== this.secuencia) return;
        this.iva.set(valor);
      } else if (seccion === 'perdidas') {
        const valor = await this.servicio.perdidas(this.perdidasFiltro());
        if (n !== this.secuencia) return;
        this.perdidas.set(valor);
      } else {
        const valor = await this.servicio.domicilios(this.domiciliosMes());
        if (n !== this.secuencia) return;
        this.domicilios.set(valor);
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
