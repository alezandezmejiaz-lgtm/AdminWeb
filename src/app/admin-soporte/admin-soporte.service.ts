export type EstadoSoporte = 'pendiente' | 'en_atencion' | 'resuelta';
export type DestinoEstado = 'en_atencion' | 'resuelta';

export interface Asignado { id_usuario: string; nombre_completo: string | null }
export interface ResumenSolicitud { id_solicitud: string; asunto: string; estado: EstadoSoporte; fecha: string; id_pedido: string | null; asignado: Asignado | null; cliente?: string | null }
export interface PaginaSolicitudes { datos: ResumenSolicitud[]; paginacion: { pagina: number; limite: number; total: number } }
export interface RespuestaSolicitud { autor: 'Cliente' | 'Atención'; mensaje: string; fecha: string }
export interface DetalleSolicitud {
  id_solicitud: string; asunto: string; descripcion: string; estado: EstadoSoporte; id_pedido: string | null;
  fecha: string; actualizada_en: string; asignada_a_mi: boolean; asignado: Asignado | null; cliente?: string | null; respuestas: RespuestaSolicitud[];
}
export interface ResultadoAsignacion { id_solicitud: string; id_asignado: string; idempotente: boolean }
export interface ResultadoRespuesta { id_respuesta: string; estado: EstadoSoporte; fecha: string }
export interface ResultadoEstado { id_solicitud: string; estado: DestinoEstado; idempotente: boolean }
export interface FiltrosSoporte { estado?: EstadoSoporte; asignadaAMi?: boolean; mes?: string; pagina: number; limite: number }

export class ErrorSoporteApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para esta operación de soporte. El Backend denegó el acceso.',
  no_encontrado: 'La solicitud no existe o ya no está disponible. Actualice la bandeja.',
  entrada_invalida: 'El servidor rechazó los datos. Revise los filtros o el mensaje e intente nuevamente.',
  solicitud_resuelta: 'La solicitud ya está resuelta y no admite más respuestas.',
  transicion_no_permitida: 'Ese cambio de estado no está permitido: el flujo es pendiente, en atención y resuelta.',
  estado_cambiado: 'La solicitud cambió mientras se atendía. Se actualizó el detalle; revíselo y vuelva a intentar.',
  conflicto_concurrencia: 'El servidor no pudo completar la operación por concurrencia. Consulte la solicitud antes de repetirla.',
  no_disponible: 'Servicio no disponible. Consulte la solicitud antes de repetir la operación: no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. Consulte la solicitud antes de repetir la operación.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere y vuelva a intentar.',
  asignado_no_autorizado: 'La persona elegida no puede atender solicitudes.',
};

const MENSAJES_ASIGNACION: Record<string, string> = {
  sin_permiso: 'No tiene permiso para asignar solicitudes. El Backend denegó el acceso.',
  solicitud_resuelta: 'La solicitud ya está resuelta y no se puede asignar.',
  estado_cambiado: 'La solicitud cambió mientras se asignaba. Se actualizó el detalle; revíselo y vuelva a intentar.',
  asignado_no_autorizado: 'La persona elegida no puede atender solicitudes.',
};

export function mensajeSoporte(error: unknown): string {
  return error instanceof ErrorSoporteApi
    ? MENSAJES[error.codigo] ?? 'No se pudo completar la operación. Consulte la solicitud antes de repetirla.'
    : 'No se pudo conectar con el servicio. Consulte la solicitud antes de repetir la operación.';
}

export function mensajeAsignacion(error: unknown): string {
  return error instanceof ErrorSoporteApi && MENSAJES_ASIGNACION[error.codigo] ? MENSAJES_ASIGNACION[error.codigo] : mensajeSoporte(error);
}

export const ESTADOS_SOPORTE: readonly EstadoSoporte[] = ['pendiente', 'en_atencion', 'resuelta'];

const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esId = (valor: unknown): valor is string => typeof valor === 'string' && /^[1-9]\d{0,18}$/.test(valor);
const esEstado = (valor: unknown): valor is EstadoSoporte => ESTADOS_SOPORTE.includes(valor as EstadoSoporte);
const esFecha = (valor: unknown): valor is string => typeof valor === 'string' && valor.length >= 10;
const esIdONulo = (valor: unknown): boolean => valor === null || valor === undefined || esId(valor);
const esTextoONulo = (valor: unknown): boolean => valor === null || typeof valor === 'string';
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

export const MAXIMO_MENSAJE = 2000;

export function esMesValido(valor: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(valor);
}

export function esMensajeValido(valor: string): boolean {
  const limpio = valor.trim();
  return limpio !== '' && Array.from(limpio).length <= MAXIMO_MENSAJE && !CONTROL.test(limpio);
}

const esAsignado = (valor: unknown): valor is Asignado => esObjeto(valor) && esId(valor['id_usuario']) && (valor['nombre_completo'] === undefined || esTextoONulo(valor['nombre_completo']));
const esAsignadoONulo = (valor: unknown): boolean => valor === null || valor === undefined || esAsignado(valor);
const proyectarAsignado = (valor: unknown): Asignado | null => esAsignado(valor) ? { id_usuario: valor.id_usuario, nombre_completo: valor.nombre_completo ?? null } : null;

function esResumen(valor: unknown): valor is ResumenSolicitud {
  return esObjeto(valor) && esId(valor['id_solicitud']) && typeof valor['asunto'] === 'string' && esEstado(valor['estado']) && esFecha(valor['fecha']) && esIdONulo(valor['id_pedido']) && esAsignadoONulo(valor['asignado']) && (valor['cliente'] === undefined || esTextoONulo(valor['cliente']));
}

function esRespuesta(valor: unknown): valor is RespuestaSolicitud {
  return esObjeto(valor) && (valor['autor'] === 'Cliente' || valor['autor'] === 'Atención') && typeof valor['mensaje'] === 'string' && esFecha(valor['fecha']);
}

export class AdminSoporteService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async api(ruta: string, metodo: 'GET' | 'POST', cuerpo?: object): Promise<unknown> {
    const respuesta = await this.solicitar(ruta, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      cache: 'no-store',
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      throw new ErrorSoporteApi(respuesta.status, codigo);
    }
    return contenido;
  }

  async listar(filtros: FiltrosSoporte): Promise<PaginaSolicitudes> {
    if ((filtros.estado !== undefined && !esEstado(filtros.estado)) || (filtros.mes !== undefined && !esMesValido(filtros.mes)) || !Number.isSafeInteger(filtros.pagina) || filtros.pagina < 1 || !Number.isSafeInteger(filtros.limite) || filtros.limite < 1 || filtros.limite > 50) throw new ErrorSoporteApi(400, 'entrada_invalida');
    const params = new URLSearchParams({ pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.estado) params.set('estado', filtros.estado);
    if (filtros.asignadaAMi) params.set('asignada', 'mi');
    if (filtros.mes) params.set('mes', filtros.mes);
    const valor = await this.api(`/api/admin/soporte/solicitudes?${params}`, 'GET');
    const p = esObjeto(valor) ? valor['paginacion'] : undefined;
    if (!esObjeto(valor) || !Array.isArray(valor['datos']) || !valor['datos'].every(esResumen) || !esObjeto(p) || !Number.isSafeInteger(p['pagina']) || (p['pagina'] as number) < 1 || !Number.isSafeInteger(p['limite']) || (p['limite'] as number) < 1 || (p['limite'] as number) > 50 || !Number.isSafeInteger(p['total']) || (p['total'] as number) < 0) throw new ErrorSoporteApi(503, 'respuesta_invalida');
    return {
      datos: valor['datos'].map(f => ({ id_solicitud: f.id_solicitud, asunto: f.asunto, estado: f.estado, fecha: f.fecha, id_pedido: f.id_pedido ?? null, asignado: proyectarAsignado(f.asignado), ...(f.cliente !== undefined ? { cliente: f.cliente } : {}) })),
      paginacion: { pagina: p['pagina'] as number, limite: p['limite'] as number, total: p['total'] as number },
    };
  }

  async detalle(idSolicitud: string): Promise<DetalleSolicitud> {
    if (!esId(idSolicitud)) throw new ErrorSoporteApi(400, 'entrada_invalida');
    const valor = await this.api(`/api/admin/soporte/solicitudes/${encodeURIComponent(idSolicitud)}`, 'GET');
    const s = esObjeto(valor) ? valor['solicitud'] : undefined;
    if (!esObjeto(s) || s['id_solicitud'] !== idSolicitud || typeof s['asunto'] !== 'string' || typeof s['descripcion'] !== 'string' || !esEstado(s['estado']) || !esIdONulo(s['id_pedido']) || !esFecha(s['fecha']) || !esFecha(s['actualizada_en']) || typeof s['asignada_a_mi'] !== 'boolean' || !esAsignadoONulo(s['asignado']) || (s['cliente'] !== undefined && !esTextoONulo(s['cliente'])) || !Array.isArray(s['respuestas']) || !s['respuestas'].every(esRespuesta)) throw new ErrorSoporteApi(503, 'respuesta_invalida');
    return {
      id_solicitud: idSolicitud, asunto: s['asunto'], descripcion: s['descripcion'], estado: s['estado'], id_pedido: (s['id_pedido'] as string | null | undefined) ?? null,
      fecha: s['fecha'], actualizada_en: s['actualizada_en'], asignada_a_mi: s['asignada_a_mi'], asignado: proyectarAsignado(s['asignado']),
      ...(s['cliente'] !== undefined ? { cliente: s['cliente'] as string | null } : {}),
      respuestas: s['respuestas'].map(r => ({ autor: r.autor, mensaje: r.mensaje, fecha: r.fecha })),
    };
  }

  async responder(idSolicitud: string, mensaje: string): Promise<ResultadoRespuesta> {
    if (!esId(idSolicitud) || !esMensajeValido(mensaje)) throw new ErrorSoporteApi(400, 'entrada_invalida');
    const valor = await this.api(`/api/admin/soporte/solicitudes/${encodeURIComponent(idSolicitud)}/respuestas`, 'POST', { mensaje: mensaje.trim() });
    if (!esObjeto(valor) || !esId(valor['id_respuesta']) || !esEstado(valor['estado']) || !esFecha(valor['fecha'])) throw new ErrorSoporteApi(503, 'respuesta_invalida');
    return { id_respuesta: valor['id_respuesta'], estado: valor['estado'], fecha: valor['fecha'] };
  }

  async listarAsignables(): Promise<Asignado[]> {
    const valor = await this.api('/api/admin/soporte/asignables', 'GET');
    if (!esObjeto(valor) || !Array.isArray(valor['datos']) || !valor['datos'].every(d => esAsignado(d))) throw new ErrorSoporteApi(503, 'respuesta_invalida');
    return valor['datos'].map(d => ({ id_usuario: d.id_usuario, nombre_completo: d.nombre_completo ?? null }));
  }

  async asignar(idSolicitud: string, idAsignado: string): Promise<ResultadoAsignacion> {
    if (!esId(idSolicitud) || !esId(idAsignado)) throw new ErrorSoporteApi(400, 'entrada_invalida');
    const valor = await this.api(`/api/admin/soporte/solicitudes/${encodeURIComponent(idSolicitud)}/asignacion`, 'POST', { id_asignado: idAsignado });
    const s = esObjeto(valor) ? valor['solicitud'] : undefined;
    if (!esObjeto(valor) || !esObjeto(s) || s['id_solicitud'] !== idSolicitud || s['id_asignado'] !== idAsignado || typeof valor['idempotente'] !== 'boolean') throw new ErrorSoporteApi(503, 'respuesta_invalida');
    return { id_solicitud: idSolicitud, id_asignado: idAsignado, idempotente: valor['idempotente'] };
  }

  async cambiarEstado(idSolicitud: string, destino: DestinoEstado): Promise<ResultadoEstado> {
    if (!esId(idSolicitud) || (destino !== 'en_atencion' && destino !== 'resuelta')) throw new ErrorSoporteApi(400, 'entrada_invalida');
    const valor = await this.api(`/api/admin/soporte/solicitudes/${encodeURIComponent(idSolicitud)}/estado`, 'POST', { estado: destino });
    const s = esObjeto(valor) ? valor['solicitud'] : undefined;
    if (!esObjeto(valor) || !esObjeto(s) || s['id_solicitud'] !== idSolicitud || s['estado'] !== destino || typeof valor['idempotente'] !== 'boolean') throw new ErrorSoporteApi(503, 'respuesta_invalida');
    return { id_solicitud: idSolicitud, estado: destino, idempotente: valor['idempotente'] };
  }
}
