export interface CambiosProducto {
  nombre?: string;
  descripcion?: string | null;
  marca?: string | null;
  presentacion?: string;
  idCategoria?: string;
  precio?: string;
  imagenBase64?: string;
}
export interface ProductoEditado { id: string; idCategoria: string; nombre: string; precio: string; activo: boolean }
export interface ResultadoEdicion { id: string; cambio: boolean; campos: string[]; producto: ProductoEditado }
export interface CambioPrecio { fecha: string; precio_anterior: string | null; precio_nuevo: string | null; id_usuario: string | null }
export interface PaginaHistorialPrecios { datos: CambioPrecio[]; paginacion: { pagina: number; limite: number; total: number } }

export class ErrorProductosApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para esta operación del catálogo. El Backend denegó el acceso.',
  entrada_invalida: 'El servidor rechazó los datos. Revise los campos e intente nuevamente.',
  precio_invalido: 'El precio debe ser mayor que cero, con máximo dos decimales (use punto).',
  imagen_invalida: 'La fotografía debe ser un archivo WEBP de máximo 500 KB.',
  categoria_no_valida: 'Seleccione una categoría activa.',
  no_encontrado: 'El producto no existe o ya no está disponible. Actualice el catálogo.',
  ya_existe: 'Ya existe otro producto con ese nombre.',
  con_historial: 'El producto tiene historial (pedidos, ventas, pérdidas o movimientos de inventario) y no se puede eliminar. Puede desactivarlo.',
  conflicto: 'El producto cambió durante la operación. Actualice el catálogo y vuelva a intentar.',
  conflicto_concurrencia: 'El servidor no pudo completar la operación por concurrencia. Consulte el catálogo antes de repetirla.',
  no_disponible: 'Servicio no disponible. Consulte el catálogo antes de repetir la operación: no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. Consulte el catálogo antes de repetir la operación.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere y vuelva a intentar.',
};

export function mensajeProductos(error: unknown): string {
  if (error instanceof ErrorProductosApi) {
    if (error.estado === 413) return 'La fotografía supera el tamaño permitido. Use un archivo WEBP de máximo 500 KB.';
    return MENSAJES[error.codigo] ?? 'No se pudo completar la operación. Consulte el catálogo antes de repetirla.';
  }
  return 'No se pudo conectar con el servicio. Consulte el catálogo antes de repetir la operación.';
}

const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esId = (valor: unknown): valor is string => typeof valor === 'string' && /^[1-9]\d{0,17}$/.test(valor);
const esFecha = (valor: unknown): valor is string => typeof valor === 'string' && valor.length >= 10;
const esPrecioONulo = (valor: unknown): valor is string | null => valor === null || (typeof valor === 'string' && /^\d{1,12}(\.\d{1,2})?$/.test(valor));
const FORMATO_PRECIO = /^\d{1,7}(\.\d{1,2})?$/;
const CONTROL = /[\u0000-\u001f\u007f]/u;
const CONTROL_SIN_SALTOS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

export const MAXIMO_IMAGEN_BYTES = 500 * 1024;

export function precioACentimos(texto: string): bigint | null {
  const partes = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(texto);
  return partes ? BigInt(partes[1]) * 100n + BigInt((partes[2] ?? '').padEnd(2, '0') || '0') : null;
}

export function esPrecioValido(texto: string): boolean {
  const centimos = FORMATO_PRECIO.test(texto) ? precioACentimos(texto) : null;
  return centimos !== null && centimos > 0n;
}

export function precioDeNumero(valor: number): string {
  return Number.isFinite(valor) ? valor.toFixed(2) : '';
}

export function esNombreValido(texto: string, maximo: number): boolean {
  const limpio = texto.trim();
  return limpio !== '' && Array.from(limpio).length <= maximo && !CONTROL.test(limpio);
}

export function esDescripcionValida(texto: string): boolean {
  const limpio = texto.trim();
  return limpio !== '' && Array.from(limpio).length <= 1000 && !CONTROL_SIN_SALTOS.test(limpio);
}

export function leerImagenWebp(archivo: File): Promise<string> {
  if (!archivo || archivo.size <= 0 || archivo.size > MAXIMO_IMAGEN_BYTES || archivo.type !== 'image/webp') return Promise.reject(new ErrorProductosApi(400, 'imagen_invalida'));
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => {
      const base64 = String(lector.result).split(',')[1] ?? '';
      if (base64) resolver(base64);
      else rechazar(new ErrorProductosApi(400, 'imagen_invalida'));
    };
    lector.onerror = () => rechazar(new ErrorProductosApi(400, 'imagen_invalida'));
    lector.readAsDataURL(archivo);
  });
}

const CLAVES_EDICION: readonly string[] = ['nombre', 'descripcion', 'marca', 'presentacion', 'idCategoria', 'precio', 'imagenBase64'];

function edicionValida(cambios: CambiosProducto): boolean {
  const claves = Object.keys(cambios);
  if (!claves.length || !claves.every(c => CLAVES_EDICION.includes(c))) return false;
  if (cambios.nombre !== undefined && !esNombreValido(cambios.nombre, 150)) return false;
  if (cambios.presentacion !== undefined && !esNombreValido(cambios.presentacion, 100)) return false;
  if (cambios.marca !== undefined && cambios.marca !== null && !esNombreValido(cambios.marca, 100)) return false;
  if (cambios.descripcion !== undefined && cambios.descripcion !== null && !esDescripcionValida(cambios.descripcion)) return false;
  if (cambios.idCategoria !== undefined && !esId(cambios.idCategoria)) return false;
  if (cambios.precio !== undefined && !esPrecioValido(cambios.precio)) return false;
  if (cambios.imagenBase64 !== undefined && !/^[A-Za-z0-9+/]+={0,2}$/.test(cambios.imagenBase64)) return false;
  return true;
}

export class AdminProductosService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async api(ruta: string, metodo: 'GET' | 'PUT' | 'PATCH' | 'DELETE', cuerpo?: object): Promise<unknown> {
    const respuesta = await this.solicitar(ruta, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      cache: 'no-store',
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    if (respuesta.status === 204) return {};
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      throw new ErrorProductosApi(respuesta.status, codigo);
    }
    return contenido;
  }

  async editar(id: string, cambios: CambiosProducto): Promise<ResultadoEdicion> {
    if (!esId(id) || !edicionValida(cambios)) throw new ErrorProductosApi(400, 'entrada_invalida');
    const cuerpo: CambiosProducto = {
      ...(cambios.nombre !== undefined ? { nombre: cambios.nombre.trim() } : {}),
      ...(cambios.descripcion !== undefined ? { descripcion: cambios.descripcion === null ? null : cambios.descripcion.trim() } : {}),
      ...(cambios.marca !== undefined ? { marca: cambios.marca === null ? null : cambios.marca.trim() } : {}),
      ...(cambios.presentacion !== undefined ? { presentacion: cambios.presentacion.trim() } : {}),
      ...(cambios.idCategoria !== undefined ? { idCategoria: cambios.idCategoria } : {}),
      ...(cambios.precio !== undefined ? { precio: cambios.precio } : {}),
      ...(cambios.imagenBase64 !== undefined ? { imagenBase64: cambios.imagenBase64 } : {}),
    };
    const valor = await this.api(`/api/admin/productos/${encodeURIComponent(id)}`, 'PUT', cuerpo);
    const p = esObjeto(valor) ? valor['producto'] : undefined;
    if (!esObjeto(valor) || valor['id'] !== id || typeof valor['cambio'] !== 'boolean' || !Array.isArray(valor['campos']) || !valor['campos'].every(c => typeof c === 'string') || !esObjeto(p) || p['id'] !== id || typeof p['nombre'] !== 'string' || typeof p['precio'] !== 'string' || typeof p['activo'] !== 'boolean') throw new ErrorProductosApi(503, 'respuesta_invalida');
    return { id, cambio: valor['cambio'], campos: valor['campos'] as string[], producto: { id, idCategoria: String(p['idCategoria'] ?? ''), nombre: p['nombre'], precio: p['precio'], activo: p['activo'] } };
  }

  async eliminar(id: string): Promise<void> {
    if (!esId(id)) throw new ErrorProductosApi(400, 'entrada_invalida');
    const valor = await this.api(`/api/admin/productos/${encodeURIComponent(id)}`, 'DELETE');
    if (esObjeto(valor) && Object.keys(valor).length > 0 && (valor['id'] !== id || valor['eliminado'] !== true)) throw new ErrorProductosApi(503, 'respuesta_invalida');
  }

  async cambiarEstado(id: string, activo: boolean): Promise<boolean> {
    if (!esId(id) || typeof activo !== 'boolean') throw new ErrorProductosApi(400, 'entrada_invalida');
    const valor = await this.api(`/api/admin/productos/${encodeURIComponent(id)}`, 'PATCH', { activo });
    if (!esObjeto(valor) || valor['id'] !== id || valor['activo'] !== activo) throw new ErrorProductosApi(503, 'respuesta_invalida');
    return activo;
  }

  async obtenerDestacados(): Promise<string[]> {
    const valor = await this.api('/api/admin/productos-destacados', 'GET');
    if (!esObjeto(valor) || !idsDestacadosValidos(valor['ids'])) throw new ErrorProductosApi(503, 'respuesta_invalida');
    return [...valor['ids']];
  }

  async guardarDestacados(ids: readonly string[]): Promise<string[]> {
    if (!idsDestacadosValidos(ids)) throw new ErrorProductosApi(400, 'entrada_invalida');
    const valor = await this.api('/api/admin/productos-destacados', 'PUT', { ids });
    if (!esObjeto(valor) || !idsDestacadosValidos(valor['ids']) || valor['ids'].some((id, indice) => id !== ids[indice]) || valor['ids'].length !== ids.length) throw new ErrorProductosApi(503, 'respuesta_invalida');
    return [...valor['ids']];
  }

  async historialPrecios(id: string, pagina: number, limite = 20): Promise<PaginaHistorialPrecios> {
    if (!esId(id) || !Number.isSafeInteger(pagina) || pagina < 1 || !Number.isSafeInteger(limite) || limite < 1 || limite > 50) throw new ErrorProductosApi(400, 'entrada_invalida');
    const valor = await this.api(`/api/admin/productos/${encodeURIComponent(id)}/historial-precios?${new URLSearchParams({ pagina: String(pagina), limite: String(limite) })}`, 'GET');
    const p = esObjeto(valor) ? valor['paginacion'] : undefined;
    if (!esObjeto(valor) || !Array.isArray(valor['datos']) || !valor['datos'].every(d => esObjeto(d) && esFecha(d['fecha']) && esPrecioONulo(d['precio_anterior']) && esPrecioONulo(d['precio_nuevo']) && (d['id_usuario'] === null || esId(d['id_usuario']))) || !esObjeto(p) || !Number.isSafeInteger(p['pagina']) || (p['pagina'] as number) < 1 || !Number.isSafeInteger(p['limite']) || (p['limite'] as number) < 1 || (p['limite'] as number) > 50 || !Number.isSafeInteger(p['total']) || (p['total'] as number) < 0) throw new ErrorProductosApi(503, 'respuesta_invalida');
    return {
      datos: valor['datos'].map(d => ({ fecha: d.fecha as string, precio_anterior: d.precio_anterior as string | null, precio_nuevo: d.precio_nuevo as string | null, id_usuario: d.id_usuario as string | null })),
      paginacion: { pagina: p['pagina'] as number, limite: p['limite'] as number, total: p['total'] as number },
    };
  }
}

function idsDestacadosValidos(valor: unknown): valor is string[] {
  return Array.isArray(valor) && valor.length <= 8 && valor.every(esId) && new Set(valor).size === valor.length;
}
