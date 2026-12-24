import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminNotificacionesService, ErrorNotificacionesApi } from './admin-notificaciones.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const notificacion = { id_notificacion: '6', titulo: 'Pedido nuevo', mensaje: 'Pedido PED-FICTICIO registrado', tipo: 'pedido_nuevo', leida: false, fecha: '2027-01-16T09:00:00.000Z' };

afterEach(() => vi.restoreAllMocks());

describe('AdminNotificacionesService (dobles HTTP declarados)', () => {
  it('construye la consulta con paginación, filtro leida y Bearer sin caché', async () => {
    const solicitar = vi.fn(async () => json({ datos: [notificacion], paginacion: { pagina: 2, limite: 20, total: 1 }, no_leidas: 1 }));
    const servicio = new AdminNotificacionesService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.listar(2, 20, false);
    expect(resultado.no_leidas).toBe(1);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/notificaciones?pagina=2&limite=20&leida=false');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' } });
    expect(opciones.body).toBeUndefined();
  });

  it('omite el filtro leida cuando no se indica', async () => {
    const solicitar = vi.fn(async () => json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 }, no_leidas: 0 }));
    const servicio = new AdminNotificacionesService(() => 'ficticio', solicitar as typeof fetch);
    await servicio.listar(1, 20);
    const [url] = solicitar.mock.calls[0] as unknown as [string];
    expect(url).toBe('/api/admin/notificaciones?pagina=1&limite=20');
  });

  it('rechaza una lista con total o no_leidas inconsistentes', async () => {
    const servicio = new AdminNotificacionesService(() => 'ficticio', vi.fn(async () => json({ datos: [], paginacion: { pagina: 1, limite: 20, total: -1 }, no_leidas: 0 })) as typeof fetch);
    await expect(servicio.listar(1)).rejects.toEqual(new ErrorNotificacionesApi(503, 'respuesta_invalida'));
  });

  it('marca una notificación como leída y valida que el id coincida con el solicitado', async () => {
    const solicitar = vi.fn(async () => json({ notificacion: { ...notificacion, leida: true }, idempotente: false }));
    const servicio = new AdminNotificacionesService(() => 'ficticio', solicitar as typeof fetch);
    const resultado = await servicio.marcarLeida('6');
    expect(resultado.idempotente).toBe(false);
    expect(resultado.notificacion.leida).toBe(true);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/notificaciones/6/lectura');
    expect(opciones.method).toBe('POST');
    expect(opciones.body).toBeUndefined();

    const otroId = new AdminNotificacionesService(() => 'ficticio', vi.fn(async () => json({ notificacion: { ...notificacion, id_notificacion: '9' }, idempotente: false })) as typeof fetch);
    await expect(otroId.marcarLeida('6')).rejects.toEqual(new ErrorNotificacionesApi(503, 'respuesta_invalida'));
  });

  it('rechaza identificadores con formato inválido antes de llamar al transporte', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminNotificacionesService(() => 'ficticio', solicitar as unknown as typeof fetch);
    await expect(servicio.marcarLeida('0')).rejects.toEqual(new ErrorNotificacionesApi(400, 'entrada_invalida'));
    await expect(servicio.marcarLeida('abc')).rejects.toEqual(new ErrorNotificacionesApi(400, 'entrada_invalida'));
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('marca todas como leídas sin cuerpo y devuelve el total actualizado del Backend', async () => {
    const solicitar = vi.fn(async () => json({ actualizadas: 3 }));
    const servicio = new AdminNotificacionesService(() => 'ficticio', solicitar as typeof fetch);
    const resultado = await servicio.marcarTodas();
    expect(resultado).toEqual({ actualizadas: 3 });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/notificaciones/lectura');
    expect(opciones.method).toBe('POST');
    expect(opciones.body).toBeUndefined();
  });

  it.each([
    [400, 'entrada_invalida'], [401, 'sesion_no_valida'], [404, 'no_encontrado'], [503, 'no_disponible'],
  ] as const)('propaga %s %s sin declarar éxito', async (estado, codigo) => {
    const servicio = new AdminNotificacionesService(() => 'ficticio', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    await expect(servicio.listar(1)).rejects.toEqual(new ErrorNotificacionesApi(estado, codigo));
  });
});
