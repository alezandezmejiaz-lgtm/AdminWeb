import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminClientesComponent } from './admin-clientes.component';

const cliente = { id_usuario: '7', nombre_completo: 'Persona ficticia', estado: 'activo', fecha_registro: '2026-12-20T15:00:00Z', numero_pedidos: 2 };
const pedido = { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'entregado', modalidad_entrega: 'retiro', fecha_pedido: '2026-12-22T15:00:00Z', total: '14.50' };
const detalle = { ...cliente, actualizado_en: '2026-12-23T15:00:00Z', monto_total_pedidos: '14.50', direcciones: [{ id_direccion: '1', direccion: 'Dirección ficticia', referencia: null, principal: true, tiene_ubicacion: false }], pedidos_recientes: [pedido] };
const lista = { clientes: [cliente], pagina: 1, limite: 20, total: 1 };
const historial = { id_usuario: '7', pedidos: [pedido], pagina: 1, limite: 20, total: 1 };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

async function iniciar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminClientesComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.detectChanges();
  await fixture.componentInstance.cargarLista();
  fixture.detectChanges();
  return fixture;
}

function enviar(form: HTMLFormElement): Event {
  const evento = new Event('submit', { cancelable: true });
  Object.defineProperty(evento, 'target', { value: form });
  return evento;
}

describe('AdminClientesComponent', () => {
  it('lista y filtra sin inventar contacto; abre perfil, direcciones, recientes e historial paginado', async () => {
    const solicitar = vi.fn(async (url: string) => json(url.includes('/pedidos?') ? historial : url.endsWith('/7') ? detalle : lista));
    const fixture = await iniciar(solicitar as typeof fetch);
    expect(fixture.nativeElement.textContent).toContain('Persona ficticia');
    expect(fixture.nativeElement.textContent).not.toContain('ficticio@example.test');
    const filtro: HTMLFormElement = fixture.nativeElement.querySelector('.filtros');
    (filtro.elements.namedItem('estado') as HTMLSelectElement).value = 'activo';
    (filtro.elements.namedItem('q') as HTMLInputElement).value = 'Persona';
    fixture.componentInstance.filtrar(enviar(filtro));
    await fixture.componentInstance.cargarLista();
    expect(solicitar.mock.calls.at(-1)?.[0]).toContain('estado=activo&q=Persona');
    await fixture.componentInstance.abrir('7');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Dirección ficticia');
    expect(fixture.nativeElement.textContent).toContain('PED-FICTICIO');
    expect(fixture.nativeElement.textContent).toContain('USD 14.50');
    expect(fixture.nativeElement.textContent).not.toContain('Correo autorizado');
    expect(fixture.nativeElement.textContent).not.toContain('Teléfono autorizado');
  });

  it('requiere confirmación, valida campos y envía solo nombre modificado; resultado cambio:false', async () => {
    const solicitar = vi.fn(async (url: string, opciones: RequestInit) => json(opciones.method === 'PATCH' ? { id_usuario: '7', cambio: false, campos: [] } : url.includes('/pedidos?') ? historial : url.endsWith('/7') ? detalle : lista));
    const fixture = await iniciar(solicitar as typeof fetch);
    await fixture.componentInstance.abrir('7');
    fixture.detectChanges();
    const form: HTMLFormElement = fixture.nativeElement.querySelector('.formulario-editar');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    (form.elements.namedItem('nombre_completo') as HTMLInputElement).value = '';
    fixture.componentInstance.preparar(enviar(form), dialogo);
    expect(fixture.componentInstance.error()).toContain('nombre');
    expect(dialogo.showModal).not.toHaveBeenCalled();
    (form.elements.namedItem('nombre_completo') as HTMLInputElement).value = 'Persona distinta';
    fixture.componentInstance.preparar(enviar(form), dialogo);
    expect(fixture.componentInstance.pendientes()).toEqual({ nombre_completo: 'Persona distinta' });
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar.mock.calls.some(([url, opciones]) => url.endsWith('/7') && opciones.method === 'PATCH')).toBe(false);
    await fixture.componentInstance.guardar(dialogo);
    const [, opciones] = solicitar.mock.calls.find(([url, config]) => url.endsWith('/7') && config.method === 'PATCH') as unknown as [string, RequestInit];
    expect(JSON.parse(opciones.body as string)).toEqual({ nombre_completo: 'Persona distinta' });
    expect(fixture.componentInstance.aviso()).toContain('no hubo cambios');
    expect(fixture.componentInstance.cliente()?.nombre_completo).toBe('Persona ficticia');
  });

  it('permite teléfono nuevo si no fue devuelto, sin mostrar ni enviar un valor supuesto', async () => {
    const solicitar = vi.fn(async (url: string) => json(url.includes('/pedidos?') ? historial : url.endsWith('/7') ? detalle : lista));
    const fixture = await iniciar(solicitar as typeof fetch);
    await fixture.componentInstance.abrir('7');
    fixture.detectChanges();
    const form: HTMLFormElement = fixture.nativeElement.querySelector('.formulario-editar');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    (form.elements.namedItem('telefono') as HTMLInputElement).value = '0990000000';
    fixture.componentInstance.preparar(enviar(form), dialogo);
    expect(fixture.componentInstance.pendientes()).toEqual({ telefono: '0990000000' });
    expect(fixture.nativeElement.textContent).toContain('valor actual no disponible');
  });

  it.each([[403, 'sin_permiso'], [404, 'no_encontrado'], [503, 'no_disponible']] as const)('detalle %s %s retira perfil si no está autorizado o disponible', async (estado, codigo) => {
    const solicitar = vi.fn(async (url: string) => json(url.endsWith('/7') ? { error: codigo } : lista, url.endsWith('/7') ? estado : 200));
    const fixture = await iniciar(solicitar as typeof fetch);
    await fixture.componentInstance.abrir('7');
    fixture.detectChanges();
    expect(fixture.componentInstance.cliente()).toBeNull();
    expect(fixture.nativeElement.querySelector('.formulario-editar')).toBeNull();
    expect(fixture.componentInstance.error()).not.toBe('');
    if (estado === 403) expect(fixture.componentInstance.pagina()).toBeNull();
  });

  it('401 borra datos y comunica vencimiento de sesión', async () => {
    let respuesta = 200;
    const solicitar = vi.fn(async () => json(respuesta === 200 ? lista : { error: 'sesion_no_valida' }, respuesta));
    const fixture = await iniciar(solicitar as typeof fetch);
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    respuesta = 401;
    await fixture.componentInstance.cargarLista();
    expect(vencida).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.pagina()).toBeNull();
  });

  it('503 tras PATCH no confirma modificación y obliga a consultar detalle antes de reintentar', async () => {
    const solicitar = vi.fn(async (url: string, opciones: RequestInit) => json(opciones.method === 'PATCH' ? { error: 'no_disponible' } : url.includes('/pedidos?') ? historial : url.endsWith('/7') ? detalle : lista, opciones.method === 'PATCH' ? 503 : 200));
    const fixture = await iniciar(solicitar as typeof fetch);
    await fixture.componentInstance.abrir('7');
    fixture.detectChanges();
    const form: HTMLFormElement = fixture.nativeElement.querySelector('.formulario-editar');
    (form.elements.namedItem('nombre_completo') as HTMLInputElement).value = 'Nombre nuevo';
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    fixture.componentInstance.preparar(enviar(form), dialogo);
    await fixture.componentInstance.guardar(dialogo);
    expect(fixture.componentInstance.cliente()).toBeNull();
    expect(fixture.componentInstance.pagina()).toBeNull();
    expect(fixture.componentInstance.aviso()).toBe('');
    expect(fixture.componentInstance.error()).toContain('Consulte el detalle');
  });
});
