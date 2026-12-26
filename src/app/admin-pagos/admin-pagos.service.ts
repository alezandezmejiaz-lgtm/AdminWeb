export interface PagoResumen {
  id_pago: string;
  id_pedido: string;
  codigo: string;
  fecha_pedido: string;
  referencia: string | null;
  monto: string;
  fecha_registro_pago: string;
  nombre_cliente?: string | null;
}
export interface PaginaPagos { datos: PagoResumen[]; paginacion: { pagina: number; limite: number; total: number } }

export interface CuentaReceptora { banco: string; titular: string; tipo_cuenta: string | null; numero_cuenta: string }
export interface PedidoMinimoPago { id_pedido: string; codigo: string; estado: string; modalidad_entrega: 'retiro' | 'domicilio'; total: string; fecha_pedido: string; nombre_cliente?: string | null }
export interface ComprobanteMeta { tipo_archivo: string; fecha_carga: string }
export interface PagoDetalle {
  id_pago: string;
  metodo: 'banca_movil';
  estado: string;
  monto: string;
  referencia: string | null;
  fecha_pago: string | null;
  fecha_registro_pago: string;
  posible_duplicado: boolean;
  pedido: PedidoMinimoPago;
  comprobante: ComprobanteMeta | null;
  cuenta_receptora: CuentaReceptora | null;
}
export interface PagoDecidido { id_pago: string; metodo: string; estado: string; monto: string; pedido: { id_pedido: string; codigo: string; estado: string } }
export interface ResultadoDecisionPago { pago: PagoDecidido; idempotente: boolean }
export interface Verificaciones { ingreso_verificado: true; importe_verificado: true; cuenta_destino_verificada: true; sin_duplicidad_verificada: true }
export interface ComprobanteArchivo { url: string; tipo: string }

export class ErrorPagosApi extends Error {
  constructor(readonly estado: number, readonly codigo: string, readonly reintentarEn: number | null = null) {
    super(codigo);
  }
}

export function mensajePagos(error: unknown): string {
  if (!(error instanceof ErrorPagosApi)) return 'No se pudo conectar o verificar la respuesta. Actualice antes de volver a intentar.';
  const mensajes: Record<string, string> = {
    entrada_invalida: 'Solicitud inválida. Revise el motivo o la página y actualice la consulta.',
    sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
    sin_permiso: 'Su cuenta no tiene permiso para esta operación. No se muestran datos del pago.',
    no_encontrado: 'Pago no encontrado. Vuelva a la bandeja y actualícela.',
    transicion_no_permitida: 'El pago ya no está en verificación o la decisión no es válida en este estado. Actualice el detalle.',
    estado_cambiado: 'Otro administrador decidió este pago. Actualice el detalle antes de volver a intentar.',
    verificacion_incompleta: 'Marque las cuatro comprobaciones obligatorias antes de aprobar el pago.',
    conflicto_concurrencia: 'Hubo un conflicto entre operaciones. Actualice el pago antes de volver a intentar.',
    demasiadas_solicitudes: 'Demasiadas solicitudes. Espere y vuelva a intentar.',
    no_disponible: 'Servicio no disponible. Actualice cuando se restablezca antes de volver a intentar.',
    respuesta_invalida: 'La respuesta del servicio no se pudo verificar. Actualice; no se confirma ningún resultado.',
  };
  const texto = mensajes[error.codigo] ?? 'No se pudo completar la operación. Actualice antes de volver a intentar.';
  return error.reintentarEn ? `${texto} Espere al menos ${error.reintentarEn} segundos.` : texto;
}

const esObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const esId = (v: unknown): v is string => typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v);
const esTextoONulo = (v: unknown): v is string | null => v === null || typeof v === 'string';

function esResumen(v: unknown): v is PagoResumen {
  return esObjeto(v) && esId(v['id_pago']) && esId(v['id_pedido']) && typeof v['codigo'] === 'string' && typeof v['fecha_pedido'] === 'string' &&
    esTextoONulo(v['referencia']) && typeof v['monto'] === 'string' && typeof v['fecha_registro_pago'] === 'string' &&
    (v['nombre_cliente'] === undefined || esTextoONulo(v['nombre_cliente']));
}

function esCuenta(v: unknown): v is CuentaReceptora {
  return esObjeto(v) && typeof v['banco'] === 'string' && typeof v['titular'] === 'string' && esTextoONulo(v['tipo_cuenta']) && typeof v['numero_cuenta'] === 'string';
}

function esPedidoMinimo(v: unknown): v is PedidoMinimoPago {
  return esObjeto(v) && esId(v['id_pedido']) && typeof v['codigo'] === 'string' && typeof v['estado'] === 'string' &&
    (v['modalidad_entrega'] === 'retiro' || v['modalidad_entrega'] === 'domicilio') && typeof v['total'] === 'string' && typeof v['fecha_pedido'] === 'string' &&
    (v['nombre_cliente'] === undefined || esTextoONulo(v['nombre_cliente']));
}

function esComprobanteMeta(v: unknown): v is ComprobanteMeta | null {
  return v === null || (esObjeto(v) && typeof v['tipo_archivo'] === 'string' && typeof v['fecha_carga'] === 'string');
}

function esDecidido(v: unknown): v is PagoDecidido {
  return esObjeto(v) && esId(v['id_pago']) && typeof v['metodo'] === 'string' && typeof v['estado'] === 'string' && typeof v['monto'] === 'string' &&
    esObjeto(v['pedido']) && esId(v['pedido']['id_pedido']) && typeof v['pedido']['codigo'] === 'string' && typeof v['pedido']['estado'] === 'string';
}

/** Solo transporte: el Backend verifica rol, permisos pagos.consultar/verificar y las cuatro comprobaciones. */
export class AdminPagosService {
  constructor(
    private readonly token: () => string,
    private readonly solicitar: typeof fetch = fetch.bind(globalThis),
  ) {}

  private async api<T>(ruta: string, metodo: 'GET' | 'POST' = 'GET', cuerpo?: object): Promise<T> {
    const respuesta = await this.solicitar(`/api/admin/pagos${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo && { 'Content-Type': 'application/json' }) },
      cache: 'no-store',
      body: cuerpo && JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const error = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      const espera = Number(respuesta.headers.get('Retry-After'));
      throw new ErrorPagosApi(respuesta.status, error, Number.isSafeInteger(espera) && espera > 0 ? espera : null);
    }
    return contenido as T;
  }

  async listar(pagina: number, limite = 20): Promise<PaginaPagos> {
    const params = new URLSearchParams({ pagina: String(pagina), limite: String(limite) });
    const valor = await this.api<unknown>(`/verificacion?${params}`);
    if (!esObjeto(valor) || !Array.isArray(valor['datos']) || !valor['datos'].every(esResumen) || !esObjeto(valor['paginacion']) ||
        !Number.isSafeInteger(valor['paginacion']['pagina']) || !Number.isSafeInteger(valor['paginacion']['limite']) ||
        !Number.isSafeInteger(valor['paginacion']['total']) || (valor['paginacion']['total'] as number) < 0) {
      throw new ErrorPagosApi(503, 'respuesta_invalida');
    }
    return { datos: valor['datos'], paginacion: valor['paginacion'] as PaginaPagos['paginacion'] };
  }

  async detalle(id: string): Promise<PagoDetalle> {
    if (!esId(id)) throw new ErrorPagosApi(400, 'entrada_invalida');
    const valor = await this.api<unknown>(`/${encodeURIComponent(id)}`);
    if (!esObjeto(valor) || valor['id_pago'] !== id || valor['metodo'] !== 'banca_movil' || typeof valor['estado'] !== 'string' ||
        typeof valor['monto'] !== 'string' || !esTextoONulo(valor['referencia']) || !esTextoONulo(valor['fecha_pago']) ||
        typeof valor['fecha_registro_pago'] !== 'string' || typeof valor['posible_duplicado'] !== 'boolean' ||
        !esPedidoMinimo(valor['pedido']) || !esComprobanteMeta(valor['comprobante']) ||
        (valor['cuenta_receptora'] !== null && !esCuenta(valor['cuenta_receptora']))) {
      throw new ErrorPagosApi(503, 'respuesta_invalida');
    }
    return valor as unknown as PagoDetalle;
  }

  async comprobante(id: string): Promise<ComprobanteArchivo> {
    if (!esId(id)) throw new ErrorPagosApi(400, 'entrada_invalida');
    const respuesta = await this.solicitar(`/api/admin/pagos/${encodeURIComponent(id)}/comprobante`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store' },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!respuesta.ok) {
      const contenido: unknown = await respuesta.json().catch(() => ({}));
      const error = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      throw new ErrorPagosApi(respuesta.status, error);
    }
    const tipo = respuesta.headers.get('Content-Type') ?? '';
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(tipo)) throw new ErrorPagosApi(503, 'respuesta_invalida');
    const blob = await respuesta.blob();
    return { url: URL.createObjectURL(blob), tipo };
  }

  async aprobar(id: string, verificaciones: Verificaciones): Promise<ResultadoDecisionPago> {
    if (!esId(id)) throw new ErrorPagosApi(400, 'entrada_invalida');
    const valor = await this.api<unknown>(`/${encodeURIComponent(id)}/aprobacion`, 'POST', verificaciones);
    if (!esObjeto(valor) || typeof valor['idempotente'] !== 'boolean' || !esDecidido(valor['pago']) || valor['pago'].id_pago !== id || valor['pago'].estado !== 'confirmado') {
      throw new ErrorPagosApi(503, 'respuesta_invalida');
    }
    return { pago: valor['pago'], idempotente: valor['idempotente'] };
  }

  async rechazar(id: string, motivo: string): Promise<ResultadoDecisionPago> {
    if (!esId(id)) throw new ErrorPagosApi(400, 'entrada_invalida');
    const valor = await this.api<unknown>(`/${encodeURIComponent(id)}/rechazo`, 'POST', { motivo });
    if (!esObjeto(valor) || typeof valor['idempotente'] !== 'boolean' || !esDecidido(valor['pago']) || valor['pago'].id_pago !== id || valor['pago'].estado !== 'rechazado') {
      throw new ErrorPagosApi(503, 'respuesta_invalida');
    }
    return { pago: valor['pago'], idempotente: valor['idempotente'] };
  }
}
