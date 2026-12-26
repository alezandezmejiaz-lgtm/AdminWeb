export type EstadoPedidoReporte = 'pendiente' | 'confirmado' | 'en_preparacion' | 'preparado' | 'entregado' | 'cancelado';
export type EstadoExistencia = 'agotado' | 'bajo_minimo' | 'disponible';
export type TipoMovimiento = 'entrada' | 'salida' | 'ajuste' | 'venta' | 'reversion';
export interface Periodo { desde: string; hasta: string }
export interface CabeceraReporte { periodo: Periodo; zona: string; actualizado_en: string }
export interface PedidoReciente { id_pedido: string; codigo: string; estado: EstadoPedidoReporte; fecha_pedido: string; total: string }
export interface DashboardReporte extends CabeceraReporte {
  productos_registrados: number;
  pedidos_recibidos: number;
  pedidos_operativos: number;
  pedidos_pendientes: number;
  existencias_bajas: { agotados: number; bajo_minimo: number };
  pedidos_recientes: PedidoReciente[];
  finanzas_disponible: boolean;
  finanzas?: FinanzasDashboard;
}
export interface FinanzasDashboard { ventas: { cantidad: number; total_vendido: string }; utilidad_bruta: string; iva: string; perdidas: { valor: string }; saldo_domicilios: string }
export type Agrupacion = 'dia' | 'semana' | 'mes';
export type OrdenProductos = 'mas' | 'menos';
export type ReporteFinanciero = 'ventas' | 'productos-vendidos' | 'utilidades' | 'iva' | 'perdidas' | 'domicilios';
export type ReporteExportable = 'pedidos-por-estado' | 'inventario' | 'movimientos' | ReporteFinanciero;
export interface AgregadoVentas { cantidad_ventas: number; total_vendido: string; base: string; iva: string; base_valorada: string; costo: string; utilidad_bruta: string; lineas_sin_costo: number; lineas_sin_iva: number }
export interface VentasReporte extends CabeceraReporte {
  agrupacion: Agrupacion;
  datos: (AgregadoVentas & { periodo: string })[];
  totales: AgregadoVentas;
  por_canal: (AgregadoVentas & { canal: 'local' | 'digital' })[];
  por_metodo_pago: (AgregadoVentas & { metodo: 'efectivo' | 'banca_movil' })[];
}
export interface ProductoVendido { id_producto: string; nombre: string; unidades: number; total: string; base: string; costo: string; utilidad_bruta: string; utilidad_por_unidad: string | null }
export interface ProductosVendidosReporte extends CabeceraReporte { orden: OrdenProductos; datos: ProductoVendido[] }
export interface UtilidadFila { unidades: number; base: string; costo: string; utilidad_bruta: string; utilidad_por_unidad: string | null; lineas_sin_costo: number; lineas_sin_iva: number }
export interface UtilidadesReporte extends CabeceraReporte {
  agrupacion: Agrupacion;
  por_periodo: (UtilidadFila & { periodo: string })[];
  por_producto: (UtilidadFila & { id_producto: string; nombre: string })[];
  totales: UtilidadFila;
}
export interface IvaReporte extends CabeceraReporte {
  datos: { tarifa: string; base: string; iva: string; total_vendido: string }[];
  totales: { base: string; iva: string; total_vendido: string };
  sin_iva: { lineas: number; total_vendido: string };
}
export interface PerdidaResumen { registros: number; unidades: number; valor_perdida: string }
export interface PerdidasReporte extends CabeceraReporte {
  por_causa: (PerdidaResumen & { causa: string })[];
  por_producto: (PerdidaResumen & { id_producto: string; nombre: string })[];
  totales: PerdidaResumen;
}
export interface DomiciliosReporte {
  mes: string; periodo_inicio: string; periodo_fin: string; zona: string; actualizado_en: string;
  ingresos_domicilio: string; pedidos_domicilio_entregados: number;
  gastos: { tipo: 'combustible' | 'transporte'; registros: number; monto: string }[];
  total_gastos: string; saldo_servicio: string;
}
export interface FiltroVentas extends Periodo { agrupacion: Agrupacion }
export interface FiltroProductosVendidos extends Periodo { orden: OrdenProductos; limite: number }
export interface FiltroUtilidades extends Periodo { agrupacion: Agrupacion; limite: number }
export interface ArchivoExportado { nombre: string; contenido: Blob }
export type FiltroExportacion = { periodo?: Periodo; agrupacion?: Agrupacion; orden?: OrdenProductos; mes?: string; estado?: EstadoExistencia; producto?: string; tipo?: TipoMovimiento };
export interface PedidosPorEstado extends CabeceraReporte { datos: { estado: EstadoPedidoReporte; cantidad: number }[]; total: number }
export interface InventarioReporte { id_producto: string; nombre: string; activo: boolean; stock_actual: number; stock_minimo: number; estado: EstadoExistencia }
export interface MovimientoReporte { id_movimiento: string; id_producto: string; nombre: string; tipo: TipoMovimiento; cantidad_cambio: number; fecha: string; referencia_tipo: string | null; referencia_id: string | null }
export interface PaginaReporte<T> { datos: T[]; paginacion: { pagina: number; limite: number; total: number }; zona: string; actualizado_en: string }
export interface FiltroInventario { estado?: EstadoExistencia; producto?: string; pagina: number; limite: number }
export interface FiltroMovimientos extends Periodo { producto?: string; tipo?: TipoMovimiento; pagina: number; limite: number }

export class ErrorReportesApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

export function mensajeReportes(error: unknown): string {
  if (!(error instanceof ErrorReportesApi)) return 'No se pudo conectar o verificar la respuesta. Vuelva a consultar.';
  if (error.estado === 400) return 'Los filtros o las fechas no son válidos. Revise el período, producto y tipo antes de consultar.';
  if (error.estado === 401) return 'La sesión terminó. Inicie sesión nuevamente.';
  if (error.estado === 403) return 'No tiene permiso para consultar esta información. Solicite acceso al Administrador responsable.';
  if (error.estado === 429) return 'Demasiadas solicitudes. Espere antes de volver a consultar.';
  if (error.estado === 503) return 'El servicio de reportes no está disponible o no se pudo verificar su respuesta. Vuelva a consultar.';
  return 'No fue posible consultar los reportes. Vuelva a intentarlo.';
}

const objeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const entero = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const id = (v: unknown): v is string => typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v);
const estadosPedido: EstadoPedidoReporte[] = ['pendiente', 'confirmado', 'en_preparacion', 'preparado', 'entregado', 'cancelado'];
const estadosExistencia: EstadoExistencia[] = ['agotado', 'bajo_minimo', 'disponible'];
const tipos: TipoMovimiento[] = ['entrada', 'salida', 'ajuste', 'venta', 'reversion'];
const pedido = (v: unknown): v is PedidoReciente => objeto(v) && id(v['id_pedido']) && typeof v['codigo'] === 'string' && estadosPedido.includes(v['estado'] as EstadoPedidoReporte) && typeof v['fecha_pedido'] === 'string' && typeof v['total'] === 'string';
const inventario = (v: unknown): v is InventarioReporte => objeto(v) && id(v['id_producto']) && typeof v['nombre'] === 'string' && typeof v['activo'] === 'boolean' && entero(v['stock_actual']) && entero(v['stock_minimo']) && estadosExistencia.includes(v['estado'] as EstadoExistencia);
const movimiento = (v: unknown): v is MovimientoReporte => objeto(v) && id(v['id_movimiento']) && id(v['id_producto']) && typeof v['nombre'] === 'string' && tipos.includes(v['tipo'] as TipoMovimiento) && typeof v['cantidad_cambio'] === 'number' && Number.isSafeInteger(v['cantidad_cambio']) && typeof v['fecha'] === 'string' && (v['referencia_tipo'] === null || typeof v['referencia_tipo'] === 'string') && (v['referencia_id'] === null || typeof v['referencia_id'] === 'string');
const cabecera = (v: Record<string, unknown>): v is Record<string, unknown> & CabeceraReporte => objeto(v['periodo']) && typeof v['periodo']['desde'] === 'string' && typeof v['periodo']['hasta'] === 'string' && v['zona'] === 'America/Guayaquil' && typeof v['actualizado_en'] === 'string';
const paginacion = (v: Record<string, unknown>): v is Record<string, unknown> & PaginaReporte<unknown> => objeto(v['paginacion']) && entero(v['paginacion']['pagina']) && v['paginacion']['pagina'] > 0 && entero(v['paginacion']['limite']) && v['paginacion']['limite'] > 0 && v['paginacion']['limite'] <= 100 && entero(v['paginacion']['total']) && v['zona'] === 'America/Guayaquil' && typeof v['actualizado_en'] === 'string' && Array.isArray(v['datos']);

const IMPORTE = /^-?\d{1,12}(\.\d{1,2})?$/;
const importe = (v: unknown): v is string => typeof v === 'string' && IMPORTE.test(v);
const importeONulo = (v: unknown): v is string | null => v === null || importe(v);
const agrupaciones: Agrupacion[] = ['dia', 'semana', 'mes'];
const esAgrupacion = (v: unknown): v is Agrupacion => agrupaciones.includes(v as Agrupacion);
const tiposGasto = ['combustible', 'transporte'];
export const mesValido = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const invalido = () => new ErrorReportesApi(503, 'respuesta_invalida');

function agregado(v: unknown): v is AgregadoVentas {
  return objeto(v) && entero(v['cantidad_ventas']) && importe(v['total_vendido']) && importe(v['base']) && importe(v['iva']) && importe(v['base_valorada']) && importe(v['costo']) && importe(v['utilidad_bruta']) && entero(v['lineas_sin_costo']) && entero(v['lineas_sin_iva']);
}
const proyectarAgregado = (v: AgregadoVentas): AgregadoVentas => ({ cantidad_ventas: v.cantidad_ventas, total_vendido: v.total_vendido, base: v.base, iva: v.iva, base_valorada: v.base_valorada, costo: v.costo, utilidad_bruta: v.utilidad_bruta, lineas_sin_costo: v.lineas_sin_costo, lineas_sin_iva: v.lineas_sin_iva });
function utilidadFila(v: unknown): v is UtilidadFila {
  return objeto(v) && entero(v['unidades']) && importe(v['base']) && importe(v['costo']) && importe(v['utilidad_bruta']) && importeONulo(v['utilidad_por_unidad']) && entero(v['lineas_sin_costo']) && entero(v['lineas_sin_iva']);
}
const proyectarUtilidad = (v: UtilidadFila): UtilidadFila => ({ unidades: v.unidades, base: v.base, costo: v.costo, utilidad_bruta: v.utilidad_bruta, utilidad_por_unidad: v.utilidad_por_unidad, lineas_sin_costo: v.lineas_sin_costo, lineas_sin_iva: v.lineas_sin_iva });
const resumenPerdida = (v: unknown): v is PerdidaResumen => objeto(v) && entero(v['registros']) && entero(v['unidades']) && importe(v['valor_perdida']);
const proyectarPerdida = (v: PerdidaResumen): PerdidaResumen => ({ registros: v.registros, unidades: v.unidades, valor_perdida: v.valor_perdida });

function finanzasDe(valor: Record<string, unknown>): FinanzasDashboard {
  const ventas = valor['ventas'];
  const perdidas = valor['perdidas'];
  if (!objeto(ventas) || !entero(ventas['cantidad']) || !importe(ventas['total_vendido']) || !importe(valor['utilidad_bruta']) || !importe(valor['iva']) || !objeto(perdidas) || !importe(perdidas['valor']) || !importe(valor['saldo_domicilios'])) throw invalido();
  return { ventas: { cantidad: ventas['cantidad'], total_vendido: ventas['total_vendido'] }, utilidad_bruta: valor['utilidad_bruta'], iva: valor['iva'], perdidas: { valor: perdidas['valor'] }, saldo_domicilios: valor['saldo_domicilios'] };
}

export function limiteTopValido(limite: number): boolean { return Number.isSafeInteger(limite) && limite >= 1 && limite <= 50; }

export function sumarImportes(valores: readonly string[]): string {
  let total = 0n;
  for (const v of valores) {
    const partes = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(v);
    if (!partes) throw new ErrorReportesApi(503, 'respuesta_invalida');
    const centimos = BigInt(partes[2]) * 100n + BigInt((partes[3] ?? '').padEnd(2, '0') || '0');
    total += partes[1] ? -centimos : centimos;
  }
  const abs = total < 0n ? -total : total;
  return `${total < 0n ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

export function mensajeExportacion(error: unknown): string {
  if (!(error instanceof ErrorReportesApi)) return 'No se pudo descargar el archivo. Compruebe la conexión e intente nuevamente.';
  if (error.estado === 400) return 'Los filtros o las fechas no son válidos. Revise los datos antes de descargar.';
  if (error.estado === 401) return 'La sesión terminó. Inicie sesión nuevamente.';
  if (error.estado === 403) return 'No tiene permiso para exportar';
  if (error.estado === 422) return 'No se puede exportar: la consulta excede el límite de 20 000 filas o no hay filas que exportar. Reduzca el período o los filtros.';
  if (error.estado === 503) return 'El servicio de exportación no está disponible. Vuelva a intentarlo más tarde.';
  return 'No fue posible descargar el archivo. Vuelva a intentarlo.';
}

export function nombreArchivoDescarga(disposicion: string | null, reporte: string): string {
  const seguro = /^[A-Za-z0-9][A-Za-z0-9._-]{0,98}\.csv$/;
  const encontrado = disposicion ? /filename="([^"\\/]+)"/i.exec(disposicion)?.[1] : undefined;
  return encontrado && seguro.test(encontrado) ? encontrado : `reporte-${reporte.replace(/[^A-Za-z0-9-]/g, '')}.csv`;
}

export function descargarArchivo(archivo: ArchivoExportado): void {
  const url = URL.createObjectURL(archivo.contenido);
  try {
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = archivo.nombre;
    enlace.rel = 'noopener';
    enlace.style.display = 'none';
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function periodoValido(p: Periodo): boolean {
  const valido = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  if (!valido(p.desde) || !valido(p.hasta) || p.desde >= p.hasta) return false;
  return (Date.parse(`${p.hasta}T00:00:00Z`) - Date.parse(`${p.desde}T00:00:00Z`)) / 86400000 <= 366;
}

export function mesActualEcuador(ahora = new Date()): Periodo {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit' }).formatToParts(ahora);
  const anio = Number(partes.find(p => p.type === 'year')?.value);
  const mes = Number(partes.find(p => p.type === 'month')?.value);
  return { desde: `${anio}-${String(mes).padStart(2, '0')}-01`, hasta: mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01` };
}

function validarPeriodo(p: Periodo): URLSearchParams {
  if (!periodoValido(p)) throw new ErrorReportesApi(400, 'entrada_invalida');
  return new URLSearchParams({ desde: p.desde, hasta: p.hasta });
}

function validarPagina(pagina: number, limite: number, producto?: string): URLSearchParams {
  if (!Number.isSafeInteger(pagina) || pagina < 1 || pagina > 100000 || !Number.isSafeInteger(limite) || limite < 1 || limite > 100 || (producto !== undefined && !id(producto))) throw new ErrorReportesApi(400, 'entrada_invalida');
  const params = new URLSearchParams({ pagina: String(pagina), limite: String(limite) });
  if (producto !== undefined) params.set('producto', producto);
  return params;
}

export class AdminReportesService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async obtener(ruta: string, params: URLSearchParams): Promise<unknown> {
    const respuesta = await this.solicitar(`/api/admin/reportes/${ruta}?${params}`, {
      method: 'GET', headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store' }, cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    const valor: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new ErrorReportesApi(respuesta.status, objeto(valor) && typeof valor['error'] === 'string' ? valor['error'] : 'no_disponible');
    return valor;
  }

  async dashboard(periodo: Periodo): Promise<DashboardReporte> {
    const valor = await this.obtener('dashboard', validarPeriodo(periodo));
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== periodo.desde || valor.periodo.hasta !== periodo.hasta || !entero(valor['productos_registrados']) || !entero(valor['pedidos_recibidos']) || !entero(valor['pedidos_operativos']) || !entero(valor['pedidos_pendientes']) || !objeto(valor['existencias_bajas']) || !entero(valor['existencias_bajas']['agotados']) || !entero(valor['existencias_bajas']['bajo_minimo']) || !Array.isArray(valor['pedidos_recientes']) || !valor['pedidos_recientes'].every(pedido)) throw new ErrorReportesApi(503, 'respuesta_invalida');
    const finanzas = valor['finanzas_disponible'] === true ? finanzasDe(valor) : undefined;
    return { periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en, productos_registrados: valor['productos_registrados'], pedidos_recibidos: valor['pedidos_recibidos'], pedidos_operativos: valor['pedidos_operativos'], pedidos_pendientes: valor['pedidos_pendientes'], existencias_bajas: { agotados: valor['existencias_bajas']['agotados'], bajo_minimo: valor['existencias_bajas']['bajo_minimo'] }, pedidos_recientes: valor['pedidos_recientes'].map(p => ({ id_pedido: p.id_pedido, codigo: p.codigo, estado: p.estado, fecha_pedido: p.fecha_pedido, total: p.total })), finanzas_disponible: finanzas !== undefined, ...(finanzas ? { finanzas } : {}) };
  }

  async ventas(f: FiltroVentas): Promise<VentasReporte> {
    if (!esAgrupacion(f.agrupacion)) throw new ErrorReportesApi(400, 'entrada_invalida');
    const params = validarPeriodo(f);
    params.set('agrupacion', f.agrupacion);
    const valor = await this.obtener('ventas', params);
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== f.desde || valor.periodo.hasta !== f.hasta || valor['agrupacion'] !== f.agrupacion || !Array.isArray(valor['datos']) || !valor['datos'].every(d => agregado(d) && typeof (d as unknown as Record<string, unknown>)['periodo'] === 'string') || !agregado(valor['totales']) || !Array.isArray(valor['por_canal']) || !valor['por_canal'].every(d => agregado(d) && ['local', 'digital'].includes(String((d as unknown as Record<string, unknown>)['canal']))) || !Array.isArray(valor['por_metodo_pago']) || !valor['por_metodo_pago'].every(d => agregado(d) && ['efectivo', 'banca_movil'].includes(String((d as unknown as Record<string, unknown>)['metodo'])))) throw invalido();
    const datos = valor['datos'] as (AgregadoVentas & { periodo: string })[];
    const canales = valor['por_canal'] as (AgregadoVentas & { canal: 'local' | 'digital' })[];
    const metodos = valor['por_metodo_pago'] as (AgregadoVentas & { metodo: 'efectivo' | 'banca_movil' })[];
    return {
      periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en, agrupacion: f.agrupacion,
      datos: datos.map(d => ({ periodo: d.periodo, ...proyectarAgregado(d) })),
      totales: proyectarAgregado(valor['totales']),
      por_canal: canales.map(d => ({ canal: d.canal, ...proyectarAgregado(d) })),
      por_metodo_pago: metodos.map(d => ({ metodo: d.metodo, ...proyectarAgregado(d) })),
    };
  }

  async productosVendidos(f: FiltroProductosVendidos): Promise<ProductosVendidosReporte> {
    if ((f.orden !== 'mas' && f.orden !== 'menos') || !limiteTopValido(f.limite)) throw new ErrorReportesApi(400, 'entrada_invalida');
    const params = validarPeriodo(f);
    params.set('orden', f.orden);
    params.set('limite', String(f.limite));
    const valor = await this.obtener('productos-vendidos', params);
    const fila = (d: unknown): d is ProductoVendido => objeto(d) && id(d['id_producto']) && typeof d['nombre'] === 'string' && entero(d['unidades']) && importe(d['total']) && importe(d['base']) && importe(d['costo']) && importe(d['utilidad_bruta']) && importeONulo(d['utilidad_por_unidad']);
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== f.desde || valor.periodo.hasta !== f.hasta || valor['orden'] !== f.orden || !Array.isArray(valor['datos']) || !valor['datos'].every(fila) || valor['datos'].length > f.limite) throw invalido();
    return { periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en, orden: f.orden, datos: valor['datos'].map(d => ({ id_producto: d.id_producto, nombre: d.nombre, unidades: d.unidades, total: d.total, base: d.base, costo: d.costo, utilidad_bruta: d.utilidad_bruta, utilidad_por_unidad: d.utilidad_por_unidad })) };
  }

  async utilidades(f: FiltroUtilidades): Promise<UtilidadesReporte> {
    if (!esAgrupacion(f.agrupacion) || !limiteTopValido(f.limite)) throw new ErrorReportesApi(400, 'entrada_invalida');
    const params = validarPeriodo(f);
    params.set('agrupacion', f.agrupacion);
    params.set('limite', String(f.limite));
    const valor = await this.obtener('utilidades', params);
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== f.desde || valor.periodo.hasta !== f.hasta || valor['agrupacion'] !== f.agrupacion || !Array.isArray(valor['por_periodo']) || !valor['por_periodo'].every(d => utilidadFila(d) && typeof (d as unknown as Record<string, unknown>)['periodo'] === 'string') || !Array.isArray(valor['por_producto']) || !valor['por_producto'].every(d => utilidadFila(d) && id((d as unknown as Record<string, unknown>)['id_producto']) && typeof (d as unknown as Record<string, unknown>)['nombre'] === 'string') || !utilidadFila(valor['totales'])) throw invalido();
    const periodos = valor['por_periodo'] as (UtilidadFila & { periodo: string })[];
    const productos = valor['por_producto'] as (UtilidadFila & { id_producto: string; nombre: string })[];
    return {
      periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en, agrupacion: f.agrupacion,
      por_periodo: periodos.map(d => ({ periodo: d.periodo, ...proyectarUtilidad(d) })),
      por_producto: productos.map(d => ({ id_producto: d.id_producto, nombre: d.nombre, ...proyectarUtilidad(d) })),
      totales: proyectarUtilidad(valor['totales']),
    };
  }

  async iva(periodo: Periodo): Promise<IvaReporte> {
    const valor = await this.obtener('iva', validarPeriodo(periodo));
    const totales = objeto(valor) ? valor['totales'] : undefined;
    const sinIva = objeto(valor) ? valor['sin_iva'] : undefined;
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== periodo.desde || valor.periodo.hasta !== periodo.hasta || !Array.isArray(valor['datos']) || !valor['datos'].every(d => objeto(d) && importe(d['tarifa']) && importe(d['base']) && importe(d['iva']) && importe(d['total_vendido'])) || !objeto(totales) || !importe(totales['base']) || !importe(totales['iva']) || !importe(totales['total_vendido']) || !objeto(sinIva) || !entero(sinIva['lineas']) || !importe(sinIva['total_vendido'])) throw invalido();
    return {
      periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en,
      datos: valor['datos'].map(d => ({ tarifa: d.tarifa, base: d.base, iva: d.iva, total_vendido: d.total_vendido })),
      totales: { base: totales['base'], iva: totales['iva'], total_vendido: totales['total_vendido'] },
      sin_iva: { lineas: sinIva['lineas'], total_vendido: sinIva['total_vendido'] },
    };
  }

  async perdidas(periodo: Periodo): Promise<PerdidasReporte> {
    const valor = await this.obtener('perdidas', validarPeriodo(periodo));
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== periodo.desde || valor.periodo.hasta !== periodo.hasta || !Array.isArray(valor['por_causa']) || !valor['por_causa'].every(d => resumenPerdida(d) && typeof (d as unknown as Record<string, unknown>)['causa'] === 'string') || !Array.isArray(valor['por_producto']) || !valor['por_producto'].every(d => resumenPerdida(d) && id((d as unknown as Record<string, unknown>)['id_producto']) && typeof (d as unknown as Record<string, unknown>)['nombre'] === 'string') || !resumenPerdida(valor['totales'])) throw invalido();
    const causas = valor['por_causa'] as (PerdidaResumen & { causa: string })[];
    const productos = valor['por_producto'] as (PerdidaResumen & { id_producto: string; nombre: string })[];
    return {
      periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en,
      por_causa: causas.map(d => ({ causa: d.causa, ...proyectarPerdida(d) })),
      por_producto: productos.map(d => ({ id_producto: d.id_producto, nombre: d.nombre, ...proyectarPerdida(d) })),
      totales: proyectarPerdida(valor['totales']),
    };
  }

  async domicilios(mes: string): Promise<DomiciliosReporte> {
    if (!mesValido(mes)) throw new ErrorReportesApi(400, 'entrada_invalida');
    const valor = await this.obtener('domicilios', new URLSearchParams({ mes }));
    if (!objeto(valor) || valor['mes'] !== mes || typeof valor['periodo_inicio'] !== 'string' || typeof valor['periodo_fin'] !== 'string' || valor['zona'] !== 'America/Guayaquil' || typeof valor['actualizado_en'] !== 'string' || !importe(valor['ingresos_domicilio']) || !entero(valor['pedidos_domicilio_entregados']) || !Array.isArray(valor['gastos']) || !valor['gastos'].every(g => objeto(g) && tiposGasto.includes(String(g['tipo'])) && entero(g['registros']) && importe(g['monto'])) || !importe(valor['total_gastos']) || !importe(valor['saldo_servicio'])) throw invalido();
    return {
      mes, periodo_inicio: valor['periodo_inicio'], periodo_fin: valor['periodo_fin'], zona: valor['zona'], actualizado_en: valor['actualizado_en'],
      ingresos_domicilio: valor['ingresos_domicilio'], pedidos_domicilio_entregados: valor['pedidos_domicilio_entregados'],
      gastos: valor['gastos'].map(g => ({ tipo: g['tipo'] as 'combustible' | 'transporte', registros: g['registros'] as number, monto: g['monto'] as string })),
      total_gastos: valor['total_gastos'], saldo_servicio: valor['saldo_servicio'],
    };
  }

  async exportarCsv(reporte: ReporteExportable, filtro: FiltroExportacion): Promise<ArchivoExportado> {
    const params = new URLSearchParams();
    const conPeriodo = ['pedidos-por-estado', 'movimientos', 'ventas', 'productos-vendidos', 'utilidades', 'iva', 'perdidas'].includes(reporte);
    if (conPeriodo) {
      if (!filtro.periodo || !periodoValido(filtro.periodo)) throw new ErrorReportesApi(400, 'entrada_invalida');
      params.set('desde', filtro.periodo.desde);
      params.set('hasta', filtro.periodo.hasta);
    }
    if (reporte === 'ventas' || reporte === 'utilidades') {
      if (!esAgrupacion(filtro.agrupacion)) throw new ErrorReportesApi(400, 'entrada_invalida');
      params.set('agrupacion', filtro.agrupacion);
    }
    if (reporte === 'productos-vendidos') {
      if (filtro.orden !== 'mas' && filtro.orden !== 'menos') throw new ErrorReportesApi(400, 'entrada_invalida');
      params.set('orden', filtro.orden);
    }
    if (reporte === 'domicilios') {
      if (!mesValido(filtro.mes)) throw new ErrorReportesApi(400, 'entrada_invalida');
      params.set('mes', filtro.mes);
    }
    if (reporte === 'inventario' || reporte === 'movimientos') {
      if ((filtro.producto !== undefined && !id(filtro.producto)) || (filtro.estado !== undefined && !estadosExistencia.includes(filtro.estado)) || (filtro.tipo !== undefined && !tipos.includes(filtro.tipo))) throw new ErrorReportesApi(400, 'entrada_invalida');
      if (filtro.producto) params.set('producto', filtro.producto);
      if (reporte === 'inventario' && filtro.estado) params.set('estado', filtro.estado);
      if (reporte === 'movimientos' && filtro.tipo) params.set('tipo', filtro.tipo);
    }
    params.set('formato', 'csv');
    const respuesta = await this.solicitar(`/api/admin/reportes/${reporte}/exportacion?${params}`, {
      method: 'GET', headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', Accept: 'text/csv' }, cache: 'no-store', signal: AbortSignal.timeout(30000),
    });
    if (!respuesta.ok) {
      const valor: unknown = await respuesta.json().catch(() => ({}));
      throw new ErrorReportesApi(respuesta.status, objeto(valor) && typeof valor['error'] === 'string' ? valor['error'] : 'no_disponible');
    }
    const contenido = await respuesta.blob();
    return { nombre: nombreArchivoDescarga(respuesta.headers.get('Content-Disposition'), reporte), contenido };
  }

  async pedidosPorEstado(periodo: Periodo): Promise<PedidosPorEstado> {
    const valor = await this.obtener('pedidos-por-estado', validarPeriodo(periodo));
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== periodo.desde || valor.periodo.hasta !== periodo.hasta || !entero(valor['total']) || !Array.isArray(valor['datos']) || valor['datos'].length !== estadosPedido.length || !valor['datos'].every(d => objeto(d) && estadosPedido.includes(d['estado'] as EstadoPedidoReporte) && entero(d['cantidad'])) || new Set(valor['datos'].map(d => d.estado)).size !== estadosPedido.length || valor['datos'].reduce((n, d) => n + d.cantidad, 0) !== valor['total']) throw new ErrorReportesApi(503, 'respuesta_invalida');
    return { periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en, total: valor['total'], datos: valor['datos'].map(d => ({ estado: d.estado, cantidad: d.cantidad })) };
  }

  async inventario(f: FiltroInventario): Promise<PaginaReporte<InventarioReporte>> {
    if (f.estado && !estadosExistencia.includes(f.estado)) throw new ErrorReportesApi(400, 'entrada_invalida');
    const params = validarPagina(f.pagina, f.limite, f.producto);
    if (f.estado) params.set('estado', f.estado);
    const valor = await this.obtener('inventario', params);
    if (!objeto(valor) || !paginacion(valor) || valor.paginacion.pagina !== f.pagina || valor.paginacion.limite !== f.limite || !valor.datos.every(inventario)) throw new ErrorReportesApi(503, 'respuesta_invalida');
    return { datos: valor.datos.map(d => ({ id_producto: d.id_producto, nombre: d.nombre, activo: d.activo, stock_actual: d.stock_actual, stock_minimo: d.stock_minimo, estado: d.estado })), paginacion: valor.paginacion, zona: valor.zona, actualizado_en: valor.actualizado_en };
  }

  async movimientos(f: FiltroMovimientos): Promise<PaginaReporte<MovimientoReporte> & CabeceraReporte> {
    const params = validarPeriodo(f);
    if (f.tipo && !tipos.includes(f.tipo)) throw new ErrorReportesApi(400, 'entrada_invalida');
    const pagina = validarPagina(f.pagina, f.limite, f.producto);
    pagina.forEach((v, k) => params.set(k, v));
    if (f.tipo) params.set('tipo', f.tipo);
    const valor = await this.obtener('movimientos', params);
    if (!objeto(valor) || !cabecera(valor) || valor.periodo.desde !== f.desde || valor.periodo.hasta !== f.hasta || !paginacion(valor) || valor.paginacion.pagina !== f.pagina || valor.paginacion.limite !== f.limite || !valor.datos.every(movimiento)) throw new ErrorReportesApi(503, 'respuesta_invalida');
    return { datos: valor.datos.map(d => ({ id_movimiento: d.id_movimiento, id_producto: d.id_producto, nombre: d.nombre, tipo: d.tipo, cantidad_cambio: d.cantidad_cambio, fecha: d.fecha, referencia_tipo: d.referencia_tipo, referencia_id: d.referencia_id })), paginacion: valor.paginacion, periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en };
  }
}
