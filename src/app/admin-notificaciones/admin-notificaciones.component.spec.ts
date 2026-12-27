import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminNotificacionesComponent } from './admin-notificaciones.component';
import { BEAMS_ADMIN_COMPATIBLE, BEAMS_ADMIN_INSTANCIA, BEAMS_ADMIN_SDK } from './push-beams-admin.service';

const noLeida = { id_notificacion: '6', titulo: 'Pedido nuevo', mensaje: 'Pedido PED-FICTICIO registrado', tipo: 'pedido_nuevo', leida: false, fecha: '2027-01-16T09:00:00.000Z' };
const leida = { ...noLeida, id_notificacion: '5', leida: true };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });

async function preparar(fixture: ComponentFixture<AdminNotificacionesComponent>): Promise<void> {
  fixture.componentRef.setInput('token', 'token-ficticio');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

afterEach(() => vi.unstubAllGlobals());

describe('AdminNotificacionesComponent (dobles HTTP declarados)', () => {
  it('muestra la bandeja, el contador de no leídas y emite noLeidasCambio sin sondeo', async () => {
    const solicitar = vi.fn(async () => json({ datos: [noLeida, leida], paginacion: { pagina: 1, limite: 20, total: 2 }, no_leidas: 1 }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminNotificacionesComponent);
    const emitido = vi.fn();
    fixture.componentInstance.noLeidasCambio.subscribe(emitido);
    await preparar(fixture);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estadoLista()).toBe('listo'); });
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Pedido nuevo');
    expect(texto).toContain('1 sin leer');
    expect(emitido).toHaveBeenCalledWith(1);
    expect(solicitar).toHaveBeenCalledTimes(1);
  });

  it('filtra por no leídas y solo muestra «Marcar como leída» en avisos pendientes', async () => {
    const solicitar = vi.fn(async (url: string) => url.includes('leida=false') ? json({ datos: [noLeida], paginacion: { pagina: 1, limite: 20, total: 1 }, no_leidas: 1 }) : json({ datos: [noLeida, leida], paginacion: { pagina: 1, limite: 20, total: 2 }, no_leidas: 1 }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminNotificacionesComponent);
    await preparar(fixture);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estadoLista()).toBe('listo'); });
    let html = fixture.nativeElement as HTMLElement;
    expect(html.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(Array.from(html.querySelectorAll('button')).filter(b => b.textContent?.includes('Marcar como leída'))).toHaveLength(1);
    fixture.componentInstance.filtrar('no_leidas');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.pagina()?.datos.length).toBe(1); });
    html = fixture.nativeElement as HTMLElement;
    expect(html.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(solicitar.mock.calls[1][0]).toContain('leida=false');
  });

  it('marca una notificación como leída y recarga la bandeja conservando el aviso', async () => {
    let marcada = false;
    const solicitar = vi.fn(async (url: string) => {
      if (url.endsWith('/6/lectura')) { marcada = true; return json({ notificacion: { ...noLeida, leida: true }, idempotente: false }); }
      return json({ datos: marcada ? [{ ...noLeida, leida: true }, leida] : [noLeida, leida], paginacion: { pagina: 1, limite: 20, total: 2 }, no_leidas: marcada ? 0 : 1 });
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminNotificacionesComponent);
    await preparar(fixture);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estadoLista()).toBe('listo'); });
    await fixture.componentInstance.marcarLeida('6');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.aviso()).toContain('marcada como leída'); });
    expect(fixture.componentInstance.pagina()?.no_leidas).toBe(0);
    expect(solicitar.mock.calls.some(([url]) => (url as string).endsWith('/6/lectura'))).toBe(true);
  });

  it('marca todas como leídas, deshabilita el botón sin pendientes y refleja el aviso de 0 actualizadas', async () => {
    const solicitar = vi.fn(async (url: string) => url.endsWith('/notificaciones/lectura') ? json({ actualizadas: 0 }) : json({ datos: [leida], paginacion: { pagina: 1, limite: 20, total: 1 }, no_leidas: 0 }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminNotificacionesComponent);
    await preparar(fixture);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estadoLista()).toBe('listo'); });
    const html = fixture.nativeElement as HTMLElement;
    const boton = Array.from(html.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Marcar todas como leídas') as HTMLButtonElement;
    expect(boton.disabled).toBe(true);
    await fixture.componentInstance.marcarTodas();
    expect(fixture.componentInstance.aviso()).toContain('no había notificaciones pendientes');
  });

  it('emite sesión vencida en 401 y retira los datos sin aviso previo con 403', async () => {
    let estado: 401 | 403 = 403;
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: estado === 403 ? 'sin_permiso' : 'sesion_no_valida' }, estado)));
    const fixture = TestBed.createComponent(AdminNotificacionesComponent);
    await preparar(fixture);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estadoLista()).toBe('sin_permiso'); });
    expect(fixture.componentInstance.pagina()).toBeNull();
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    estado = 401;
    await fixture.componentInstance.cargarLista();
    expect(vencida).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.pagina()).toBeNull();
  });

  it('muestra control accesible y conserva la bandeja cuando activa y desactiva los avisos', async () => {
    const sdk = { start: vi.fn(async () => undefined), setUserId: vi.fn(async () => undefined), stop: vi.fn(async () => undefined) };
    const cargar = vi.fn(async () => ({ Client: class { start = sdk.start; setUserId = sdk.setUserId; stop = sdk.stop; } }));
    TestBed.configureTestingModule({ providers: [
      { provide: BEAMS_ADMIN_INSTANCIA, useValue: 'instancia-publica' },
      { provide: BEAMS_ADMIN_COMPATIBLE, useValue: () => true },
      { provide: BEAMS_ADMIN_SDK, useValue: cargar },
    ] });
    vi.stubGlobal('Notification', { permission: 'granted' });
    const solicitar = vi.fn(async (ruta: string) => ruta.endsWith('/beams-token') ?
      json({ token: `cabecera.${btoa(JSON.stringify({ sub: 'admin_1' }))}.firma` }) :
      json({ datos: [noLeida], paginacion: { pagina: 1, limite: 20, total: 1 }, no_leidas: 1 }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminNotificacionesComponent);
    await preparar(fixture);
    let html = fixture.nativeElement as HTMLElement;
    const estado = html.querySelector('[aria-live="polite"]');
    expect(estado?.textContent).toContain('desactivados');
    expect(cargar).not.toHaveBeenCalled();
    const boton = Array.from(html.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Activar avisos en este navegador');
    expect(boton).toBeDefined();
    boton!.click();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.push.estado()).toBe('activo'); });
    html = fixture.nativeElement as HTMLElement;
    expect(estado?.textContent).toContain('activos');
    expect(html.textContent).toContain('Pedido nuevo');
    Array.from(html.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Desactivar avisos')!.click();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.push.estado()).toBe('inactivo'); });
    expect(sdk.stop).toHaveBeenCalledOnce();
    expect(html.textContent).toContain('Pedido nuevo');
  });
});
