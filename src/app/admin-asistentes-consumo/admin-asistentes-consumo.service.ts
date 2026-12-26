export type EstadoConsumo = 'normal' | 'alerta' | 'bloqueado';

export interface ConsultasAsistente { asistente: string; consultas: number }
export interface ConsumoAsistentes {
  mes: string;
  consumido_usd: string;
  reservado_usd: string;
  limite_alerta_usd: string;
  limite_bloqueo_usd: string;
  estado: EstadoConsumo;
  consultas_por_asistente: ConsultasAsistente[];
}

export class ErrorConsumoApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para consultar el consumo de asistentes. El Backend denegó el acceso.',
  entrada_invalida: 'El servidor rechazó la consulta. Actualice e intente nuevamente.',
  no_disponible: 'Servicio no disponible. Intente actualizar el consumo más tarde.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. Intente actualizar nuevamente.',
};

export function mensajeConsumo(error: unknown): string {
  if (error instanceof ErrorConsumoApi) {
    if (error.estado === 401) return MENSAJES['sesion_no_valida'];
    if (error.estado === 403) return MENSAJES['sin_permiso'];
    if (error.estado === 503) return MENSAJES['no_disponible'];
    return MENSAJES[error.codigo] ?? 'No se pudo consultar el consumo. Intente actualizar nuevamente.';
  }
  return 'No se pudo conectar con el servicio. Intente actualizar nuevamente.';
}

export const ESTADOS_CONSUMO: readonly EstadoConsumo[] = ['normal', 'alerta', 'bloqueado'];

const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esMes = (valor: unknown): valor is string => typeof valor === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(valor);
const esEstado = (valor: unknown): valor is EstadoConsumo => ESTADOS_CONSUMO.includes(valor as EstadoConsumo);
const esMonto = (valor: unknown): valor is string => typeof valor === 'string' && /^\d{1,12}\.\d{2,6}$/.test(valor);
const esAsistente = (valor: unknown): valor is ConsultasAsistente => esObjeto(valor) && typeof valor['asistente'] === 'string' && valor['asistente'] !== '' && Number.isSafeInteger(valor['consultas']) && (valor['consultas'] as number) >= 0;

export const MICRO_POR_USD = 1000000n;
export const LIMITE_ALERTA_MICRO = 4n * MICRO_POR_USD;
export const LIMITE_BLOQUEO_MICRO = 5n * MICRO_POR_USD;

export function textoAMicro(valor: string): bigint {
  if (!esMonto(valor)) throw new ErrorConsumoApi(503, 'respuesta_invalida');
  const [entero, fraccion] = valor.split('.');
  return BigInt(entero) * MICRO_POR_USD + BigInt(fraccion.padEnd(6, '0'));
}

export function microATexto(micro: bigint, decimales = 6): string {
  const negativo = micro < 0n;
  const absoluto = negativo ? -micro : micro;
  const entero = absoluto / MICRO_POR_USD;
  const fraccion = String(absoluto % MICRO_POR_USD).padStart(6, '0').slice(0, decimales);
  return `${negativo ? '-' : ''}${entero}${decimales > 0 ? `.${fraccion}` : ''}`;
}

export function restanteMicro(consumido: bigint, reservado: bigint): bigint {
  const restante = LIMITE_BLOQUEO_MICRO - consumido - reservado;
  return restante > 0n ? restante : 0n;
}

export function porcentajeUsado(consumido: bigint, reservado: bigint): number {
  const total = consumido + reservado;
  if (total <= 0n) return 0;
  if (total >= LIMITE_BLOQUEO_MICRO) return 100;
  return Number((total * 10000n) / LIMITE_BLOQUEO_MICRO) / 100;
}

export function estadoDeConsumo(consumido: bigint, reservado: bigint): EstadoConsumo {
  const total = consumido + reservado;
  return total >= LIMITE_BLOQUEO_MICRO ? 'bloqueado' : total >= LIMITE_ALERTA_MICRO ? 'alerta' : 'normal';
}

export class AdminAsistentesConsumoService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  async consultar(): Promise<ConsumoAsistentes> {
    const respuesta = await this.solicitar('/api/admin/asistentes/consumo', {
      method: 'GET',
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store' },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      throw new ErrorConsumoApi(respuesta.status, codigo);
    }
    if (!esObjeto(contenido) || !esMes(contenido['mes']) || !esMonto(contenido['consumido_usd']) || !esMonto(contenido['reservado_usd']) || !esMonto(contenido['limite_alerta_usd']) || !esMonto(contenido['limite_bloqueo_usd']) || !esEstado(contenido['estado']) || !Array.isArray(contenido['consultas_por_asistente']) || !contenido['consultas_por_asistente'].every(esAsistente)) throw new ErrorConsumoApi(503, 'respuesta_invalida');
    return {
      mes: contenido['mes'],
      consumido_usd: contenido['consumido_usd'],
      reservado_usd: contenido['reservado_usd'],
      limite_alerta_usd: contenido['limite_alerta_usd'],
      limite_bloqueo_usd: contenido['limite_bloqueo_usd'],
      estado: contenido['estado'],
      consultas_por_asistente: contenido['consultas_por_asistente'].map(f => ({ asistente: f.asistente, consultas: f.consultas })),
    };
  }
}
