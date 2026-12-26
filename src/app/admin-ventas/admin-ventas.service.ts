import { ErrorAdminApi, Paginacion, esEntero, esFechaHora, esId, esImporte, esImporteONulo, esMes, esObjeto, esPaginacion, esTextoLibre, solicitarApi } from './api-comun';

export type OrigenVenta = 'pedido' | 'presencial';
export type EstadoVenta = 'registrada' | 'anulada';

export interface LineaNuevaVenta { id_producto: string; cantidad: number }
export interface LineaComprobante { id_producto: string; cantidad: number; precio_unitario: string; subtotal: string }
export interface ComprobanteVenta { id_venta: string; numero_venta: string; fecha: string; lineas: LineaComprobante[]; total: string; repetida: boolean }
export interface ResumenVenta { id_venta: string; numero_venta: string; fecha: string; origen: OrigenVenta; estado: EstadoVenta; total: string }
export interface PaginaVentas { mes: string; datos: ResumenVenta[]; paginacion: Paginacion; total_mes: { registros: number; total: string } }
export interface LineaDetalleVenta { id_producto: string; cantidad: number; precio_unitario: string; subtotal: string; iva_monto: string | null; costo_unitario?: string | null }
export interface DetalleVenta { id_venta: string; numero_venta: string; fecha: string; origen: OrigenVenta; estado: EstadoVenta; total: string; lineas: LineaDetalleVenta[] }
export interface FiltrosVentas { mes: string; origen?: OrigenVenta; estado?: EstadoVenta; pagina: number; limite: number }
export interface ResultadoAnulacion { id_venta: string; numero_venta: string; estado: 'anulada'; origen: OrigenVenta; stock_devuelto: boolean; idempotente: boolean }

export const MAXIMO_MOTIVO = 255;

export function esMotivoValido(motivo: string): boolean {
  return esTextoLibre(motivo, MAXIMO_MOTIVO);
}

const esOrigen = (valor: unknown): valor is OrigenVenta => valor === 'pedido' || valor === 'presencial';
const esEstado = (valor: unknown): valor is EstadoVenta => valor === 'registrada' || valor === 'anulada';
const FORMATO_CLAVE = /^[A-Za-z0-9_-]{16,64}$/;

function esLineaComprobante(valor: unknown): valor is LineaComprobante {
  return esObjeto(valor) && esId(valor['id_producto']) && esEntero(valor['cantidad']) && esImporte(valor['precio_unitario']) && esImporte(valor['subtotal']);
}

function esResumen(valor: unknown): valor is ResumenVenta {
  return esObjeto(valor) && esId(valor['id_venta']) && typeof valor['numero_venta'] === 'string' && esFechaHora(valor['fecha']) && esOrigen(valor['origen']) && esEstado(valor['estado']) && esImporte(valor['total']);
}

function esLineaDetalle(valor: unknown): valor is LineaDetalleVenta {
  return esObjeto(valor) && esId(valor['id_producto']) && esEntero(valor['cantidad']) && esImporte(valor['precio_unitario']) && esImporte(valor['subtotal']) && esImporteONulo(valor['iva_monto']) && (valor['costo_unitario'] === undefined || esImporteONulo(valor['costo_unitario']));
}

export class AdminVentasService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  async registrar(lineas: readonly LineaNuevaVenta[], clave?: string): Promise<ComprobanteVenta> {
    const ids = new Set(lineas.map(l => l.id_producto));
    if (!lineas.length || lineas.length > 30 || ids.size !== lineas.length || lineas.some(l => !esId(l.id_producto) || !Number.isSafeInteger(l.cantidad) || l.cantidad < 1 || l.cantidad > 999) || (clave !== undefined && !FORMATO_CLAVE.test(clave))) throw new ErrorAdminApi(400, 'entrada_invalida');
    const cuerpo = { lineas: lineas.map(l => ({ id_producto: l.id_producto, cantidad: l.cantidad })), edad_verificada: true, metodo_pago: 'efectivo' };
    const valor = await solicitarApi(this.solicitar, this.token(), '/api/admin/ventas', 'POST', cuerpo, clave);
    if (!esObjeto(valor) || !esId(valor['id_venta']) || typeof valor['numero_venta'] !== 'string' || !esFechaHora(valor['fecha']) || !Array.isArray(valor['lineas']) || !valor['lineas'].every(esLineaComprobante) || !esImporte(valor['total']) || typeof valor['repetida'] !== 'boolean') throw new ErrorAdminApi(503, 'respuesta_invalida');
    return {
      id_venta: valor['id_venta'], numero_venta: valor['numero_venta'], fecha: valor['fecha'], total: valor['total'], repetida: valor['repetida'],
      lineas: valor['lineas'].map(l => ({ id_producto: l.id_producto, cantidad: l.cantidad, precio_unitario: l.precio_unitario, subtotal: l.subtotal })),
    };
  }

  async listar(filtros: FiltrosVentas): Promise<PaginaVentas> {
    if (!esMes(filtros.mes) || !Number.isSafeInteger(filtros.pagina) || filtros.pagina < 1 || !Number.isSafeInteger(filtros.limite) || filtros.limite < 1 || filtros.limite > 50 || (filtros.origen !== undefined && !esOrigen(filtros.origen)) || (filtros.estado !== undefined && !esEstado(filtros.estado))) throw new ErrorAdminApi(400, 'entrada_invalida');
    const params = new URLSearchParams({ mes: filtros.mes, pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.origen) params.set('origen', filtros.origen);
    if (filtros.estado) params.set('estado', filtros.estado);
    const valor = await solicitarApi(this.solicitar, this.token(), `/api/admin/ventas?${params}`, 'GET');
    const total = esObjeto(valor) ? valor['total_mes'] : undefined;
    if (!esObjeto(valor) || typeof valor['mes'] !== 'string' || !esMes(valor['mes']) || !Array.isArray(valor['datos']) || !valor['datos'].every(esResumen) || !esPaginacion(valor['paginacion']) || !esObjeto(total) || !esEntero(total['registros']) || !esImporte(total['total'])) throw new ErrorAdminApi(503, 'respuesta_invalida');
    return {
      mes: valor['mes'],
      datos: valor['datos'].map(v => ({ id_venta: v.id_venta, numero_venta: v.numero_venta, fecha: v.fecha, origen: v.origen, estado: v.estado, total: v.total })),
      paginacion: { pagina: valor['paginacion'].pagina, limite: valor['paginacion'].limite, total: valor['paginacion'].total },
      total_mes: { registros: total['registros'], total: total['total'] },
    };
  }

  async anular(idVenta: string, motivo: string, clave?: string): Promise<ResultadoAnulacion> {
    if (!esId(idVenta) || !esMotivoValido(motivo) || (clave !== undefined && !FORMATO_CLAVE.test(clave))) throw new ErrorAdminApi(400, 'entrada_invalida');
    const valor = await solicitarApi(this.solicitar, this.token(), `/api/admin/ventas/${encodeURIComponent(idVenta)}/anulacion`, 'POST', { motivo: motivo.trim() }, clave);
    if (!esObjeto(valor) || valor['id_venta'] !== idVenta || typeof valor['numero_venta'] !== 'string' || valor['estado'] !== 'anulada' || !esOrigen(valor['origen']) || typeof valor['stock_devuelto'] !== 'boolean' || typeof valor['idempotente'] !== 'boolean') throw new ErrorAdminApi(503, 'respuesta_invalida');
    return { id_venta: idVenta, numero_venta: valor['numero_venta'], estado: 'anulada', origen: valor['origen'], stock_devuelto: valor['stock_devuelto'], idempotente: valor['idempotente'] };
  }

  async detalle(idVenta: string): Promise<DetalleVenta> {
    if (!esId(idVenta)) throw new ErrorAdminApi(400, 'entrada_invalida');
    const valor = await solicitarApi(this.solicitar, this.token(), `/api/admin/ventas/${encodeURIComponent(idVenta)}`, 'GET');
    const venta = esObjeto(valor) ? valor['venta'] : undefined;
    if (!esObjeto(venta) || venta['id_venta'] !== idVenta || typeof venta['numero_venta'] !== 'string' || !esFechaHora(venta['fecha']) || !esOrigen(venta['origen']) || !esEstado(venta['estado']) || !esImporte(venta['total']) || !Array.isArray(venta['lineas']) || !venta['lineas'].every(esLineaDetalle)) throw new ErrorAdminApi(503, 'respuesta_invalida');
    return {
      id_venta: idVenta, numero_venta: venta['numero_venta'], fecha: venta['fecha'], origen: venta['origen'], estado: venta['estado'], total: venta['total'],
      lineas: venta['lineas'].map(l => ({
        id_producto: l.id_producto, cantidad: l.cantidad, precio_unitario: l.precio_unitario, subtotal: l.subtotal, iva_monto: l.iva_monto,
        ...(l.costo_unitario !== undefined ? { costo_unitario: l.costo_unitario } : {}),
      })),
    };
  }
}
