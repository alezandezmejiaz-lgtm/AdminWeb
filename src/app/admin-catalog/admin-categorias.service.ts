export interface CambiosCategoria {
  nombre?: string;
  descripcion?: string | null;
  activo?: boolean;
}

export interface CategoriaActualizada {
  id: string;
  nombre: string;
  descripcion: string | null;
  activo: boolean;
}

export class ErrorCategoriasApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const mensajes: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para esta operación del catálogo. El Backend denegó el acceso.',
  entrada_invalida: 'El servidor rechazó los datos. Revise los campos e intente nuevamente.',
  nombre_duplicado: 'Ya existe una categoría con ese nombre.',
  no_encontrado: 'La categoría no existe o ya no está disponible. Actualice el catálogo.',
  con_productos: 'La categoría tiene productos asociados y no se puede eliminar. Puede desactivarla en su lugar.',
  no_disponible: 'Servicio no disponible. Consulte el catálogo antes de repetir la operación: no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. Consulte el catálogo antes de repetir la operación.',
};

export function mensajeCategorias(error: unknown): string {
  if (error instanceof ErrorCategoriasApi) {
    if (error.estado === 401) return mensajes['sesion_no_valida'];
    if (error.estado === 403) return mensajes['sin_permiso'];
    if (error.estado === 404) return mensajes['no_encontrado'];
    if (error.estado === 503) return mensajes['no_disponible'];
    return mensajes[error.codigo] ?? 'No se pudo completar la operación. Consulte el catálogo antes de repetirla.';
  }
  return 'No se pudo conectar con el servicio. Consulte el catálogo antes de repetir la operación.';
}

const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esId = (valor: unknown): valor is string => typeof valor === 'string' && /^[1-9]\d{0,17}$/.test(valor);
const control = /[\u0000-\u001f\u007f]/u;
const controlDescripcion = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

export function nombreCategoriaValido(valor: string): boolean {
  const nombre = valor.trim();
  return nombre.length > 0 && Array.from(nombre).length <= 100 && !control.test(nombre);
}

export function descripcionCategoriaValida(valor: string): boolean {
  return !controlDescripcion.test(valor) && new TextEncoder().encode(valor).length <= 65535;
}

export class AdminCategoriasService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async api(id: string, metodo: 'PATCH' | 'DELETE', cuerpo?: CambiosCategoria): Promise<unknown> {
    const respuesta = await this.solicitar(`/api/admin/categorias/${encodeURIComponent(id)}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      cache: 'no-store',
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      throw new ErrorCategoriasApi(respuesta.status, codigo);
    }
    return contenido;
  }

  async editar(id: string, cambios: CambiosCategoria): Promise<{ cambio: boolean; categoria: CategoriaActualizada }> {
    if (!esId(id) || !cambios || typeof cambios !== 'object' || Array.isArray(cambios) || !Object.keys(cambios).length ||
      !Object.keys(cambios).every(c => ['nombre', 'descripcion', 'activo'].includes(c)) ||
      (cambios.nombre !== undefined && (typeof cambios.nombre !== 'string' || !nombreCategoriaValido(cambios.nombre))) ||
      (cambios.descripcion !== undefined && cambios.descripcion !== null && (typeof cambios.descripcion !== 'string' || !descripcionCategoriaValida(cambios.descripcion))) ||
      (Object.hasOwn(cambios, 'activo') && typeof cambios.activo !== 'boolean') ||
      (Object.hasOwn(cambios, 'nombre') && cambios.nombre === undefined) ||
      (Object.hasOwn(cambios, 'descripcion') && cambios.descripcion === undefined)) throw new ErrorCategoriasApi(400, 'entrada_invalida');
    const valor = await this.api(id, 'PATCH', {
      ...(cambios.nombre !== undefined ? { nombre: cambios.nombre.trim() } : {}),
      ...(cambios.descripcion !== undefined ? { descripcion: cambios.descripcion === null ? null : cambios.descripcion.trim() } : {}),
      ...(cambios.activo !== undefined ? { activo: cambios.activo } : {}),
    });
    const categoria = esObjeto(valor) ? valor['categoria'] : undefined;
    if (!esObjeto(valor) || typeof valor['cambio'] !== 'boolean' || !esObjeto(categoria) || categoria['id'] !== id ||
      typeof categoria['nombre'] !== 'string' || (categoria['descripcion'] !== null && typeof categoria['descripcion'] !== 'string') ||
      typeof categoria['activo'] !== 'boolean') throw new ErrorCategoriasApi(503, 'respuesta_invalida');
    return { cambio: valor['cambio'], categoria: { id, nombre: categoria['nombre'], descripcion: categoria['descripcion'], activo: categoria['activo'] } };
  }

  async eliminar(id: string): Promise<void> {
    if (!esId(id)) throw new ErrorCategoriasApi(400, 'entrada_invalida');
    const valor = await this.api(id, 'DELETE');
    if (!esObjeto(valor) || valor['eliminada'] !== true) throw new ErrorCategoriasApi(503, 'respuesta_invalida');
  }
}
