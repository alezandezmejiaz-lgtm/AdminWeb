import { ErrorAdminApi, Paginacion, esEntero, esFechaHora, esId, esImporte, esMes, esObjeto, esPaginacion, esTextoLibre, solicitarApi } from '../admin-ventas/api-comun';

export type CausaPerdida = 'danado' | 'roto' | 'caducado';
export const CAUSAS_PERDIDA: readonly { valor: CausaPerdida; etiqueta: string }[] = [
  { valor: 'danado', etiqueta: 'Dañado' },
  { valor: 'roto', etiqueta: 'Roto' },
  { valor: 'caducado', etiqueta: 'Caducado' },
];

export interface NuevaPerdida { id_producto: string; causa: CausaPerdida; cantidad: number; observacion?: string }
export interface ResultadoPerdida {
  id_movimiento: string; id_producto: string; causa: CausaPerdida; cantidad: number; stock_actual: number;
  repetida: boolean; valorada: boolean; costo_unitario?: string; valor_perdida?: string;
}
export interface FilaPerdida { id_perdida: string; fecha: string; producto: string; causa: CausaPerdida; cantidad: number; costo_unitario: string; valor_perdida: string }
export interface PaginaPerdidas { mes: string; datos: FilaPerdida[]; paginacion: Paginacion; total_mes: { registros: number; valor_perdida: string } }

const FORMATO_CLAVE = /^[A-Za-z0-9_-]{16,64}$/;
const esCausa = (valor: unknown): valor is CausaPerdida => valor === 'danado' || valor === 'roto' || valor === 'caducado';

function esFila(valor: unknown): valor is FilaPerdida {
  return esObjeto(valor) && esId(valor['id_perdida']) && esFechaHora(valor['fecha']) && typeof valor['producto'] === 'string' && esCausa(valor['causa']) && esEntero(valor['cantidad']) && esImporte(valor['costo_unitario']) && esImporte(valor['valor_perdida']);
}

export class AdminPerdidasService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  async registrar(nueva: NuevaPerdida, clave?: string): Promise<ResultadoPerdida> {
    if (!esId(nueva.id_producto) || !esCausa(nueva.causa) || !Number.isSafeInteger(nueva.cantidad) || nueva.cantidad < 1 || nueva.cantidad > 1000000 || (nueva.observacion !== undefined && !esTextoLibre(nueva.observacion, 200)) || (clave !== undefined && !FORMATO_CLAVE.test(clave))) throw new ErrorAdminApi(400, 'entrada_invalida');
    const cuerpo = { id_producto: nueva.id_producto, causa: nueva.causa, cantidad: nueva.cantidad, ...(nueva.observacion !== undefined ? { observacion: nueva.observacion.trim() } : {}) };
    const valor = await solicitarApi(this.solicitar, this.token(), '/api/admin/inventario/perdidas', 'POST', cuerpo, clave);
    if (!esObjeto(valor) || !esId(valor['id_movimiento']) || valor['id_producto'] !== nueva.id_producto || !esCausa(valor['causa']) || !esEntero(valor['cantidad']) || !esEntero(valor['stock_actual']) || typeof valor['repetida'] !== 'boolean' || typeof valor['valorada'] !== 'boolean') throw new ErrorAdminApi(503, 'respuesta_invalida');
    if (valor['valorada'] && (!esImporte(valor['costo_unitario']) || !esImporte(valor['valor_perdida']))) throw new ErrorAdminApi(503, 'respuesta_invalida');
    return {
      id_movimiento: valor['id_movimiento'], id_producto: nueva.id_producto, causa: valor['causa'], cantidad: valor['cantidad'], stock_actual: valor['stock_actual'],
      repetida: valor['repetida'], valorada: valor['valorada'],
      ...(valor['valorada'] ? { costo_unitario: valor['costo_unitario'] as string, valor_perdida: valor['valor_perdida'] as string } : {}),
    };
  }

  async listar(filtros: { mes: string; producto?: string; pagina: number; limite: number }): Promise<PaginaPerdidas> {
    if (!esMes(filtros.mes) || (filtros.producto !== undefined && !esId(filtros.producto)) || !Number.isSafeInteger(filtros.pagina) || filtros.pagina < 1 || !Number.isSafeInteger(filtros.limite) || filtros.limite < 1 || filtros.limite > 50) throw new ErrorAdminApi(400, 'entrada_invalida');
    const params = new URLSearchParams({ mes: filtros.mes, pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.producto) params.set('producto', filtros.producto);
    const valor = await solicitarApi(this.solicitar, this.token(), `/api/admin/inventario/perdidas?${params}`, 'GET');
    const total = esObjeto(valor) ? valor['total_mes'] : undefined;
    if (!esObjeto(valor) || typeof valor['mes'] !== 'string' || !esMes(valor['mes']) || !Array.isArray(valor['datos']) || !valor['datos'].every(esFila) || !esPaginacion(valor['paginacion']) || !esObjeto(total) || !esEntero(total['registros']) || !esImporte(total['valor_perdida'])) throw new ErrorAdminApi(503, 'respuesta_invalida');
    return {
      mes: valor['mes'],
      datos: valor['datos'].map(f => ({ id_perdida: f.id_perdida, fecha: f.fecha, producto: f.producto, causa: f.causa, cantidad: f.cantidad, costo_unitario: f.costo_unitario, valor_perdida: f.valor_perdida })),
      paginacion: { pagina: valor['paginacion'].pagina, limite: valor['paginacion'].limite, total: valor['paginacion'].total },
      total_mes: { registros: total['registros'], valor_perdida: total['valor_perdida'] },
    };
  }
}
