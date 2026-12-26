export interface Notificacion {
  id_notificacion: string;
  titulo: string;
  mensaje: string;
  tipo: string | null;
  leida: boolean;
  fecha: string;
}
export interface PaginaNotificaciones {
  datos: Notificacion[];
  paginacion: { pagina: number; limite: number; total: number };
  no_leidas: number;
}
export interface ResultadoLectura { notificacion: Notificacion; idempotente: boolean }
export interface ResultadoLecturaTodas { actualizadas: number }

export class ErrorNotificacionesApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

export function mensajeNotificaciones(error: unknown): string {
  if (!(error instanceof ErrorNotificacionesApi)) return 'No se pudo conectar o verificar la respuesta. Actualice antes de volver a intentar.';
  const mensajes: Record<string, string> = {
    entrada_invalida: 'Revise la página o el filtro antes de actualizar la bandeja.',
    sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
    sin_permiso: 'Su cuenta no tiene permiso para esta operación.',
    no_encontrado: 'La notificación no existe o no pertenece a esta cuenta. Actualice la bandeja.',
    no_disponible: 'Servicio no disponible. Actualice cuando se restablezca antes de volver a intentar.',
    respuesta_invalida: 'La respuesta del servicio no se pudo verificar. Actualice; no se confirma ningún resultado.',
  };
  return mensajes[error.codigo] ?? 'No se pudo completar la operación. Actualice antes de volver a intentar.';
}

const esObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const esId = (v: unknown): v is string => typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v);

function esNotificacion(v: unknown): v is Notificacion {
  return esObjeto(v) && esId(v['id_notificacion']) && typeof v['titulo'] === 'string' && typeof v['mensaje'] === 'string' &&
    (v['tipo'] === null || typeof v['tipo'] === 'string') && typeof v['leida'] === 'boolean' && typeof v['fecha'] === 'string';
}

/** Solo transporte: el Backend autentica y filtra siempre por el titular de la sesión. */
export class AdminNotificacionesService {
  constructor(
    private readonly token: () => string,
    private readonly solicitar: typeof fetch = fetch.bind(globalThis),
  ) {}

  private async api<T>(ruta: string, metodo: 'GET' | 'POST' = 'GET'): Promise<T> {
    const respuesta = await this.solicitar(`/api/admin/notificaciones${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store' },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const error = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      throw new ErrorNotificacionesApi(respuesta.status, error);
    }
    return contenido as T;
  }

  async listar(pagina: number, limite = 20, leida?: boolean): Promise<PaginaNotificaciones> {
    const params = new URLSearchParams({ pagina: String(pagina), limite: String(limite) });
    if (leida !== undefined) params.set('leida', String(leida));
    const valor = await this.api<unknown>(`?${params}`);
    if (!esObjeto(valor) || !Array.isArray(valor['datos']) || !valor['datos'].every(esNotificacion) || !esObjeto(valor['paginacion']) ||
        !Number.isSafeInteger(valor['paginacion']['pagina']) || !Number.isSafeInteger(valor['paginacion']['limite']) ||
        !Number.isSafeInteger(valor['paginacion']['total']) || (valor['paginacion']['total'] as number) < 0 ||
        !Number.isSafeInteger(valor['no_leidas']) || (valor['no_leidas'] as number) < 0) {
      throw new ErrorNotificacionesApi(503, 'respuesta_invalida');
    }
    return { datos: valor['datos'], paginacion: valor['paginacion'] as PaginaNotificaciones['paginacion'], no_leidas: valor['no_leidas'] as number };
  }

  async marcarLeida(id: string): Promise<ResultadoLectura> {
    if (!esId(id)) throw new ErrorNotificacionesApi(400, 'entrada_invalida');
    const valor = await this.api<unknown>(`/${encodeURIComponent(id)}/lectura`, 'POST');
    if (!esObjeto(valor) || typeof valor['idempotente'] !== 'boolean' || !esNotificacion(valor['notificacion']) || valor['notificacion'].id_notificacion !== id) {
      throw new ErrorNotificacionesApi(503, 'respuesta_invalida');
    }
    return { notificacion: valor['notificacion'], idempotente: valor['idempotente'] };
  }

  async marcarTodas(): Promise<ResultadoLecturaTodas> {
    const valor = await this.api<unknown>('/lectura', 'POST');
    if (!esObjeto(valor) || !Number.isSafeInteger(valor['actualizadas']) || (valor['actualizadas'] as number) < 0) {
      throw new ErrorNotificacionesApi(503, 'respuesta_invalida');
    }
    return { actualizadas: valor['actualizadas'] as number };
  }
}
