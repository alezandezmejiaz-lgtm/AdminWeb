import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminSoporteComponent } from './admin-soporte.component';

const persona = { id_usuario: '3', nombre_completo: 'Persona de soporte' };
const otra = { id_usuario: '8', nombre_completo: 'Otra persona' };
const fila = (extra: object = {}) => ({ id_solicitud: '4', asunto: 'Asunto de prueba', estado: 'en_atencion', fecha: '2026-01-02T15:00:00.000Z', id_pedido: '12', asignado: persona, ...extra });
const pagina = (datos: object[] = [fila()]) => ({ datos, paginacion: { pagina: 1, limite: 20, total: datos.length } });
const solicitud = (estado = 'en_atencion', extra: object = {}) => ({ solicitud: { id_solicitud: '4', asunto: 'Asunto de prueba', descripcion: 'Descripción de prueba', estado, id_pedido: '12', fecha: '2026-01-02T15:00:00.000Z', actualizada_en: '2026-01-02T16:00:00.000Z', asignada_a_mi: false, asignado: persona, respuestas: [], ...extra } });
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

interface Estado { asignado: object | null; estado: string }

function servidor(s: Estado, asignables: () => Response, asignacion: (opciones: RequestInit) => Response | Promise<Response>) {
  return vi.fn(async (url: string, opciones: RequestInit) => {
    if (url.endsWith('/asignacion')) return asignacion(opciones);
    if (url.endsWith('/asignables')) return asignables();
    if (url.includes('/solicitudes/4')) return json(solicitud(s.estado, { asignado: s.asignado }));
    return json(pagina([fila({ estado: s.estado, asignado: s.asignado })]));
  });
}

async function abrir(solicitar: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminSoporteComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.detectChanges();
  await vi.waitFor(() => expect(fixture.componentInstance.estadoLista()).not.toBe('cargando'));
  await fixture.componentInstance.abrir('4');
  fixture.detectChanges();
  return { fixture, html: fixture.nativeElement as HTMLElement, c: fixture.componentInstance };
}

function dialogoFalso(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.showModal = vi.fn();
  d.close = vi.fn();
  return d;
}
const llamadas = (s: ReturnType<typeof vi.fn>, sufijo: string) => s.mock.calls.filter(c => String(c[0]).endsWith(sufijo));
const listaAsignables = () => json({ datos: [persona, otra] });

describe('AdminSoporteComponent: asignación', () => {
  it('muestra la columna «Asignada a» con el nombre o «Sin asignar», y el asignado en el detalle', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({}));
    const { html } = await abrir(solicitar);
    const texto = html.textContent ?? '';
    expect(Array.from(html.querySelectorAll('thead th')).map(t => t.textContent)).toContain('Asignada a');
    expect(html.querySelector('tbody tr')?.textContent).toContain('Persona de soporte');
    expect(texto).toContain('Asignada a: Persona de soporte');
    const sin = await abrir(servidor({ asignado: null, estado: 'pendiente' }, listaAsignables, () => json({})));
    expect(sin.html.querySelector('tbody tr')?.textContent).toContain('Sin asignar');
    expect(sin.html.textContent).toContain('Asignada a: Sin asignar');
  });

  it('usa «Persona n.º» si el servidor no entrega el nombre y marca «(usted)» cuando es la propia persona', async () => {
    const solicitar = vi.fn(async (url: string) => url.includes('/solicitudes/4') ? json(solicitud('en_atencion', { asignado: { id_usuario: '9', nombre_completo: null }, asignada_a_mi: true })) : json(pagina([fila({ asignado: { id_usuario: '9', nombre_completo: null } })])));
    const { html } = await abrir(solicitar);
    expect(html.textContent).toContain('Persona n.º 9');
    expect(html.textContent).toContain('(usted)');
  });

  it('no consulta las personas asignables hasta que se pulsa «Asignar a…»', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({}));
    const { c, fixture, html } = await abrir(solicitar);
    expect(llamadas(solicitar, '/asignables')).toHaveLength(0);
    expect(Array.from(html.querySelectorAll('.acciones-estado button')).map(b => b.textContent?.trim())).toContain('Asignar a…');
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    fixture.detectChanges();
    expect(llamadas(solicitar, '/asignables')).toHaveLength(1);
    const opciones = Array.from(html.querySelectorAll('dialog[aria-labelledby="titulo-confirmar-asignacion"] option')).map(o => o.textContent?.trim());
    expect(opciones).toEqual(['Seleccione una persona', 'Persona de soporte', 'Otra persona']);
    c.abrirAsignacion(dialogoFalso());
    expect(llamadas(solicitar, '/asignables')).toHaveLength(1);
  });

  it('pide confirmación con «quedará asignada a <nombre>; no cambia su estado» y no envía hasta confirmar', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({}));
    const { c, fixture, html } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    const confirmar = () => Array.from(html.querySelectorAll('dialog[aria-labelledby="titulo-confirmar-asignacion"] button')).find(b => b.textContent?.includes('Confirmar asignación')) as HTMLButtonElement;
    fixture.detectChanges();
    expect(confirmar().disabled).toBe(true);
    expect(html.textContent).not.toContain('quedará asignada a');
    const select = html.querySelector('dialog[aria-labelledby="titulo-confirmar-asignacion"] select') as HTMLSelectElement;
    select.value = '8';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(html.textContent).toContain('La solicitud quedará asignada a Otra persona; no cambia su estado');
    expect(confirmar().disabled).toBe(false);
    expect(llamadas(solicitar, '/asignacion')).toHaveLength(0);
  });

  it('asigna, muestra el resultado, recarga el detalle y la bandeja con el nuevo asignado y no cambia el estado', async () => {
    const s: Estado = { asignado: persona, estado: 'en_atencion' };
    const solicitar = servidor(s, listaAsignables, () => (s.asignado = otra, json({ solicitud: { id_solicitud: '4', id_asignado: '8' }, idempotente: false })));
    const { c, fixture, html } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('8');
    await c.confirmarAsignacion(dialogo);
    const [ruta, opciones] = llamadas(solicitar, '/asignacion')[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/soporte/solicitudes/4/asignacion');
    expect(JSON.parse(opciones.body as string)).toEqual({ id_asignado: '8' });
    expect(c.avisoAccion()).toBe('Solicitud asignada a Otra persona. Su estado no cambió.');
    expect(c.detalle()?.asignado).toEqual(otra);
    expect(c.detalle()?.estado).toBe('en_atencion');
    await vi.waitFor(() => expect(c.lista()?.datos[0].asignado).toEqual(otra));
    expect(dialogo.close).toHaveBeenCalledOnce();
    fixture.detectChanges();
    expect(html.querySelector('tbody tr')?.textContent).toContain('Otra persona');
  });

  it('muestra el mensaje de idempotencia si ya estaba asignada a esa persona', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({ solicitud: { id_solicitud: '4', id_asignado: '3' }, idempotente: true }));
    const { c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('3');
    await c.confirmarAsignacion(dialogo);
    expect(c.avisoAccion()).toContain('ya estaba asignada a Persona de soporte; el servidor no hizo cambios');
    expect(c.errorAccion()).toBe('');
  });

  it('un segundo clic mientras asigna no duplica la solicitud', async () => {
    let liberar!: (r: Response) => void;
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => new Promise<Response>(r => { liberar = r; }) as unknown as Response);
    const { c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('8');
    const primera = c.confirmarAsignacion(dialogo);
    const segunda = c.confirmarAsignacion(dialogo);
    await vi.waitFor(() => expect(llamadas(solicitar, '/asignacion')).toHaveLength(1));
    liberar(json({ solicitud: { id_solicitud: '4', id_asignado: '8' }, idempotente: false }));
    await Promise.all([primera, segunda]);
    expect(llamadas(solicitar, '/asignacion')).toHaveLength(1);
    expect(c.ocupado()).toBe(false);
  });

  it('oculta la acción en solicitudes resueltas y no abre el diálogo', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'resuelta' }, listaAsignables, () => json({}));
    const { c, html } = await abrir(solicitar);
    expect(Array.from(html.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Asignar a…')).toBe(false);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    expect(dialogo.showModal).not.toHaveBeenCalled();
    expect(llamadas(solicitar, '/asignables')).toHaveLength(0);
  });

  it.each([
    [403, 'sin_permiso', 'No tiene permiso para asignar'],
    [409, 'solicitud_resuelta', 'ya está resuelta'],
    [409, 'estado_cambiado', 'cambió'],
    [422, 'asignado_no_autorizado', 'La persona elegida no puede atender solicitudes'],
    [404, 'no_encontrado', 'no existe'],
    [503, 'no_disponible', 'no disponible'],
  ] as const)('POST %s %s se muestra en español sin afirmar la asignación', async (estadoHttp, codigo, texto) => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({ error: codigo }, estadoHttp));
    const { c, fixture, html } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('8');
    await c.confirmarAsignacion(dialogo);
    fixture.detectChanges();
    expect(c.errorAccion()).toContain(texto);
    expect(c.avisoAccion()).toBe('');
    expect(html.textContent).not.toContain('Solicitud asignada a');
    expect(dialogo.close).toHaveBeenCalledOnce();
    expect(c.ocupado()).toBe(false);
    if (estadoHttp === 403) expect(c.lista()).not.toBeNull();
  });

  it('un 403 al asignar oculta la acción y deja visibles la bandeja y el detalle', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({ error: 'sin_permiso' }, 403));
    const { c, fixture, html } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('8');
    await c.confirmarAsignacion(dialogo);
    fixture.detectChanges();
    expect(Array.from(html.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Asignar a…')).toBe(false);
    expect(html.textContent).toContain('No tiene permiso para asignar solicitudes.');
    expect(c.detalle()).not.toBeNull();
    expect(c.lista()).not.toBeNull();
  });

  it('un 403 al consultar las personas asignables oculta la acción y muestra el aviso de permiso', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, () => json({ error: 'sin_permiso' }, 403), () => json({}));
    const { c, fixture, html } = await abrir(solicitar);
    c.abrirAsignacion(dialogoFalso());
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('sin_permiso'));
    fixture.detectChanges();
    expect(c.errorAsignables()).toContain('No tiene permiso para asignar');
    expect(Array.from(html.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Asignar a…')).toBe(false);
    expect(c.detalle()).not.toBeNull();
  });

  it('un error 503 al consultar las personas asignables permite reintentar', async () => {
    let falla = true;
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, () => falla ? json({ error: 'no_disponible' }, 503) : listaAsignables(), () => json({}));
    const { c } = await abrir(solicitar);
    c.abrirAsignacion(dialogoFalso());
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('error'));
    expect(c.errorAsignables()).toContain('no disponible');
    falla = false;
    await c.cargarAsignables();
    expect(c.estadoAsignables()).toBe('listo');
    expect(c.asignables()).toHaveLength(2);
  });

  it('un 422 descarta la lista de asignables para volver a consultarla', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({ error: 'asignado_no_autorizado' }, 422));
    const { c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('8');
    await c.confirmarAsignacion(dialogo);
    expect(c.asignables()).toBeNull();
    c.abrirAsignacion(dialogoFalso());
    await vi.waitFor(() => expect(llamadas(solicitar, '/asignables')).toHaveLength(2));
  });

  it('un 401 al asignar solicita volver al acceso y retira los datos', async () => {
    const solicitar = servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({ error: 'sesion_no_valida' }, 401));
    const { c } = await abrir(solicitar);
    const vencida = vi.fn();
    c.sesionVencida.subscribe(vencida);
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('8');
    await c.confirmarAsignacion(dialogo);
    expect(vencida).toHaveBeenCalledOnce();
    expect(c.detalle()).toBeNull();
    expect(c.lista()).toBeNull();
    expect(c.asignables()).toBeNull();
  });

  it('no guarda datos en almacenamiento local ni repite el filtro «Asignadas a mí»', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const { html, c } = await abrir(servidor({ asignado: persona, estado: 'en_atencion' }, listaAsignables, () => json({ solicitud: { id_solicitud: '4', id_asignado: '8' }, idempotente: false })));
    const dialogo = dialogoFalso();
    c.abrirAsignacion(dialogo);
    await vi.waitFor(() => expect(c.estadoAsignables()).toBe('listo'));
    c.idAsignadoElegido.set('8');
    await c.confirmarAsignacion(dialogo);
    expect(guardar).not.toHaveBeenCalled();
    expect(html.querySelectorAll('input[name="asignada"]')).toHaveLength(1);
    guardar.mockRestore();
  });
});
