import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminPagosService, ErrorPagosApi } from './admin-pagos.service';

const json = (datos: object, estado = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(datos), { status: estado, headers });
const resumen = { id_pago: '5', id_pedido: '12', codigo: 'PED-FICTICIO', fecha_pedido: '2026-12-17T15:00:00.000Z', referencia: 'REF-001', monto: '17.50', fecha_registro_pago: '2026-12-18T10:00:00.000Z' };
const cuenta = { banco: 'Banco Ficticio', titular: 'Licorería Junín Currinchero', tipo_cuenta: 'ahorros', numero_cuenta: '0123456789' };
const pedidoMinimo = { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'pendiente', modalidad_entrega: 'retiro', total: '17.50', fecha_pedido: '2026-12-17T15:00:00.000Z' };
const detalle = { id_pago: '5', metodo: 'banca_movil', estado: 'en_verificacion', monto: '17.50', referencia: 'REF-001', fecha_pago: null, fecha_registro_pago: '2026-12-18T10:00:00.000Z', posible_duplicado: false, pedido: pedidoMinimo, comprobante: { tipo_archivo: 'image/png', fecha_carga: '2026-12-17T16:00:00.000Z' }, cuenta_receptora: cuenta };
const decidido = { id_pago: '5', metodo: 'banca_movil', estado: 'confirmado', monto: '17.50', pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'pendiente' } };

afterEach(() => vi.restoreAllMocks());

describe('AdminPagosService (dobles HTTP declarados)', () => {
  it('construye la consulta de verificación con paginación, Bearer y sin caché', async () => {
    const solicitar = vi.fn(async () => json({ datos: [resumen], paginacion: { pagina: 2, limite: 20, total: 1 } }));
    const servicio = new AdminPagosService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.listar(2, 20);
    expect(resultado.datos).toHaveLength(1);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/pagos/verificacion?pagina=2&limite=20');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' } });
    expect(opciones.body).toBeUndefined();
  });

  it('valida el detalle completo, incluida una cuenta receptora nula', async () => {
    const solicitar = vi.fn(async () => json(detalle));
    const servicio = new AdminPagosService(() => 'ficticio', solicitar as typeof fetch);
    const resultado = await servicio.detalle('5');
    expect(resultado.cuenta_receptora).toEqual(cuenta);
    expect(resultado.pedido.codigo).toBe('PED-FICTICIO');
    const [url] = solicitar.mock.calls[0] as unknown as [string];
    expect(url).toBe('/api/admin/pagos/5');

    const sinCuenta = new AdminPagosService(() => 'ficticio', vi.fn(async () => json({ ...detalle, cuenta_receptora: null })) as typeof fetch);
    expect((await sinCuenta.detalle('5')).cuenta_receptora).toBeNull();
  });

  it('rechaza un detalle con metodo distinto de banca_movil o con id distinto al solicitado', async () => {
    const otroMetodo = new AdminPagosService(() => 'ficticio', vi.fn(async () => json({ ...detalle, metodo: 'efectivo' })) as typeof fetch);
    await expect(otroMetodo.detalle('5')).rejects.toEqual(new ErrorPagosApi(503, 'respuesta_invalida'));
    const otroId = new AdminPagosService(() => 'ficticio', vi.fn(async () => json({ ...detalle, id_pago: '9' })) as typeof fetch);
    await expect(otroId.detalle('5')).rejects.toEqual(new ErrorPagosApi(503, 'respuesta_invalida'));
  });

  it('rechaza identificadores con formato inválido antes de llamar al transporte', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminPagosService(() => 'ficticio', solicitar as unknown as typeof fetch);
    await expect(servicio.detalle('0')).rejects.toEqual(new ErrorPagosApi(400, 'entrada_invalida'));
    await expect(servicio.comprobante('abc')).rejects.toEqual(new ErrorPagosApi(400, 'entrada_invalida'));
    await expect(servicio.aprobar('-1', { ingreso_verificado: true, importe_verificado: true, cuenta_destino_verificada: true, sin_duplicidad_verificada: true })).rejects.toEqual(new ErrorPagosApi(400, 'entrada_invalida'));
    await expect(servicio.rechazar('', 'motivo')).rejects.toEqual(new ErrorPagosApi(400, 'entrada_invalida'));
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('obtiene el comprobante como blob URL con Authorization y libera un tipo MIME no permitido', async () => {
    const crear = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:comprobante-ficticio');
    const solicitar = vi.fn(async () => new Response('contenido-ficticio', { status: 200, headers: { 'Content-Type': 'image/png' } }));
    const servicio = new AdminPagosService(() => 'ficticio', solicitar as typeof fetch);
    const archivo = await servicio.comprobante('5');
    expect(archivo).toEqual({ url: 'blob:comprobante-ficticio', tipo: 'image/png' });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/pagos/5/comprobante');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ficticio', 'Cache-Control': 'no-store' } });
    expect(crear).toHaveBeenCalledOnce();

    const tipoNoPermitido = new AdminPagosService(() => 'ficticio', vi.fn(async () => new Response('x', { status: 200, headers: { 'Content-Type': 'text/html' } })) as typeof fetch);
    await expect(tipoNoPermitido.comprobante('5')).rejects.toEqual(new ErrorPagosApi(503, 'respuesta_invalida'));
  });

  it('propaga el error del comprobante sin descargar el archivo cuando el Backend rechaza la solicitud', async () => {
    const servicio = new AdminPagosService(() => 'ficticio', vi.fn(async () => json({ error: 'no_encontrado' }, 404)) as typeof fetch);
    await expect(servicio.comprobante('5')).rejects.toEqual(new ErrorPagosApi(404, 'no_encontrado'));
  });

  it('aprueba con las cuatro verificaciones en true y valida que el estado resultante sea confirmado', async () => {
    const solicitar = vi.fn(async () => json({ pago: decidido, idempotente: false }));
    const servicio = new AdminPagosService(() => 'ficticio', solicitar as typeof fetch);
    const resultado = await servicio.aprobar('5', { ingreso_verificado: true, importe_verificado: true, cuenta_destino_verificada: true, sin_duplicidad_verificada: true });
    expect(resultado).toEqual({ pago: decidido, idempotente: false });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/pagos/5/aprobacion');
    expect(JSON.parse(opciones.body as string)).toEqual({ ingreso_verificado: true, importe_verificado: true, cuenta_destino_verificada: true, sin_duplicidad_verificada: true });

    const estadoInesperado = new AdminPagosService(() => 'ficticio', vi.fn(async () => json({ pago: { ...decidido, estado: 'en_verificacion' }, idempotente: false })) as typeof fetch);
    await expect(estadoInesperado.aprobar('5', { ingreso_verificado: true, importe_verificado: true, cuenta_destino_verificada: true, sin_duplicidad_verificada: true })).rejects.toEqual(new ErrorPagosApi(503, 'respuesta_invalida'));
  });

  it('rechaza con el motivo indicado y valida que el estado resultante sea rechazado', async () => {
    const rechazado = { ...decidido, estado: 'rechazado' };
    const solicitar = vi.fn(async () => json({ pago: rechazado, idempotente: true }));
    const servicio = new AdminPagosService(() => 'ficticio', solicitar as typeof fetch);
    const resultado = await servicio.rechazar('5', 'Comprobante ilegible');
    expect(resultado).toEqual({ pago: rechazado, idempotente: true });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/pagos/5/rechazo');
    expect(JSON.parse(opciones.body as string)).toEqual({ motivo: 'Comprobante ilegible' });
  });

  it.each([
    [400, 'entrada_invalida'], [401, 'sesion_no_valida'], [403, 'sin_permiso'], [404, 'no_encontrado'],
    [409, 'transicion_no_permitida'], [409, 'estado_cambiado'], [422, 'verificacion_incompleta'], [503, 'no_disponible'],
  ] as const)('propaga %s %s sin declarar éxito en la aprobación', async (estado, codigo) => {
    const servicio = new AdminPagosService(() => 'ficticio', vi.fn(async () => json({ error: codigo }, estado, estado === 503 ? { 'Retry-After': '2' } : {})) as typeof fetch);
    await expect(servicio.aprobar('5', { ingreso_verificado: true, importe_verificado: true, cuenta_destino_verificada: true, sin_duplicidad_verificada: true })).rejects.toEqual(new ErrorPagosApi(estado, codigo, estado === 503 ? 2 : null));
  });
});
