export class ErrorAdminApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para esta operación. El Backend denegó el acceso.',
  no_encontrado: 'El registro no existe. Actualice los datos antes de volver a intentar.',
  entrada_invalida: 'El servidor rechazó los datos. Revise los valores e intente nuevamente.',
  stock_insuficiente: 'No hay existencias suficientes para completar la operación.',
  producto_no_disponible: 'Un producto no está disponible. Actualice el catálogo antes de volver a intentar.',
  fuera_de_horario: 'El negocio está fuera de horario.',
  total_no_valido: 'El total de la venta no es válido. Revise las cantidades.',
  clave_idempotencia_reutilizada: 'Esta operación ya se envió con otros datos. Revise y vuelva a confirmar.',
  estado_cambiado: 'La venta cambió mientras se procesaba la anulación. Se actualizó el detalle; revíselo y vuelva a intentar.',
  venta_no_anulable: 'Esta venta no se puede anular en su estado actual.',
  stock_maximo_excedido: 'No se puede devolver el stock porque superaría el máximo permitido. La venta no se anuló.',
  edad_no_verificada: 'Debe confirmar que comprobó personalmente la mayoría de edad del comprador.',
  valor_perdida_excedido: 'El valor de la pérdida excede el máximo permitido.',
  conflicto_concurrencia: 'El servidor no pudo completar la operación por concurrencia. Consulte los datos antes de repetirla.',
  no_disponible: 'Servicio no disponible. Consulte los datos antes de repetir la operación: no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. Consulte los datos antes de repetir la operación.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere y consulte los datos antes de volver a intentar.',
};

export function mensajeApi(error: unknown): string {
  return error instanceof ErrorAdminApi
    ? MENSAJES[error.codigo] ?? 'No se pudo completar la operación. Consulte los datos antes de repetirla.'
    : 'No se pudo conectar con el servicio. Consulte los datos antes de repetir la operación.';
}

export const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
export const esId = (valor: unknown): valor is string => typeof valor === 'string' && /^[1-9]\d{0,18}$/.test(valor);
export const esEntero = (valor: unknown): valor is number => typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0;
export const esTextoOpcional = (valor: unknown): boolean => valor === null || valor === undefined || typeof valor === 'string';
export const esMes = (valor: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(valor);
export const esImporte = (valor: unknown): valor is string => typeof valor === 'string' && /^\d{1,10}(\.\d{1,2})?$/.test(valor);
export const esImporteONulo = (valor: unknown): boolean => valor === null || esImporte(valor);
export const esFechaHora = (valor: unknown): valor is string => typeof valor === 'string' && valor.length >= 10;

export function textoACentimos(texto: string): bigint | null {
  const partes = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(texto);
  if (!partes) return null;
  return BigInt(partes[1]) * 100n + BigInt((partes[2] ?? '').padEnd(2, '0') || '0');
}

export function centimosATexto(centimos: bigint): string {
  const entero = centimos / 100n;
  const resto = centimos % 100n;
  return `${entero}.${resto.toString().padStart(2, '0')}`;
}

export function mesActualEcuador(): string {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 7);
}

export function generarClave(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function esTextoLibre(valor: string, maximo: number): boolean {
  return valor.trim() !== '' && Array.from(valor.trim()).length <= maximo && !/[\u0000-\u001f\u007f]/u.test(valor);
}

export interface Paginacion { pagina: number; limite: number; total: number }

export function esPaginacion(valor: unknown): valor is Paginacion {
  return esObjeto(valor) && esEntero(valor['pagina']) && valor['pagina'] >= 1 && esEntero(valor['limite']) && valor['limite'] >= 1 && valor['limite'] <= 50 && esEntero(valor['total']);
}

export async function solicitarApi(solicitar: typeof fetch, token: string, ruta: string, metodo: 'GET' | 'POST', cuerpo?: object, claveIdempotencia?: string): Promise<unknown> {
  const respuesta = await solicitar(ruta, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${token}`,
      'Cache-Control': 'no-store',
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
      ...(claveIdempotencia ? { 'Idempotency-Key': claveIdempotencia } : {}),
    },
    cache: 'no-store',
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const contenido: unknown = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    const codigo = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
    throw new ErrorAdminApi(respuesta.status, codigo);
  }
  return contenido;
}
