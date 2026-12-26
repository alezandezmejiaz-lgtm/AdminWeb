export interface TarifaIva { id_tarifa_iva: string; tarifa: string; vigente_desde: string; descripcion: string | null }
export interface NuevaTarifaIva { tarifa: string; vigente_desde: string; descripcion?: string }
export interface CambioCosto { costo_adquisicion: string; procedencia?: string | null }
export interface ProductoCosto { id_producto: string; costo_adquisicion: string; procedencia: string | null }
export interface ResultadoCosto { cambio: boolean; producto: ProductoCosto }

export class ErrorIvaApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para esta operación de IVA y costos. El Backend denegó el acceso.',
  no_encontrado: 'El producto no existe. Actualice el catálogo antes de volver a intentar.',
  entrada_invalida: 'El servidor rechazó los datos. Revise los valores e intente nuevamente.',
  tarifa_duplicada: 'Ya existe una tarifa con esa fecha de vigencia.',
  no_disponible: 'Servicio no disponible. Consulte los datos antes de repetir la operación: no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. Consulte los datos antes de repetir la operación.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere y consulte los datos antes de volver a intentar.',
};

export function mensajeIva(error: unknown): string {
  return error instanceof ErrorIvaApi
    ? MENSAJES[error.codigo] ?? 'No se pudo completar la operación. Consulte los datos antes de repetirla.'
    : 'No se pudo conectar con el servicio. Consulte los datos antes de repetir la operación.';
}

const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esId = (valor: unknown): valor is string => typeof valor === 'string' && /^[1-9]\d{0,18}$/.test(valor);
const FORMATO_TARIFA = /^(0|[1-9]\d{0,2})(\.\d{1,2})?$/;
const FORMATO_COSTO = /^\d{1,10}(\.\d{1,2})?$/;
const CONTROL = /[\u0000-\u001f\u007f]/u;

export function esTarifaValida(valor: string): boolean {
  return FORMATO_TARIFA.test(valor) && Number(valor) <= 100;
}

export function esCostoValido(valor: string): boolean {
  return FORMATO_COSTO.test(valor);
}

export function esFechaValida(valor: string): boolean {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!partes) return false;
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}

export function esTextoValido(valor: string, maximo: number): boolean {
  return valor.trim() !== '' && Array.from(valor.trim()).length <= maximo && !CONTROL.test(valor);
}

function esTarifa(valor: unknown): valor is TarifaIva {
  return esObjeto(valor) && (esId(valor['id_tarifa_iva']) || (Number.isSafeInteger(valor['id_tarifa_iva']) && (valor['id_tarifa_iva'] as number) > 0)) &&
    typeof valor['tarifa'] === 'string' && /^\d{1,3}(\.\d{1,2})?$/.test(valor['tarifa']) &&
    typeof valor['vigente_desde'] === 'string' && valor['vigente_desde'].length >= 10 &&
    (valor['descripcion'] === null || valor['descripcion'] === undefined || typeof valor['descripcion'] === 'string');
}

function proyeccionTarifa(valor: TarifaIva): TarifaIva {
  return { id_tarifa_iva: String(valor.id_tarifa_iva), tarifa: valor.tarifa, vigente_desde: valor.vigente_desde, descripcion: valor.descripcion ?? null };
}

export class AdminIvaService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async api(ruta: string, metodo: 'GET' | 'POST' | 'PATCH', cuerpo?: object): Promise<unknown> {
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
      throw new ErrorIvaApi(respuesta.status, codigo);
    }
    return contenido;
  }

  async listarTarifas(): Promise<TarifaIva[]> {
    const valor = await this.api('/api/admin/iva/tarifas', 'GET');
    if (!esObjeto(valor) || !Array.isArray(valor['datos']) || !valor['datos'].every(esTarifa)) throw new ErrorIvaApi(503, 'respuesta_invalida');
    return valor['datos'].map(proyeccionTarifa).sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
  }

  async crearTarifa(nueva: NuevaTarifaIva): Promise<TarifaIva> {
    if (!esTarifaValida(nueva.tarifa) || !esFechaValida(nueva.vigente_desde) || (nueva.descripcion !== undefined && !esTextoValido(nueva.descripcion, 150))) throw new ErrorIvaApi(400, 'entrada_invalida');
    const cuerpo: NuevaTarifaIva = { tarifa: nueva.tarifa, vigente_desde: nueva.vigente_desde, ...(nueva.descripcion !== undefined ? { descripcion: nueva.descripcion.trim() } : {}) };
    const valor = await this.api('/api/admin/iva/tarifas', 'POST', cuerpo);
    if (!esObjeto(valor) || !esTarifa(valor['tarifa'])) throw new ErrorIvaApi(503, 'respuesta_invalida');
    return proyeccionTarifa(valor['tarifa']);
  }

  async actualizarCosto(idProducto: string, cambio: CambioCosto): Promise<ResultadoCosto> {
    if (!esId(idProducto) || !esCostoValido(cambio.costo_adquisicion) || (cambio.procedencia !== undefined && cambio.procedencia !== null && !esTextoValido(cambio.procedencia, 100))) throw new ErrorIvaApi(400, 'entrada_invalida');
    const cuerpo: CambioCosto = { costo_adquisicion: cambio.costo_adquisicion, ...(cambio.procedencia !== undefined ? { procedencia: cambio.procedencia === null ? null : cambio.procedencia.trim() } : {}) };
    const valor = await this.api(`/api/admin/productos/${encodeURIComponent(idProducto)}/costo`, 'PATCH', cuerpo);
    const producto = esObjeto(valor) ? valor['producto'] : undefined;
    if (!esObjeto(valor) || typeof valor['cambio'] !== 'boolean' || !esObjeto(producto) || String(producto['id_producto']) !== idProducto ||
        typeof producto['costo_adquisicion'] !== 'string' || !esCostoValido(producto['costo_adquisicion']) ||
        (producto['procedencia'] !== null && typeof producto['procedencia'] !== 'string')) throw new ErrorIvaApi(503, 'respuesta_invalida');
    return { cambio: valor['cambio'], producto: { id_producto: idProducto, costo_adquisicion: producto['costo_adquisicion'], procedencia: producto['procedencia'] as string | null } };
  }
}
