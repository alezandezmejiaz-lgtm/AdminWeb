/** TSK-090: E6/E7 tienen código real TSK-091 en worktree Backend (aún sin commit); pruebas con dobles. E8 está publicado (04fc6b3). */
export type EstadoPedido = 'pendiente' | 'confirmado' | 'en_preparacion' | 'preparado' | 'entregado' | 'cancelado';

export interface PedidoResumen {
  id_pedido: string;
  codigo: string;
  estado: EstadoPedido;
  modalidad_entrega: 'retiro' | 'domicilio';
  fecha_pedido: string;
  total: string;
  // E6 devuelve nombre y estado de pago, pero NO teléfono: este solo llega por E7.
  usuario: { id_usuario: string; nombre_completo: string | null };
  pago: { metodo: 'efectivo' | 'banca_movil'; estado: string } | null;
}

export interface PedidoDetalle extends PedidoResumen {
  subtotal: string;
  costo_entrega: string;
  observaciones: string | null;
  usuario: { id_usuario: string; nombre_completo: string; telefono: string | null };
  detalles: { id_producto: string; nombre: string; cantidad: number; precio_unitario: string; subtotal: string }[];
  pago: { metodo: 'efectivo' | 'banca_movil'; estado: string; monto: string };
  historial: { estado_anterior: string | null; estado_nuevo: string; fecha_cambio: string; motivo: string | null; id_usuario: string | null }[];
  // E7 real NO incluye dirección: domicilio y mapa pertenecen a 4.2.3.
}

export interface PaginaPedidos {
  datos: PedidoResumen[];
  paginacion: { pagina: number; limite: number; total: number };
}

// E8 publicado NO devuelve usuario, nombres de producto ni historial (aRespuesta del servicio Backend).
export interface PedidoConfirmado {
  id_pedido: string;
  codigo: string;
  estado: 'confirmado';
  modalidad_entrega: 'retiro' | 'domicilio';
  subtotal: string;
  costo_entrega: string;
  total: string;
  observaciones: string | null;
  fecha_pedido: string;
  detalles: { id_producto: string; cantidad: number; precio_unitario: string; subtotal: string }[];
  pago: { metodo: 'efectivo' | 'banca_movil'; estado: string; monto: string };
}

export interface ResultadoConfirmacion { pedido: PedidoConfirmado; idempotente: boolean }

export interface PedidoCancelado {
  id_pedido: string;
  codigo: string;
  estado: 'cancelado';
  modalidad_entrega: 'retiro' | 'domicilio';
  subtotal: string;
  costo_entrega: string;
  total: string;
  observaciones: string | null;
  fecha_pedido: string;
  pago: { metodo: 'efectivo' | 'banca_movil'; estado: string; monto: string };
}

export interface ResultadoCancelacion { pedido: PedidoCancelado; idempotente: boolean; requiere_devolucion_manual: boolean }

export interface PedidoGestionado {
  id_pedido: string;
  codigo: string;
  estado: 'en_preparacion' | 'preparado' | 'entregado';
  modalidad_entrega: 'retiro' | 'domicilio';
  subtotal: string;
  costo_entrega: string;
  total: string;
  observaciones: string | null;
  fecha_pedido: string;
  pago: { metodo: 'efectivo' | 'banca_movil'; estado: string; monto: string };
}

export interface ResultadoGestion { pedido: PedidoGestionado; idempotente: boolean }
export interface DeclaracionEntrega { identidad_verificada: true; edad_verificada: true; receptor_coincide?: true; efectivo_recibido?: true }

export class ErrorPedidosApi extends Error {
  constructor(readonly estado: number, readonly codigo: string, readonly reintentarEn: number | null = null) {
    super(codigo);
  }
}

/** Solo transporte: el Backend verifica rol, permiso pedidos.consultar/confirmar, reglas y stock. */
export class AdminOrdersService {
  constructor(
    private readonly token: () => string,
    private readonly solicitar: typeof fetch = fetch.bind(globalThis),
  ) {}

  private async api<T>(ruta: string, metodo: 'GET' | 'POST' = 'GET', cuerpo?: object): Promise<T> {
    const respuesta = await this.solicitar(`/api/admin/pedidos${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo && { 'Content-Type': 'application/json' }) },
      cache: 'no-store',
      body: cuerpo && JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const error = contenido && typeof contenido === 'object' && 'error' in contenido ? contenido.error : null;
      const espera = Number(respuesta.headers.get('Retry-After'));
      throw new ErrorPedidosApi(respuesta.status, typeof error === 'string' ? error : 'no_disponible',
        Number.isSafeInteger(espera) && espera > 0 ? espera : null);
    }
    return contenido as T;
  }

  async listar(filtros: { estado?: EstadoPedido; busqueda?: string; pagina: number; limite: number }): Promise<PaginaPedidos> {
    const params = new URLSearchParams({ pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.estado) params.set('estado', filtros.estado);
    if (filtros.busqueda) params.set('busqueda', filtros.busqueda);
    const respuesta = await this.api<PaginaPedidos>(`?${params}`);
    if (!Array.isArray(respuesta?.datos) || !respuesta.paginacion ||
        !Number.isSafeInteger(respuesta.paginacion.total) || respuesta.paginacion.total < 0 ||
        !respuesta.datos.every(p => typeof p?.id_pedido === 'string' && typeof p.codigo === 'string' && typeof p.estado === 'string' &&
          typeof p.usuario?.id_usuario === 'string' && (p.usuario.nombre_completo === null || typeof p.usuario.nombre_completo === 'string') &&
          (p.pago === null || (typeof p.pago?.metodo === 'string' && typeof p.pago.estado === 'string')))) {
      throw new ErrorPedidosApi(503, 'respuesta_invalida');
    }
    return respuesta;
  }

  async detalle(id: string): Promise<PedidoDetalle> {
    const respuesta = await this.api<{ pedido: PedidoDetalle }>(`/${encodeURIComponent(id)}`);
    if (!respuesta?.pedido || respuesta.pedido.id_pedido !== id || !Array.isArray(respuesta.pedido.detalles) ||
        !respuesta.pedido.pago || !respuesta.pedido.usuario || !Array.isArray(respuesta.pedido.historial)) {
      throw new ErrorPedidosApi(503, 'respuesta_invalida');
    }
    return respuesta.pedido;
  }

  async confirmar(id: string): Promise<ResultadoConfirmacion> {
    // Sin body, ni precio ni stock desde la interfaz. E8 es la única autoridad para el resultado.
    const respuesta = await this.api<ResultadoConfirmacion>(`/${encodeURIComponent(id)}/confirmacion`, 'POST');
    if (respuesta?.pedido?.id_pedido !== id || respuesta.pedido.estado !== 'confirmado' ||
        !Array.isArray(respuesta.pedido.detalles) || !respuesta.pedido.pago || typeof respuesta.pedido.total !== 'string' ||
        typeof respuesta.idempotente !== 'boolean') {
      throw new ErrorPedidosApi(503, 'respuesta_invalida');
    }
    return respuesta;
  }

  async cancelar(id: string, motivo: string): Promise<ResultadoCancelacion> {
    const respuesta = await this.api<ResultadoCancelacion>(`/${encodeURIComponent(id)}/cancelacion`, 'POST', { motivo });
    if (respuesta?.pedido?.id_pedido !== id || respuesta.pedido.estado !== 'cancelado' ||
        typeof respuesta.pedido.codigo !== 'string' || typeof respuesta.pedido.total !== 'string' ||
        !respuesta.pedido.pago || typeof respuesta.pedido.pago.estado !== 'string' ||
        typeof respuesta.idempotente !== 'boolean' || typeof respuesta.requiere_devolucion_manual !== 'boolean') {
      throw new ErrorPedidosApi(503, 'respuesta_invalida');
    }
    return respuesta;
  }

  private async gestionar(id: string, ruta: 'preparacion' | 'listo' | 'entrega' | 'incidencia', estado: PedidoGestionado['estado'], cuerpo?: object): Promise<ResultadoGestion> {
    const respuesta = await this.api<ResultadoGestion>(`/${encodeURIComponent(id)}/${ruta}`, 'POST', cuerpo);
    if (respuesta?.pedido?.id_pedido !== id || respuesta.pedido.estado !== estado ||
        typeof respuesta.pedido.codigo !== 'string' || !['retiro', 'domicilio'].includes(respuesta.pedido.modalidad_entrega) ||
        typeof respuesta.pedido.subtotal !== 'string' || typeof respuesta.pedido.costo_entrega !== 'string' ||
        typeof respuesta.pedido.total !== 'string' || typeof respuesta.pedido.fecha_pedido !== 'string' ||
        !respuesta.pedido.pago || !['efectivo', 'banca_movil'].includes(respuesta.pedido.pago.metodo) ||
        typeof respuesta.pedido.pago.estado !== 'string' || typeof respuesta.pedido.pago.monto !== 'string' ||
        typeof respuesta.idempotente !== 'boolean' || (ruta === 'incidencia' && respuesta.idempotente)) {
      throw new ErrorPedidosApi(503, 'respuesta_invalida');
    }
    return respuesta;
  }

  iniciarPreparacion(id: string): Promise<ResultadoGestion> { return this.gestionar(id, 'preparacion', 'en_preparacion'); }
  marcarListo(id: string): Promise<ResultadoGestion> { return this.gestionar(id, 'listo', 'preparado'); }
  entregar(id: string, declaracion: DeclaracionEntrega): Promise<ResultadoGestion> {
    return this.gestionar(id, 'entrega', 'entregado', {
      identidad_verificada: declaracion.identidad_verificada,
      edad_verificada: declaracion.edad_verificada,
      ...(declaracion.receptor_coincide === true ? { receptor_coincide: true } : {}),
      ...(declaracion.efectivo_recibido === true ? { efectivo_recibido: true } : {}),
    });
  }
  registrarIncidencia(id: string, motivo: string): Promise<ResultadoGestion> { return this.gestionar(id, 'incidencia', 'preparado', { motivo }); }
}
