import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminOrdersService, ErrorPedidosApi } from './admin-orders.service';

// Dobles declarados de transporte HTTP: NO constituyen integración con E6/E7 ni con la BD.
afterEach(() => vi.restoreAllMocks());

describe('AdminOrdersService (dobles HTTP declarados)', () => {
  it('construye la consulta E6 con filtros cerrados y JWT solo en cabecera; sin caché', async () => {
    const solicitar = vi.fn(async () => new Response(JSON.stringify({ datos: [], paginacion: { pagina: 2, limite: 20, total: 0 } }), { status: 200 }));
    const servicio = new AdminOrdersService(() => 'token-ficticio', solicitar as typeof fetch);
    await servicio.listar({ estado: 'pendiente', busqueda: 'PED-123', pagina: 2, limite: 20 });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/pedidos?pagina=2&limite=20&estado=pendiente&busqueda=PED-123');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' });
    expect(opciones.cache).toBe('no-store');
    expect(url).not.toContain('token-ficticio');
  });

  it('consulta E7 y envía E8 SIN cuerpo ni stock; acepta éxito solo con pedido confirmado', async () => {
    const pedir = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith('/confirmacion')
      ? { pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'confirmado', modalidad_entrega: 'retiro', subtotal: '10.00', costo_entrega: '0.00', total: '10.00', observaciones: null, fecha_pedido: '2026-12-17T15:00:00.000Z', detalles: [], pago: { metodo: 'efectivo', estado: 'pendiente', monto: '10.00' } }, idempotente: true }
      : { pedido: { id_pedido: '12', detalles: [], pago: { metodo: 'efectivo', estado: 'pendiente', monto: '10.00' }, usuario: { id_usuario: '7', nombre_completo: 'Prueba', telefono: null }, historial: [] } }), { status: 200 }));
    const servicio = new AdminOrdersService(() => 'ficticio', pedir as typeof fetch);
    await servicio.detalle('12');
    expect((await servicio.confirmar('12')).idempotente).toBe(true);
    const [url, opciones] = pedir.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/pedidos/12/confirmacion');
    expect(opciones.method).toBe('POST');
    expect(opciones.body).toBeUndefined();
  });

  it('rechaza un éxito malformado y propaga errores del contrato con Retry-After', async () => {
    const servicio = new AdminOrdersService(() => 'ficticio', vi.fn(async () => new Response(JSON.stringify({ pedido: { id_pedido: '12', estado: 'pendiente' }, idempotente: false }), { status: 200 })) as typeof fetch);
    await expect(servicio.confirmar('12')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    const conflicto = new AdminOrdersService(() => 'ficticio', vi.fn(async () => new Response(JSON.stringify({ error: 'conflicto_concurrencia' }), { status: 503, headers: { 'Retry-After': '4' } })) as typeof fetch);
    await expect(conflicto.confirmar('12')).rejects.toEqual(new ErrorPedidosApi(503, 'conflicto_concurrencia', 4));
  });

  it('envía cancelación con motivo cerrado y JWT solo en cabecera; conserva devolución manual e idempotencia', async () => {
    const pedir = vi.fn(async () => new Response(JSON.stringify({ pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'cancelado', modalidad_entrega: 'domicilio', subtotal: '10.00', costo_entrega: '0.00', total: '10.00', observaciones: null, fecha_pedido: '2026-12-17T15:00:00.000Z', pago: { metodo: 'banca_movil', estado: 'confirmado', monto: '10.00' } }, idempotente: true, requiere_devolucion_manual: true }), { status: 200 }));
    const servicio = new AdminOrdersService(() => 'token-ficticio', pedir as typeof fetch);
    const resultado = await servicio.cancelar('12', 'Motivo ficticio');
    expect(resultado).toMatchObject({ idempotente: true, requiere_devolucion_manual: true, pedido: { estado: 'cancelado' } });
    const [ruta, opciones] = pedir.mock.calls[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/pedidos/12/cancelacion');
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
    expect(opciones.cache).toBe('no-store');
    expect(JSON.parse(opciones.body as string)).toEqual({ motivo: 'Motivo ficticio' });
    expect(ruta).not.toContain('token-ficticio');
  });

  it('rechaza falso éxito de cancelación y conserva errores 409/503 con espera sugerida', async () => {
    const incorrecto = new AdminOrdersService(() => 'ficticio', vi.fn(async () => new Response(JSON.stringify({ pedido: { id_pedido: '12', estado: 'confirmado' }, idempotente: false, requiere_devolucion_manual: false }), { status: 200 })) as typeof fetch);
    await expect(incorrecto.cancelar('12', 'Motivo ficticio')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    for (const [estado, codigo] of [[409, 'transicion_no_permitida'], [409, 'estado_cambiado'], [503, 'conflicto_concurrencia'], [503, 'no_disponible']] as const) {
      const servicio = new AdminOrdersService(() => 'ficticio', vi.fn(async () => new Response(JSON.stringify({ error: codigo }), { status: estado, headers: estado === 503 ? { 'Retry-After': '1' } : {} })) as typeof fetch);
      await expect(servicio.cancelar('12', 'Motivo ficticio')).rejects.toEqual(new ErrorPedidosApi(estado, codigo, estado === 503 ? 1 : null));
    }
  });
});
