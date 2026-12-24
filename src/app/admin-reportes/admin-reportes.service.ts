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
}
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
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch) {}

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
    return { periodo: valor.periodo, zona: valor.zona, actualizado_en: valor.actualizado_en, productos_registrados: valor['productos_registrados'], pedidos_recibidos: valor['pedidos_recibidos'], pedidos_operativos: valor['pedidos_operativos'], pedidos_pendientes: valor['pedidos_pendientes'], existencias_bajas: { agotados: valor['existencias_bajas']['agotados'], bajo_minimo: valor['existencias_bajas']['bajo_minimo'] }, pedidos_recientes: valor['pedidos_recientes'].map(p => ({ id_pedido: p.id_pedido, codigo: p.codigo, estado: p.estado, fecha_pedido: p.fecha_pedido, total: p.total })) };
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
