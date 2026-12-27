import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BEAMS_ADMIN_COMPATIBLE, BEAMS_ADMIN_ESPERAR, BEAMS_ADMIN_INSTANCIA, BEAMS_ADMIN_SDK, ClienteBeamsAdmin, PushBeamsAdminService } from './push-beams-admin.service';

const jwt = (sub = 'admin_1') => `cabecera.${btoa(JSON.stringify({ sub }))}.firma`;
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });

function preparar(instancia = 'instancia-publica', compatible = true) {
  const cliente = {
    start: vi.fn(async () => undefined),
    setUserId: vi.fn(async (_usuario: string, proveedor: { fetchToken(usuario: string): Promise<{ token: string }> }) => { await proveedor.fetchToken('admin_1'); }),
    stop: vi.fn(async () => undefined),
  };
  const constructor = vi.fn(function () { return cliente; });
  const cargar = vi.fn(async () => ({ Client: constructor as unknown as new (opciones: { instanceId: string }) => ClienteBeamsAdmin }));
  const esperar = vi.fn(async (_milisegundos: number) => undefined);
  TestBed.configureTestingModule({ providers: [
    { provide: BEAMS_ADMIN_INSTANCIA, useValue: instancia },
    { provide: BEAMS_ADMIN_COMPATIBLE, useValue: () => compatible },
    { provide: BEAMS_ADMIN_SDK, useValue: cargar },
    { provide: BEAMS_ADMIN_ESPERAR, useValue: esperar },
  ] });
  return { servicio: TestBed.inject(PushBeamsAdminService), cliente, constructor, cargar, esperar };
}

beforeEach(() => {
  vi.stubGlobal('Notification', { permission: 'granted' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('PushBeamsAdminService con dobles del SDK y HTTP', () => {
  it('activa solo bajo acción explícita, con permiso y JWT de Administrador; no persiste ni imprime tokens', async () => {
    const token = jwt();
    const fetchDoble = vi.fn(async () => json({ token }));
    vi.stubGlobal('fetch', fetchDoble);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const local = vi.fn();
    const sesion = vi.fn();
    vi.stubGlobal('localStorage', { setItem: local });
    vi.stubGlobal('sessionStorage', { setItem: sesion });
    const { servicio, cliente, constructor, cargar } = preparar();
    expect(servicio.estado()).toBe('inactivo');
    expect(cargar).not.toHaveBeenCalled();
    await servicio.activar('credencial-administrativa', () => true);
    expect(servicio.estado()).toBe('activo');
    expect(constructor).toHaveBeenCalledWith({ instanceId: 'instancia-publica' });
    expect(cliente.start).toHaveBeenCalledOnce();
    expect(cliente.setUserId).toHaveBeenCalledWith('admin_1', expect.objectContaining({ fetchToken: expect.any(Function) }));
    expect(fetchDoble).toHaveBeenCalledWith('/api/admin/notificaciones/beams-token', expect.objectContaining({
      method: 'GET', cache: 'no-store', headers: expect.objectContaining({ Authorization: 'Bearer credencial-administrativa' }),
    }));
    expect(local).not.toHaveBeenCalled();
    expect(sesion).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    await servicio.desactivar();
    expect(cliente.stop).toHaveBeenCalledOnce();
    expect(servicio.estado()).toBe('inactivo');
  });

  it('no registra con permiso denegado, navegador incompatible o sin instancia', async () => {
    const fetchDoble = vi.fn();
    vi.stubGlobal('fetch', fetchDoble);
    vi.stubGlobal('Notification', { permission: 'denied' });
    const denegado = preparar();
    await denegado.servicio.activar('credencial', () => true);
    expect(denegado.servicio.estado()).toBe('bloqueado');
    expect(fetchDoble).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    const incompatible = preparar('instancia', false);
    await incompatible.servicio.activar('credencial', () => true);
    expect(incompatible.servicio.estado()).toBe('no_disponible');
    TestBed.resetTestingModule();
    const sinInstancia = preparar('', true);
    await sinInstancia.servicio.activar('credencial', () => true);
    expect(sinInstancia.servicio.estado()).toBe('no_configurado');
    expect(fetchDoble).not.toHaveBeenCalled();
  });

  it('muestra configuración pendiente ante 503 y rechaza 401/403 sin iniciar el SDK', async () => {
    let estado = 503;
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: estado === 503 ? 'push_no_configurado' : estado === 401 ? 'sesion_no_valida' : 'sin_permiso' }, estado)));
    const { servicio, cliente, esperar } = preparar();
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('pendiente_servidor');
    estado = 401;
    await servicio.activar('credencial', () => true);
    expect(servicio.error()).toBe('sesion_no_valida');
    estado = 403;
    await servicio.activar('credencial', () => true);
    expect(servicio.error()).toBe('sin_permiso');
    expect(cliente.start).not.toHaveBeenCalled();
    expect(esperar).not.toHaveBeenCalled();
  });

  it('reintenta el registro completo tras un fallo del SDK, mantiene activando y no imprime tokens', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ token: jwt() })));
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { servicio, cliente, esperar } = preparar();
    cliente.setUserId.mockRejectedValueOnce(new Error('falla-simulada'));
    esperar.mockImplementationOnce(async () => { expect(servicio.estado()).toBe('activando'); });
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('activo');
    expect(cliente.start).toHaveBeenCalledTimes(2);
    expect(cliente.setUserId).toHaveBeenCalledTimes(2);
    expect(cliente.stop).toHaveBeenCalledOnce();
    expect(esperar).toHaveBeenCalledExactlyOnceWith(2000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('se recupera al tercer intento con esperas de 2 y 4 segundos y stop entre intentos', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ token: jwt() })));
    const { servicio, cliente, esperar } = preparar();
    cliente.start.mockRejectedValueOnce(new Error('inicio-transitorio'));
    cliente.setUserId.mockRejectedValueOnce(new Error('suscripcion-transitoria'));
    esperar.mockImplementation(async () => { expect(servicio.estado()).toBe('activando'); });
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('activo');
    expect(cliente.start).toHaveBeenCalledTimes(3);
    expect(cliente.setUserId).toHaveBeenCalledTimes(2);
    expect(cliente.stop).toHaveBeenCalledOnce();
    expect(esperar.mock.calls).toEqual([[2000], [4000]]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('agota tres intentos y pasa a error sin revelar detalles del SDK', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ token: jwt() })));
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { servicio, cliente, esperar } = preparar();
    cliente.setUserId.mockRejectedValue(new Error('token-privado-del-SDK'));
    esperar.mockImplementation(async () => { expect(servicio.estado()).toBe('activando'); });
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('error');
    expect(servicio.error()).not.toContain('token-privado-del-SDK');
    expect(cliente.start).toHaveBeenCalledTimes(3);
    expect(cliente.setUserId).toHaveBeenCalledTimes(3);
    expect(cliente.stop).toHaveBeenCalledTimes(3);
    expect(esperar.mock.calls).toEqual([[2000], [4000]]);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('no reintenta si se deniega el permiso durante un fallo del SDK', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ token: jwt() })));
    const { servicio, cliente, esperar } = preparar();
    cliente.setUserId.mockImplementationOnce(async () => {
      vi.stubGlobal('Notification', { permission: 'denied' });
      throw new Error('permiso-denegado');
    });
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('bloqueado');
    expect(cliente.stop).toHaveBeenCalledOnce();
    expect(esperar).not.toHaveBeenCalled();
  });

  it('no reintenta 503 push_no_configurado ni 401 del Backend durante setUserId', async () => {
    let estado = 200;
    vi.stubGlobal('fetch', vi.fn(async () => json(estado === 200 ? { token: jwt() } : { error: estado === 503 ? 'push_no_configurado' : 'sesion_no_valida' }, estado)));
    const { servicio, cliente, esperar } = preparar();
    cliente.setUserId.mockImplementation(async (_usuario, proveedor) => {
      await proveedor.fetchToken('admin_1');
      estado = 503;
      await proveedor.fetchToken('admin_1');
    });
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('pendiente_servidor');
    expect(cliente.start).toHaveBeenCalledOnce();
    expect(esperar).not.toHaveBeenCalled();
    estado = 200;
    cliente.setUserId.mockImplementation(async (_usuario, proveedor) => {
      await proveedor.fetchToken('admin_1');
      estado = 401;
      await proveedor.fetchToken('admin_1');
    });
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('error');
    expect(servicio.error()).toBe('sesion_no_valida');
    expect(cliente.start).toHaveBeenCalledTimes(2);
    expect(esperar).not.toHaveBeenCalled();
  });

  it('no activa una sesión que cambió durante la solicitud', async () => {
    const { servicio } = preparar();
    let resolver!: (respuesta: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { resolver = resolve; })));
    let vigente = true;
    const trabajo = servicio.activar('credencial', () => vigente);
    vigente = false;
    resolver(json({ token: jwt() }));
    await trabajo;
    expect(servicio.estado()).not.toBe('activo');
  });

  it('desvincula registros previos al salir y reintenta si stop falla', async () => {
    const { servicio, cliente, cargar } = preparar();
    cliente.stop.mockRejectedValueOnce(new Error('fallo simulado'));
    await servicio.desactivar();
    expect(servicio.estado()).toBe('error');
    await servicio.desactivar();
    expect(servicio.estado()).toBe('inactivo');
    expect(cargar).toHaveBeenCalledOnce();
    expect(cliente.stop).toHaveBeenCalledTimes(2);
  });

  it('desvincula si se retiró el permiso al volver a la página', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ token: jwt() })));
    const { servicio, cliente } = preparar();
    await servicio.activar('credencial', () => true);
    vi.stubGlobal('Notification', { permission: 'denied' });
    await servicio.comprobarPermiso();
    expect(cliente.stop).toHaveBeenCalledOnce();
    expect(servicio.estado()).toBe('bloqueado');
    vi.stubGlobal('Notification', { permission: 'granted' });
    await servicio.comprobarPermiso();
    expect(servicio.estado()).toBe('inactivo');
  });
});
