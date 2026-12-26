import { ErrorAdminApi, Paginacion, esEntero, esFechaHora, esId, esImporte, esMes, esObjeto, esPaginacion, esTextoLibre, esTextoOpcional, solicitarApi, textoACentimos } from '../admin-ventas/api-comun';

export type TipoGasto = 'combustible' | 'transporte';
export const TIPOS_GASTO: readonly { valor: TipoGasto; etiqueta: string }[] = [
  { valor: 'combustible', etiqueta: 'Combustible' },
  { valor: 'transporte', etiqueta: 'Transporte' },
];

export interface NuevoGasto { tipo: TipoGasto; mes: string; monto: string; descripcion?: string }
export interface Gasto { id_gasto: string; tipo: TipoGasto; periodo_inicio: string; periodo_fin: string; monto: string; descripcion: string | null; fecha_registro: string }
export interface TotalTipoGasto { tipo: TipoGasto; registros: number; monto_total: string }
export interface PaginaGastos { mes: string; datos: Gasto[]; paginacion: Paginacion; totales_por_tipo: TotalTipoGasto[]; total_mes: string }

const esTipo = (valor: unknown): valor is TipoGasto => valor === 'combustible' || valor === 'transporte';

function esGasto(valor: unknown): valor is Gasto {
  return esObjeto(valor) && esId(valor['id_gasto']) && esTipo(valor['tipo']) && typeof valor['periodo_inicio'] === 'string' && typeof valor['periodo_fin'] === 'string' && esImporte(valor['monto']) && esTextoOpcional(valor['descripcion']) && esFechaHora(valor['fecha_registro']);
}

function proyeccion(valor: Gasto): Gasto {
  return { id_gasto: valor.id_gasto, tipo: valor.tipo, periodo_inicio: valor.periodo_inicio, periodo_fin: valor.periodo_fin, monto: valor.monto, descripcion: valor.descripcion ?? null, fecha_registro: valor.fecha_registro };
}

export function esMontoGastoValido(monto: string): boolean {
  const centimos = textoACentimos(monto);
  return centimos !== null && centimos > 0n;
}

export class AdminGastosService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  async registrar(nuevo: NuevoGasto): Promise<Gasto> {
    if (!esTipo(nuevo.tipo) || !esMes(nuevo.mes) || !esMontoGastoValido(nuevo.monto) || (nuevo.descripcion !== undefined && !esTextoLibre(nuevo.descripcion, 255))) throw new ErrorAdminApi(400, 'entrada_invalida');
    const cuerpo = { tipo: nuevo.tipo, mes: nuevo.mes, monto: nuevo.monto, ...(nuevo.descripcion !== undefined ? { descripcion: nuevo.descripcion.trim() } : {}) };
    const valor = await solicitarApi(this.solicitar, this.token(), '/api/admin/gastos', 'POST', cuerpo);
    if (!esObjeto(valor) || !esGasto(valor['gasto'])) throw new ErrorAdminApi(503, 'respuesta_invalida');
    return proyeccion(valor['gasto']);
  }

  async listar(filtros: { mes: string; tipo?: TipoGasto; pagina: number; limite: number }): Promise<PaginaGastos> {
    if (!esMes(filtros.mes) || (filtros.tipo !== undefined && !esTipo(filtros.tipo)) || !Number.isSafeInteger(filtros.pagina) || filtros.pagina < 1 || !Number.isSafeInteger(filtros.limite) || filtros.limite < 1 || filtros.limite > 50) throw new ErrorAdminApi(400, 'entrada_invalida');
    const params = new URLSearchParams({ mes: filtros.mes, pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.tipo) params.set('tipo', filtros.tipo);
    const valor = await solicitarApi(this.solicitar, this.token(), `/api/admin/gastos?${params}`, 'GET');
    if (!esObjeto(valor) || typeof valor['mes'] !== 'string' || !esMes(valor['mes']) || !Array.isArray(valor['datos']) || !valor['datos'].every(esGasto) || !esPaginacion(valor['paginacion']) || !Array.isArray(valor['totales_por_tipo']) || !valor['totales_por_tipo'].every((t: unknown) => esObjeto(t) && esTipo(t['tipo']) && esEntero(t['registros']) && esImporte(t['monto_total'])) || !esImporte(valor['total_mes'])) throw new ErrorAdminApi(503, 'respuesta_invalida');
    return {
      mes: valor['mes'],
      datos: valor['datos'].map(proyeccion),
      paginacion: { pagina: valor['paginacion'].pagina, limite: valor['paginacion'].limite, total: valor['paginacion'].total },
      totales_por_tipo: valor['totales_por_tipo'].map((t: TotalTipoGasto) => ({ tipo: t.tipo, registros: t.registros, monto_total: t.monto_total })),
      total_mes: valor['total_mes'],
    };
  }
}
