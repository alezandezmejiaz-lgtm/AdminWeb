export type EstadoExistencia = 'agotado' | 'bajo_minimo' | 'disponible';
export type TipoMovimiento = 'entrada' | 'salida' | 'ajuste' | 'venta' | 'reversion';
export type TipoManual = 'entrada' | 'salida' | 'ajuste';

export interface Existencia {
  id_producto: string;
  nombre: string;
  stock_actual: number;
  stock_minimo: number;
  estado: EstadoExistencia;
}

export interface PaginaExistencias { existencias: Existencia[]; pagina: number; limite: number; total: number }
export interface Movimiento {
  id_movimiento: string;
  tipo: TipoMovimiento;
  cantidad_cambio: number;
  motivo: string | null;
  referencia_tipo: string | null;
  referencia_id: string | null;
  fecha: string;
  id_usuario: string | null;
}
export interface PaginaMovimientos { id_producto: string; movimientos: Movimiento[]; pagina: number; limite: number; total: number }
export interface MovimientoRegistrado {
  id_movimiento: string;
  id_producto: string;
  tipo: TipoManual;
  cantidad_cambio: number;
  stock_anterior: number;
  stock_actual: number;
  stock_minimo: number;
  estado: EstadoExistencia;
  repetida: boolean;
  alerta?: boolean;
}
export interface MinimoActualizado {
  id_producto: string;
  stock_minimo: number;
  stock_actual: number;
  estado: EstadoExistencia;
  cambio: boolean;
  alerta: boolean;
}

export class ErrorInventarioApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para esta operación. El servidor ha denegado el acceso.',
  entrada_invalida: 'Revise los filtros, las cantidades y el motivo. No se registró el cambio.',
  no_encontrado: 'El producto o su inventario ya no está disponible. Actualice el listado.',
  stock_insuficiente: 'No hay existencias suficientes. Revise el inventario antes de decidir.',
  stock_maximo_excedido: 'El resultado supera el máximo de existencias permitido.',
  clave_idempotencia_reutilizada: 'La solicitud ya se usó con otros datos. Consulte el historial antes de volver a intentar.',
  conflicto_concurrencia: 'Hubo un conflicto entre operaciones. Consulte el historial antes de volver a intentar; el resultado anterior no está confirmado.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere antes de volver a intentar.',
  no_disponible: 'Servicio no disponible. Consulte el historial antes de repetir una operación; no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta. Consulte el historial antes de volver a intentar; no se confirma ningún cambio.',
};

export function mensajeInventario(error: unknown): string {
  return error instanceof ErrorInventarioApi ? MENSAJES[error.codigo] ?? 'No se pudo completar la operación. Consulte el historial antes de volver a intentar.' : 'No se pudo conectar con el servicio. Consulte el historial antes de volver a intentar.';
}

const esEstado = (valor: unknown): valor is EstadoExistencia => valor === 'agotado' || valor === 'bajo_minimo' || valor === 'disponible';
const esNatural = (valor: unknown): valor is number => Number.isSafeInteger(valor) && typeof valor === 'number' && valor >= 0;
const esPagina = (valor: { pagina: number; limite: number; total: number } | null | undefined): boolean => Boolean(valor && Number.isSafeInteger(valor.pagina) && valor.pagina >= 1 && Number.isSafeInteger(valor.limite) && valor.limite >= 1 && valor.limite <= 100 && esNatural(valor.total));
const esExistencia = (valor: Existencia): boolean => typeof valor?.id_producto === 'string' && typeof valor.nombre === 'string' && esNatural(valor.stock_actual) && esNatural(valor.stock_minimo) && esEstado(valor.estado);

export class AdminInventarioService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async api<T>(ruta: string, metodo: 'GET' | 'POST' | 'PUT' = 'GET', cuerpo?: object): Promise<T> {
    const respuesta = await this.solicitar(`/api/admin/inventario${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      cache: 'no-store',
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = contenido && typeof contenido === 'object' && 'error' in contenido && typeof contenido.error === 'string' ? contenido.error : 'no_disponible';
      throw new ErrorInventarioApi(respuesta.status, codigo);
    }
    return contenido as T;
  }

  async listar(filtros: { pagina: number; limite: number; estado?: EstadoExistencia; q?: string }): Promise<PaginaExistencias> {
    const params = new URLSearchParams({ pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.estado) params.set('estado', filtros.estado);
    if (filtros.q) params.set('q', filtros.q);
    const resultado = await this.api<PaginaExistencias>(`?${params}`);
    if (!esPagina(resultado) || !Array.isArray(resultado.existencias) || !resultado.existencias.every(esExistencia)) throw new ErrorInventarioApi(503, 'respuesta_invalida');
    return resultado;
  }

  async movimientos(id: string, pagina: number, limite = 20): Promise<PaginaMovimientos> {
    const params = new URLSearchParams({ pagina: String(pagina), limite: String(limite) });
    const resultado = await this.api<PaginaMovimientos>(`/${encodeURIComponent(id)}/movimientos?${params}`);
    if (resultado?.id_producto !== id || !esPagina(resultado) || !Array.isArray(resultado.movimientos) || !resultado.movimientos.every(m =>
      typeof m?.id_movimiento === 'string' && ['entrada', 'salida', 'ajuste', 'venta', 'reversion'].includes(m.tipo) && Number.isSafeInteger(m.cantidad_cambio) && typeof m.fecha === 'string' && (m.motivo === null || typeof m.motivo === 'string'))) throw new ErrorInventarioApi(503, 'respuesta_invalida');
    return resultado;
  }

  private async registrar(id: string, ruta: 'entradas' | 'salidas' | 'ajustes', cuerpo: object, tipo: TipoManual): Promise<MovimientoRegistrado> {
    const resultado = await this.api<MovimientoRegistrado>(`/${encodeURIComponent(id)}/${ruta}`, 'POST', cuerpo);
    if (resultado?.id_producto !== id || resultado.tipo !== tipo || typeof resultado.id_movimiento !== 'string' || !esNatural(resultado.stock_actual) || !esNatural(resultado.stock_minimo) || !esEstado(resultado.estado) || !Number.isSafeInteger(resultado.cantidad_cambio) || typeof resultado.repetida !== 'boolean') throw new ErrorInventarioApi(503, 'respuesta_invalida');
    return resultado;
  }

  entrada(id: string, cantidad: number, motivo?: string): Promise<MovimientoRegistrado> {
    return this.registrar(id, 'entradas', { cantidad, ...(motivo ? { motivo } : {}) }, 'entrada');
  }

  salida(id: string, cantidad: number, motivo?: string): Promise<MovimientoRegistrado> {
    return this.registrar(id, 'salidas', { cantidad, ...(motivo ? { motivo } : {}) }, 'salida');
  }

  ajuste(id: string, cambio: number, motivo: string): Promise<MovimientoRegistrado> {
    return this.registrar(id, 'ajustes', { cambio, motivo }, 'ajuste');
  }

  async minimo(id: string, stock_minimo: number): Promise<MinimoActualizado> {
    const resultado = await this.api<MinimoActualizado>(`/${encodeURIComponent(id)}/minimo`, 'PUT', { stock_minimo });
    if (resultado?.id_producto !== id || !esNatural(resultado.stock_actual) || !esNatural(resultado.stock_minimo) || !esEstado(resultado.estado) || typeof resultado.cambio !== 'boolean' || typeof resultado.alerta !== 'boolean') throw new ErrorInventarioApi(503, 'respuesta_invalida');
    return resultado;
  }
}
