import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminCategoriaAccionesComponent, ModoAccionCategoria } from './admin-categoria-acciones.component';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const categoria = { id: '7', name: 'Cervezas', description: 'Descripción actual', active: true };
const actualizada = (activo = true, cambio = true) => ({ cambio, categoria: { id: '7', nombre: 'Cervezas', descripcion: 'Descripción actual', activo } });
const boton = (html: HTMLElement, texto: string) => Array.from(html.querySelectorAll('button')).find(b => b.textContent?.includes(texto)) as HTMLButtonElement;

afterEach(() => vi.unstubAllGlobals());

function abrir(modo: ModoAccionCategoria, solicitar: ReturnType<typeof vi.fn>, vista = categoria) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminCategoriaAccionesComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentRef.setInput('modo', modo);
  fixture.componentRef.setInput('categoria', vista);
  const c = fixture.componentInstance;
  const cambiado = vi.fn();
  const vencida = vi.fn();
  const confirmando = vi.fn();
  c.cambiado.subscribe(cambiado);
  c.sesionVencida.subscribe(vencida);
  c.confirmando.subscribe(confirmando);
  fixture.detectChanges();
  return { fixture, c, html: fixture.nativeElement as HTMLElement, cambiado, vencida, confirmando };
}

function enviar(html: HTMLElement, valores: Record<string, string>) {
  for (const [campo, valor] of Object.entries(valores)) (html.querySelector(`[name="${campo}"]`) as HTMLInputElement).value = valor;
  (html.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
}

describe('acciones de categorías', () => {
  it('precarga descripción y nombre, y no envía si no hay cambios o nombre inválido', async () => {
    const solicitar = vi.fn();
    const { c, html } = abrir('editar', solicitar);
    expect((html.querySelector('[name="nombre"]') as HTMLInputElement).value).toBe('Cervezas');
    expect((html.querySelector('[name="descripcion"]') as HTMLTextAreaElement).value).toBe('Descripción actual');
    enviar(html, {});
    expect(c.error()).toContain('No hay cambios');
    enviar(html, { nombre: '  ' });
    expect(c.errorNombre()).toContain('obligatorio');
    enviar(html, { nombre: 'a'.repeat(101) });
    expect(c.errorNombre()).toContain('100');
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('edita solo los campos modificados, permite quitar la descripción y refrescar al confirmar', async () => {
    const solicitar = vi.fn(async () => json(actualizada()));
    const { html, cambiado, confirmando } = abrir('editar', solicitar);
    enviar(html, { nombre: '  Licores  ', descripcion: '' });
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Categoría actualizada según el servidor.'));
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/categorias/7');
    expect(JSON.parse(opciones.body as string)).toEqual({ nombre: 'Licores', descripcion: null });
    expect(confirmando.mock.calls.map(c => c[0])).toEqual([true, false]);
  });

  it('muestra el duplicado 409 junto al nombre y no confirma cambios', async () => {
    const { c, html, cambiado, fixture } = abrir('editar', vi.fn(async () => json({ error: 'nombre_duplicado' }, 409)));
    enviar(html, { nombre: 'Otra' });
    await vi.waitFor(() => expect(c.errorNombre()).toContain('Ya existe'));
    fixture.detectChanges();
    expect((html.querySelector('[name="nombre"]') as HTMLInputElement).getAttribute('aria-describedby')).toBe('error-nombre-categoria');
    expect(html.querySelector('#error-nombre-categoria')?.textContent).toContain('Ya existe');
    expect(cambiado).not.toHaveBeenCalled();
  });

  it.each([403, 404, 503] as const)('mantiene el diálogo y avisa del error %i', async estado => {
    const codigo = estado === 403 ? 'sin_permiso' : estado === 404 ? 'no_encontrado' : 'no_disponible';
    const { c, html, cambiado } = abrir('estado', vi.fn(async () => json({ error: codigo }, estado)));
    boton(html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(c.error()).not.toBe(''));
    expect(cambiado).not.toHaveBeenCalled();
  });

  it('explica el efecto antes de activar o desactivar y envía booleano tras confirmación', async () => {
    const solicitar = vi.fn(async () => json(actualizada(false)));
    const { html, cambiado } = abrir('estado', solicitar);
    expect(html.textContent).toContain('dejarán de mostrarse como disponibles');
    expect(solicitar).not.toHaveBeenCalled();
    boton(html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Categoría desactivada.'));
    expect(JSON.parse((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ activo: false });
    const activacion = vi.fn(async () => json(actualizada(true)));
    const activo = abrir('estado', activacion, { ...categoria, active: false });
    boton(activo.html, 'Confirmar y activar').click();
    await vi.waitFor(() => expect(activo.cambiado).toHaveBeenCalledWith('Categoría activada.'));
    expect(JSON.parse((activacion.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ activo: true });
  });

  it('confirma eliminación y ante 409 ofrece desactivar en su lugar', async () => {
    const solicitar = vi.fn(async (ruta: string, opciones: RequestInit) => opciones.method === 'DELETE' ? json({ error: 'con_productos' }, 409) : json(actualizada(false)));
    const { c, html, cambiado, fixture } = abrir('eliminar', solicitar);
    expect(solicitar).not.toHaveBeenCalled();
    boton(html, 'Eliminar categoría').click();
    await vi.waitFor(() => expect(c.conProductos()).toBe(true));
    fixture.detectChanges();
    expect(html.textContent).toContain('tiene productos asociados');
    boton(html, 'Desactivar en su lugar').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Categoría desactivada.'));
    expect(solicitar.mock.calls.map(c => (c[1] as RequestInit).method)).toEqual(['DELETE', 'PATCH']);
    expect(JSON.parse((solicitar.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({ activo: false });
    const exitoso = abrir('eliminar', vi.fn(async () => json({ eliminada: true })));
    boton(exitoso.html, 'Eliminar categoría').click();
    await vi.waitFor(() => expect(exitoso.cambiado).toHaveBeenCalledWith('Categoría eliminada.'));
  });

  it('al recibir 401 vence la sesión y con error de red no afirma éxito', async () => {
    const { html, vencida, cambiado } = abrir('estado', vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)));
    boton(html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(vencida).toHaveBeenCalledOnce());
    expect(cambiado).not.toHaveBeenCalled();
    const red = abrir('estado', vi.fn(async () => { throw new Error('sin conexión'); }));
    boton(red.html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(red.c.error()).toContain('No se pudo conectar'));
    expect(red.cambiado).not.toHaveBeenCalled();
  });
});
