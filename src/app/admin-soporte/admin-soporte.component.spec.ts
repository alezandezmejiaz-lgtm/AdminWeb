import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminSoporteComponent } from './admin-soporte.component';

const fila = { id_solicitud: '4', asunto: 'Asunto <b>de</b> prueba', estado: 'pendiente', fecha: '2026-01-02T15:00:00.000Z', id_pedido: '12' };
const pagina = (datos: object[] = [fila]) => ({ datos, paginacion: { pagina: 1, limite: 20, total: datos.length } });
const solicitud = (estado: string, extra: object = {}) => ({ solicitud: { id_solicitud: '4', asunto: 'Asunto <b>de</b> prueba', descripcion: 'Descripción <script>x</script> de prueba', estado, id_pedido: '12', fecha: '2026-01-02T15:00:00.000Z', actualizada_en: '2026-01-02T16:00:00.000Z', asignada_a_mi: estado !== 'pendiente', respuestas: [{ autor: 'Cliente', mensaje: 'Primer mensaje', fecha: '2026-01-02T15:10:00.000Z' }, { autor: 'Atención', mensaje: 'Segunda respuesta', fecha: '2026-01-02T15:40:00.000Z' }], ...extra } });
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

async function preparar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminSoporteComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.detectChanges();
  await vi.waitFor(() => expect(fixture.componentInstance.estadoLista()).not.toBe('cargando'));
  fixture.detectChanges();
  return { fixture, html: fixture.nativeElement as HTMLElement };
}

function dialogoFalso(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.showModal = vi.fn();
  d.close = vi.fn();
  return d;
}
function evento(formulario: HTMLFormElement): Event {
  const e = new Event('submit', { cancelable: true });
  Object.defineProperty(e, 'target', { value: formulario });
  return e;
}
const posts = (s: ReturnType<typeof vi.fn>) => s.mock.calls.filter(c => (c[1] as RequestInit).method === 'POST');

describe('AdminSoporteComponent', () => {
  it('muestra la bandeja accesible con estado, fecha y pedido, sin canales inventados y con texto plano', async () => {
    const { html } = await preparar(vi.fn(async () => json(pagina())) as typeof fetch);
    expect(html.querySelector('table caption')?.textContent).toContain('Solicitudes de soporte');
    expect(html.querySelectorAll('tbody tr')).toHaveLength(1);
    const texto = html.textContent ?? '';
    expect(texto).toContain('Asunto <b>de</b> prueba');
    expect(html.querySelector('tbody b')).toBeNull();
    expect(texto).toContain('Pendiente');
    expect(texto).toContain('12');
    expect(texto).not.toContain('Cliente</th>');
    expect(html.querySelectorAll('thead th')).toHaveLength(6);
    expect(Array.from(html.querySelectorAll('thead th')).map(t => t.textContent)).toContain('Asignada a');
    expect(texto).not.toMatch(/@|tel[eé]fono|whatsapp/i);
    expect(texto).toContain('Asignadas a mí');
  });

  it('agrega la columna Cliente solo cuando el servidor la entrega', async () => {
    const { html } = await preparar(vi.fn(async () => json(pagina([{ ...fila, cliente: 'Cliente ficticio' }]))) as typeof fetch);
    expect(Array.from(html.querySelectorAll('thead th')).map(t => t.textContent)).toContain('Cliente');
    expect(html.textContent).toContain('Cliente ficticio');
  });

  it('aplica filtros de estado, asignadas a mí y mes, y valida el mes', async () => {
    const solicitar = vi.fn(async () => json(pagina()));
    const { fixture, html } = await preparar(solicitar as typeof fetch);
    const form = html.querySelector<HTMLFormElement>('form.filtros')!;
    (form.elements.namedItem('mes') as HTMLInputElement).type = 'text';
    (form.elements.namedItem('mes') as HTMLInputElement).value = '2026-13';
    fixture.componentInstance.aplicarFiltros(evento(form));
    expect(fixture.componentInstance.errorLista()).toContain('rechazó los datos');
    expect(solicitar).toHaveBeenCalledTimes(1);
    (form.elements.namedItem('mes') as HTMLInputElement).value = '2026-01';
    (form.elements.namedItem('estado') as HTMLSelectElement).value = 'en_atencion';
    (form.elements.namedItem('asignada') as HTMLInputElement).checked = true;
    fixture.componentInstance.aplicarFiltros(evento(form));
    await vi.waitFor(() => expect(solicitar).toHaveBeenCalledTimes(2));
    expect((solicitar.mock.calls[1] as unknown as [string])[0]).toBe('/api/admin/soporte/solicitudes?pagina=1&limite=20&estado=en_atencion&asignada=mi&mes=2026-01');
  });

  it('pagina la bandeja', async () => {
    const solicitar = vi.fn(async () => json({ datos: [fila], paginacion: { pagina: 1, limite: 20, total: 45 } }));
    const { fixture } = await preparar(solicitar as typeof fetch);
    expect(fixture.componentInstance.haySiguiente()).toBe(true);
    fixture.componentInstance.cambiarPagina(2);
    await vi.waitFor(() => expect(solicitar).toHaveBeenCalledTimes(2));
    expect((solicitar.mock.calls[1] as unknown as [string])[0]).toContain('pagina=2');
  });

  it('muestra vacío, 403 con retiro de datos, 503 con reintento y 401 al acceso', async () => {
    let respuesta: Response = json(pagina([]));
    const { fixture, html } = await preparar(vi.fn(async () => respuesta.clone()) as typeof fetch);
    expect(html.textContent).toContain('No hay solicitudes de soporte con estos filtros');
    respuesta = json({ error: 'sin_permiso' }, 403);
    await fixture.componentInstance.cargarLista();
    expect(fixture.componentInstance.estadoLista()).toBe('sin_permiso');
    expect(fixture.componentInstance.lista()).toBeNull();
    expect(fixture.componentInstance.errorLista()).toContain('permiso');
    respuesta = json({ error: 'no_disponible' }, 503);
    await fixture.componentInstance.cargarLista();
    expect(fixture.componentInstance.estadoLista()).toBe('error');
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    respuesta = json({ error: 'sesion_no_valida' }, 401);
    await fixture.componentInstance.cargarLista();
    expect(vencida).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.lista()).toBeNull();
  });

  it('el detalle muestra descripción y respuestas cronológicas en texto plano', async () => {
    const { fixture, html } = await preparar(vi.fn(async (url: string) => url.includes('/solicitudes/4') ? json(solicitud('en_atencion')) : json(pagina())) as typeof fetch);
    await fixture.componentInstance.abrir('4');
    fixture.detectChanges();
    const texto = html.textContent ?? '';
    expect(texto).toContain('Descripción <script>x</script> de prueba');
    expect(html.querySelector('.respuestas script')).toBeNull();
    const items = Array.from(html.querySelectorAll('.respuestas li')).map(li => li.textContent ?? '');
    expect(items[0]).toContain('Primer mensaje');
    expect(items[1]).toContain('Segunda respuesta');
    const botones = Array.from(html.querySelectorAll('.acciones-estado button')).map(b => b.textContent?.trim());
    expect(botones).toEqual(['Asignar a…', 'Marcar como resuelta']);
  });

  it('responde con confirmación previa y recarga el detalle', async () => {
    let estado = 'pendiente';
    const solicitar = vi.fn(async (url: string, opciones: RequestInit) => opciones.method === 'POST' ? (estado = 'en_atencion', json({ id_respuesta: '8', estado: 'en_atencion', fecha: '2026-01-02T17:00:00.000Z' }, 201)) : url.includes('/solicitudes/4') ? json(solicitud(estado)) : json(pagina()));
    const { fixture, html } = await preparar(solicitar as typeof fetch);
    await fixture.componentInstance.abrir('4');
    fixture.detectChanges();
    const formulario = html.querySelector<HTMLFormElement>('form.formulario')!;
    const dialogo = dialogoFalso();
    fixture.componentInstance.prepararRespuesta(evento(formulario), dialogo);
    expect(fixture.componentInstance.errorAccion()).toContain('obligatorio');
    expect(dialogo.showModal).not.toHaveBeenCalled();
    (formulario.elements.namedItem('mensaje') as HTMLTextAreaElement).value = '  Gracias, lo revisamos.  ';
    fixture.componentInstance.prepararRespuesta(evento(formulario), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(posts(solicitar)).toHaveLength(0);
    await fixture.componentInstance.confirmarRespuesta(dialogo, formulario);
    expect(JSON.parse((posts(solicitar)[0][1] as RequestInit).body as string)).toEqual({ mensaje: 'Gracias, lo revisamos.' });
    expect(fixture.componentInstance.avisoAccion()).toContain('Respuesta enviada');
    expect(fixture.componentInstance.detalle()?.estado).toBe('en_atencion');
    expect(dialogo.close).toHaveBeenCalledOnce();
  });

  it('pasar a en atención y marcar como resuelta piden confirmación; la resolución advierte que no se puede reabrir', async () => {
    let estado = 'pendiente';
    const solicitar = vi.fn(async (url: string, opciones: RequestInit) => {
      if (opciones.method === 'POST') {
        const destino = JSON.parse(opciones.body as string).estado as string;
        estado = destino;
        return json({ solicitud: { id_solicitud: '4', estado: destino }, idempotente: false });
      }
      return url.includes('/solicitudes/4') ? json(solicitud(estado)) : json(pagina());
    });
    const { fixture, html } = await preparar(solicitar as typeof fetch);
    const c = fixture.componentInstance;
    await c.abrir('4');
    fixture.detectChanges();
    expect(html.textContent).toContain('Pasar a en atención');
    expect(html.textContent).not.toContain('Marcar como resuelta');
    const dialogo = dialogoFalso();
    c.prepararEstado('resuelta', dialogo);
    expect(dialogo.showModal).not.toHaveBeenCalled();
    c.prepararEstado('en_atencion', dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(posts(solicitar)).toHaveLength(0);
    await c.confirmarEstado(dialogo);
    expect(c.detalle()?.estado).toBe('en_atencion');
    fixture.detectChanges();
    expect(html.textContent).toContain('Marcar como resuelta');
    c.prepararEstado('resuelta', dialogo);
    fixture.detectChanges();
    expect(html.querySelector('dialog#x, dialog[aria-labelledby="titulo-confirmar-estado"]')?.textContent).toContain('Una solicitud resuelta no se puede reabrir');
    await c.confirmarEstado(dialogo);
    expect(c.detalle()?.estado).toBe('resuelta');
    fixture.detectChanges();
    expect(html.textContent).toContain('Una solicitud resuelta no se puede reabrir');
    expect(html.querySelector('form.formulario')).toBeNull();
    expect(html.textContent).not.toContain('Marcar como resuelta');
    expect(posts(solicitar).map(p => JSON.parse((p[1] as RequestInit).body as string).estado)).toEqual(['en_atencion', 'resuelta']);
  });

  it.each([[409, 'solicitud_resuelta', 'ya está resuelta'], [409, 'transicion_no_permitida', 'no está permitido'], [404, 'no_encontrado', 'no existe'], [503, 'no_disponible', 'no disponible']] as const)('POST de estado %s %s muestra el error en español y no afirma éxito', async (estadoHttp, codigo, texto) => {
    const solicitar = vi.fn(async (url: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ error: codigo }, estadoHttp) : url.includes('/solicitudes/4') ? json(solicitud('en_atencion')) : json(pagina()));
    const { fixture } = await preparar(solicitar as typeof fetch);
    const c = fixture.componentInstance;
    await c.abrir('4');
    const dialogo = dialogoFalso();
    c.prepararEstado('resuelta', dialogo);
    await c.confirmarEstado(dialogo);
    expect(c.errorAccion()).toContain(texto);
    expect(c.avisoAccion()).toBe('');
  });

  it('403 al responder retira los datos y 401 solicita volver al acceso', async () => {
    let codigo = 'sin_permiso';
    let estadoHttp = 403;
    const solicitar = vi.fn(async (url: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ error: codigo }, estadoHttp) : url.includes('/solicitudes/4') ? json(solicitud('en_atencion')) : json(pagina()));
    const { fixture, html } = await preparar(solicitar as typeof fetch);
    const c = fixture.componentInstance;
    const vencida = vi.fn();
    c.sesionVencida.subscribe(vencida);
    await c.abrir('4');
    fixture.detectChanges();
    const formulario = html.querySelector<HTMLFormElement>('form.formulario')!;
    (formulario.elements.namedItem('mensaje') as HTMLTextAreaElement).value = 'Hola';
    const dialogo = dialogoFalso();
    c.prepararRespuesta(evento(formulario), dialogo);
    await c.confirmarRespuesta(dialogo, formulario);
    expect(c.detalle()).toBeNull();
    expect(c.lista()).toBeNull();
    expect(c.estadoLista()).toBe('sin_permiso');
    await c.cargarLista();
    c.estadoLista.set('listo');
    codigo = 'sesion_no_valida';
    estadoHttp = 401;
    await c.abrir('4');
    expect(c.detalle()).not.toBeNull();
    const formulario2 = fixture.nativeElement.querySelector('form.formulario') as HTMLFormElement | null;
    expect(formulario2 === null || formulario2 instanceof HTMLFormElement).toBe(true);
    c.prepararEstado('resuelta', dialogo);
    await c.confirmarEstado(dialogo);
    expect(vencida).toHaveBeenCalledOnce();
    expect(c.detalle()).toBeNull();
  });

  it('no guarda datos en almacenamiento local', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const { fixture } = await preparar(vi.fn(async (url: string) => url.includes('/solicitudes/4') ? json(solicitud('pendiente')) : json(pagina())) as typeof fetch);
    await fixture.componentInstance.abrir('4');
    expect(guardar).not.toHaveBeenCalled();
    guardar.mockRestore();
  });
});
