import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BEAMS_ADMIN_COMPATIBLE, BEAMS_ADMIN_INSTANCIA, BEAMS_ADMIN_SDK, ClienteBeamsAdmin, PushBeamsAdminService } from './push-beams-admin.service';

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
  TestBed.configureTestingModule({ providers: [
    { provide: BEAMS_ADMIN_INSTANCIA, useValue: instancia },
    { provide: BEAMS_ADMIN_COMPATIBLE, useValue: () => compatible },
    { provide: BEAMS_ADMIN_SDK, useValue: cargar },
  ] });
  return { servicio: TestBed.inject(PushBeamsAdminService), cliente, constructor, cargar };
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
    const { servicio, cliente } = preparar();
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('pendiente_servidor');
    estado = 401;
    await servicio.activar('credencial', () => true);
    expect(servicio.error()).toBe('sesion_no_valida');
    estado = 403;
    await servicio.activar('credencial', () => true);
    expect(servicio.error()).toBe('sin_permiso');
    expect(cliente.start).not.toHaveBeenCalled();
  });

  it('detiene al fallar el SDK y no activa una sesión que cambió durante la solicitud', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ token: jwt() })));
    const { servicio, cliente } = preparar();
    cliente.setUserId.mockRejectedValueOnce(new Error('falla-simulada'));
    await servicio.activar('credencial', () => true);
    expect(servicio.estado()).toBe('error');
    expect(cliente.stop).toHaveBeenCalledOnce();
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
