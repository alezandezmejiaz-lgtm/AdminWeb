export type EstadoCliente = 'activo' | 'inactivo' | 'bloqueado';
export type EstadoPedidoCliente = 'pendiente' | 'confirmado' | 'en_preparacion' | 'preparado' | 'entregado' | 'cancelado';

export interface ClienteResumen {
  id_usuario: string;
  nombre_completo: string;
  estado: EstadoCliente;
  fecha_registro: string | null;
  numero_pedidos: number;
  correo?: string;
  telefono?: string | null;
}
export interface PaginaClientes { clientes: ClienteResumen[]; pagina: number; limite: number; total: number }
export interface DireccionCliente { id_direccion: string; direccion: string; referencia: string | null; principal: boolean; tiene_ubicacion?: boolean; latitud?: string | null; longitud?: string | null }
export interface PedidoCliente { id_pedido: string; codigo: string; estado: EstadoPedidoCliente; modalidad_entrega: 'retiro' | 'domicilio'; fecha_pedido: string | null; total: string }
export interface ClienteDetalle extends ClienteResumen { actualizado_en: string | null; monto_total_pedidos: string; direcciones: DireccionCliente[]; pedidos_recientes: PedidoCliente[]; nota_administrativa?: string | null; nota_administrativa_disponible?: false }
export interface ResultadoNota { id_usuario: string; cambio: boolean; longitud: number }
export interface ResultadoVerificacionEdad { verificada: true; nueva: boolean }

const MENSAJES_VERIFICACION: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para registrar la verificación de mayoría de edad (permiso edad.verificar). El Backend denegó el acceso.',
  entrada_invalida: 'El identificador de la cuenta no es válido. No se registró ninguna verificación.',
  cuenta_no_encontrada: 'La cuenta no existe o no es una cuenta de cliente (rol Usuario). Un Administrador no puede verificar su propia cuenta ni la de otro Administrador.',
  cuenta_no_activa: 'Solo se puede verificar una cuenta activa. No se registró ninguna verificación.',
  edad_no_permitida: 'La fecha de nacimiento declarada en la cuenta no corresponde a una persona mayor de 18 años. No se registró ninguna verificación.',
  no_disponible: 'Servicio no disponible. No se confirma ninguna verificación: consulte el cliente antes de repetir la operación.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. No se confirma ninguna verificación.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere antes de volver a intentar.',
};

export function mensajeVerificacionEdad(error: unknown): string {
  return error instanceof ErrorClientesApi
    ? MENSAJES_VERIFICACION[error.codigo] ?? 'No se pudo registrar la verificación. Consulte el cliente antes de repetir la operación.'
    : 'No se pudo conectar con el servicio. No se confirma ninguna verificación.';
}
export const MAXIMO_NOTA = 1000;

export function esNotaValida(nota: string): boolean {
  const limpia = nota.trim();
  return Array.from(limpia).length <= MAXIMO_NOTA && nota.length <= MAXIMO_NOTA * 2 && !/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/u.test(limpia);
}
export interface PaginaPedidosCliente { id_usuario: string; pedidos: PedidoCliente[]; pagina: number; limite: number; total: number }
export interface CambioCliente { nombre_completo?: string; telefono?: string }
export interface ResultadoCliente { id_usuario: string; cambio: boolean; campos: ('nombre_completo' | 'telefono')[] }

export class ErrorClientesApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para consultar o modificar clientes. El Backend ha denegado el acceso.',
  no_encontrado: 'Cliente no encontrado. Puede haber sido retirado o no pertenece al rol Usuario. Actualice el listado.',
  entrada_invalida: 'Revise los filtros, nombre, teléfono o nota (hasta 1000 caracteres). No se aplicaron cambios.',
  conflicto: 'El cliente cambió durante la operación. Consulte el detalle antes de volver a intentar.',
  conflicto_concurrencia: 'Hubo un conflicto de concurrencia. Consulte el detalle antes de volver a intentar.',
  no_disponible: 'Servicio no disponible. Consulte el detalle antes de repetir una modificación; no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta. Consulte el detalle antes de repetir una modificación.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere antes de volver a consultar.',
};

export function mensajeClientes(error: unknown): string {
  return error instanceof ErrorClientesApi ? MENSAJES[error.codigo] ?? 'No se pudo completar la operación. Consulte el detalle antes de repetirla.' : 'No se pudo conectar con el servicio. Consulte el detalle antes de repetir una modificación.';
}

const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esId = (valor: unknown): valor is string => typeof valor === 'string' && /^[1-9]\d{0,18}$/.test(valor);
const esFecha = (valor: unknown): valor is string | null => valor === null || typeof valor === 'string';
const esNatural = (valor: unknown): valor is number => typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0;
const esEstado = (valor: unknown): valor is EstadoCliente => valor === 'activo' || valor === 'inactivo' || valor === 'bloqueado';
const esPedido = (valor: unknown): valor is PedidoCliente => esObjeto(valor) && esId(valor['id_pedido']) && typeof valor['codigo'] === 'string' && ['pendiente', 'confirmado', 'en_preparacion', 'preparado', 'entregado', 'cancelado'].includes(String(valor['estado'])) && (valor['modalidad_entrega'] === 'retiro' || valor['modalidad_entrega'] === 'domicilio') && esFecha(valor['fecha_pedido']) && typeof valor['total'] === 'string';
const esPagina = (valor: Record<string, unknown>): boolean => Number.isSafeInteger(valor['pagina']) && (valor['pagina'] as number) >= 1 && Number.isSafeInteger(valor['limite']) && (valor['limite'] as number) >= 1 && (valor['limite'] as number) <= 100 && esNatural(valor['total']);

function esCliente(valor: unknown): valor is ClienteResumen {
  return esObjeto(valor) && esId(valor['id_usuario']) && typeof valor['nombre_completo'] === 'string' && esEstado(valor['estado']) && esFecha(valor['fecha_registro']) && esNatural(valor['numero_pedidos']) && (valor['correo'] === undefined || typeof valor['correo'] === 'string') && (valor['telefono'] === undefined || valor['telefono'] === null || typeof valor['telefono'] === 'string');
}

function resumen(valor: ClienteResumen): ClienteResumen {
  return { id_usuario: valor.id_usuario, nombre_completo: valor.nombre_completo, estado: valor.estado, fecha_registro: valor.fecha_registro, numero_pedidos: valor.numero_pedidos, ...(valor.correo !== undefined ? { correo: valor.correo } : {}), ...(valor.telefono !== undefined ? { telefono: valor.telefono } : {}) };
}

function pedido(valor: PedidoCliente): PedidoCliente {
  return { id_pedido: valor.id_pedido, codigo: valor.codigo, estado: valor.estado, modalidad_entrega: valor.modalidad_entrega, fecha_pedido: valor.fecha_pedido, total: valor.total };
}

export class AdminClientesService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private api(ruta: string, metodo: 'GET' | 'PATCH' | 'PUT' = 'GET', cuerpo?: object): Promise<unknown> {
    return this.apiAbsoluta(`/api/admin/clientes${ruta}`, metodo, cuerpo);
  }

  private async apiAbsoluta(ruta: string, metodo: 'GET' | 'PATCH' | 'PUT' | 'POST', cuerpo?: object): Promise<unknown> {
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
      throw new ErrorClientesApi(respuesta.status, codigo);
    }
    return contenido;
  }

  async listar(filtros: { pagina: number; limite: number; estado?: EstadoCliente; q?: string }): Promise<PaginaClientes> {
    const params = new URLSearchParams({ pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.estado) params.set('estado', filtros.estado);
    if (filtros.q) params.set('q', filtros.q);
    const valor = await this.api(`?${params}`);
    if (!esObjeto(valor) || !esPagina(valor) || !Array.isArray(valor['clientes']) || !valor['clientes'].every(esCliente)) throw new ErrorClientesApi(503, 'respuesta_invalida');
    return { clientes: valor['clientes'].map(resumen), pagina: valor['pagina'] as number, limite: valor['limite'] as number, total: valor['total'] as number };
  }

  async detalle(id: string): Promise<ClienteDetalle> {
    if (!esId(id)) throw new ErrorClientesApi(400, 'entrada_invalida');
    const valor = await this.api(`/${encodeURIComponent(id)}`);
    if (!esCliente(valor) || valor.id_usuario !== id || !esObjeto(valor) || !esFecha(valor['actualizado_en']) || typeof valor['monto_total_pedidos'] !== 'string' || !Array.isArray(valor['direcciones']) || !valor['direcciones'].every((d: unknown) => esObjeto(d) && esId(d['id_direccion']) && typeof d['direccion'] === 'string' && (d['referencia'] === null || typeof d['referencia'] === 'string') && typeof d['principal'] === 'boolean' && (d['tiene_ubicacion'] === undefined || typeof d['tiene_ubicacion'] === 'boolean') && (d['latitud'] === undefined || d['latitud'] === null || typeof d['latitud'] === 'string') && (d['longitud'] === undefined || d['longitud'] === null || typeof d['longitud'] === 'string')) || !Array.isArray(valor['pedidos_recientes']) || !valor['pedidos_recientes'].every(esPedido) || (valor['nota_administrativa'] !== undefined && valor['nota_administrativa'] !== null && typeof valor['nota_administrativa'] !== 'string') || (valor['nota_administrativa_disponible'] !== undefined && valor['nota_administrativa_disponible'] !== false)) throw new ErrorClientesApi(503, 'respuesta_invalida');
    const detalle = valor as unknown as ClienteDetalle;
    return { ...resumen(detalle), actualizado_en: detalle.actualizado_en, monto_total_pedidos: detalle.monto_total_pedidos,
      ...(detalle.nota_administrativa !== undefined ? { nota_administrativa: detalle.nota_administrativa } : {}),
      ...(detalle.nota_administrativa_disponible === false ? { nota_administrativa_disponible: false as const } : {}),
      direcciones: detalle.direcciones.map(d => ({ id_direccion: d.id_direccion, direccion: d.direccion, referencia: d.referencia, principal: d.principal, ...(d.tiene_ubicacion !== undefined ? { tiene_ubicacion: d.tiene_ubicacion } : {}), ...(d.latitud !== undefined ? { latitud: d.latitud } : {}), ...(d.longitud !== undefined ? { longitud: d.longitud } : {}) })),
      pedidos_recientes: detalle.pedidos_recientes.map(pedido) };
  }

  async pedidos(id: string, pagina: number, limite = 20, estado?: EstadoPedidoCliente): Promise<PaginaPedidosCliente> {
    if (!esId(id) || (estado !== undefined && estado !== 'entregado')) throw new ErrorClientesApi(400, 'entrada_invalida');
    const params = new URLSearchParams({ pagina: String(pagina), limite: String(limite) });
    if (estado) params.set('estado', estado);
    const valor = await this.api(`/${encodeURIComponent(id)}/pedidos?${params}`);
    if (!esObjeto(valor) || valor['id_usuario'] !== id || !esPagina(valor) || !Array.isArray(valor['pedidos']) || !valor['pedidos'].every(esPedido)) throw new ErrorClientesApi(503, 'respuesta_invalida');
    return { id_usuario: id, pedidos: valor['pedidos'].map(pedido), pagina: valor['pagina'] as number, limite: valor['limite'] as number, total: valor['total'] as number };
  }

  async verificarEdad(id: string): Promise<ResultadoVerificacionEdad> {
    if (!esId(id)) throw new ErrorClientesApi(400, 'entrada_invalida');
    const valor = await this.apiAbsoluta(`/api/admin/cuentas/${encodeURIComponent(id)}/verificacion-edad`, 'POST');
    if (!esObjeto(valor) || valor['verificada'] !== true || typeof valor['nueva'] !== 'boolean') throw new ErrorClientesApi(503, 'respuesta_invalida');
    return { verificada: true, nueva: valor['nueva'] };
  }

  async guardarNota(id: string, nota: string): Promise<ResultadoNota> {
    if (!esId(id) || typeof nota !== 'string' || !esNotaValida(nota)) throw new ErrorClientesApi(400, 'entrada_invalida');
    const texto = nota.trim();
    const valor = await this.api(`/${encodeURIComponent(id)}/nota`, 'PUT', { nota: texto });
    if (!esObjeto(valor) || valor['id_usuario'] !== id || typeof valor['cambio'] !== 'boolean' || !esNatural(valor['longitud']) || valor['longitud'] !== Array.from(texto).length) throw new ErrorClientesApi(503, 'respuesta_invalida');
    return { id_usuario: id, cambio: valor['cambio'], longitud: valor['longitud'] };
  }

  async actualizar(id: string, cambios: CambioCliente): Promise<ResultadoCliente> {
    if (!esId(id) || !Object.keys(cambios).length || Object.keys(cambios).some(c => c !== 'nombre_completo' && c !== 'telefono')) throw new ErrorClientesApi(400, 'entrada_invalida');
    const valor = await this.api(`/${encodeURIComponent(id)}`, 'PATCH', cambios);
    if (!esObjeto(valor) || valor['id_usuario'] !== id || typeof valor['cambio'] !== 'boolean' || !Array.isArray(valor['campos']) || !valor['campos'].every((c: unknown) => c === 'nombre_completo' || c === 'telefono')) throw new ErrorClientesApi(503, 'respuesta_invalida');
    return { id_usuario: id, cambio: valor['cambio'], campos: valor['campos'] } as ResultadoCliente;
  }
}
