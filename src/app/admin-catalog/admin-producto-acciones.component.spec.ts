import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminProductoAccionesComponent, ModoAccionProducto } from './admin-producto-acciones.component';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const producto = { id: '7', name: 'Producto de prueba', categoryId: '1', categoryName: 'Categoría A', priceUsd: 15.5, active: true };
const categorias = [
  { id: '1', name: 'Categoría A', description: '', active: true },
  { id: '2', name: 'Categoría B', description: '', active: true },
  { id: '3', name: 'Categoría inactiva', description: '', active: false },
];
const editado = (extra: object = {}) => ({ id: '7', cambio: true, campos: ['precio'], producto: { id: '7', idCategoria: '1', nombre: 'Producto de prueba', precio: '17.50', activo: true }, ...extra });
const historial = (pagina = 1, total = 25) => ({ datos: [{ fecha: '2026-12-20T15:00:00.000Z', precio_anterior: '10.00', precio_nuevo: '12.50', id_usuario: '2' }, { fecha: '2026-12-19T15:00:00.000Z', precio_anterior: null, precio_nuevo: '10.00', id_usuario: null }], paginacion: { pagina, limite: 20, total } });
const llamadas = (s: ReturnType<typeof vi.fn>, metodo: string) => s.mock.calls.filter(c => (c[1] as RequestInit).method === metodo);

afterEach(() => vi.unstubAllGlobals());

function abrir(modo: ModoAccionProducto, solicitar: ReturnType<typeof vi.fn>, vista: object = producto) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminProductoAccionesComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentRef.setInput('modo', modo);
  fixture.componentRef.setInput('producto', vista);
  fixture.componentRef.setInput('categorias', categorias);
  const c = fixture.componentInstance;
  const cambiado = vi.fn();
  const cerrar = vi.fn();
  const vencida = vi.fn();
  const confirmando = vi.fn();
  c.cambiado.subscribe(cambiado);
  c.cerrar.subscribe(cerrar);
  c.sesionVencida.subscribe(vencida);
  c.confirmando.subscribe(confirmando);
  fixture.detectChanges();
  return { fixture, c, html: fixture.nativeElement as HTMLElement, cambiado, cerrar, vencida, confirmando };
}

function llenar(html: HTMLElement, valores: Record<string, string>) {
  for (const [nombre, valor] of Object.entries(valores)) {
    const campo = html.querySelector(`[name="${nombre}"]`) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    campo.value = valor;
  }
}

function enviar(html: HTMLElement) {
  (html.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
}

const boton = (html: HTMLElement, texto: string) => Array.from(html.querySelectorAll('button')).find(b => b.textContent?.includes(texto)) as HTMLButtonElement;

describe('AdminProductoAccionesComponent: editar', () => {
  it('precarga nombre, categoría y precio con dos decimales y solo ofrece categorías activas o la actual', () => {
    const { html } = abrir('editar', vi.fn());
    expect((html.querySelector('[name="nombre"]') as HTMLInputElement).value).toBe('Producto de prueba');
    expect((html.querySelector('[name="precio"]') as HTMLInputElement).value).toBe('15.50');
    expect((html.querySelector('[name="idCategoria"]') as HTMLSelectElement).value).toBe('1');
    expect(Array.from(html.querySelectorAll('[name="idCategoria"] option')).map(o => o.textContent?.trim())).toEqual(['Categoría A', 'Categoría B']);
  });

  it('no envía nada y avisa cuando no hay cambios, incluso si el precio solo cambia de formato', async () => {
    const solicitar = vi.fn();
    const { c, html, fixture } = abrir('editar', solicitar);
    llenar(html, { precio: '15.5' });
    enviar(html);
    await vi.waitFor(() => expect(c.error()).toBe('No hay cambios para guardar.'));
    fixture.detectChanges();
    expect(html.textContent).toContain('No hay cambios para guardar.');
    expect(solicitar).not.toHaveBeenCalled();
  });

  it.each(['0', '0.00', '1.234', '17,5', 'abc', ''])('rechaza el precio «%s» sin llamar a la red', async (precio) => {
    const solicitar = vi.fn();
    const { c, html } = abrir('editar', solicitar);
    llenar(html, { precio });
    enviar(html);
    await vi.waitFor(() => expect(c.error()).toContain('precio debe ser mayor que cero'));
    expect(solicitar).not.toHaveBeenCalled();
    expect(c.pendiente()).toBeNull();
  });

  it('envía PUT solo con los campos cambiados cuando el precio no cambia, sin confirmación de precio', async () => {
    const solicitar = vi.fn(async () => json(editado({ campos: ['nombre'] })));
    const { c, html, cambiado, cerrar } = abrir('editar', solicitar);
    llenar(html, { nombre: '  Nombre nuevo ', marca: 'Marca X' });
    enviar(html);
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Producto actualizado según el servidor.'));
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7');
    expect(opciones.method).toBe('PUT');
    expect(JSON.parse(opciones.body as string)).toEqual({ nombre: 'Nombre nuevo', marca: 'Marca X' });
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer ficticio' });
    expect(url).not.toContain('ficticio');
    expect(c.pendiente()).toBeNull();
    expect(cerrar).toHaveBeenCalledOnce();
  });

  it('quita marca y descripción con null cuando se marcan las casillas', async () => {
    const solicitar = vi.fn(async () => json(editado({ campos: ['marca', 'descripcion'] })));
    const { html, cambiado } = abrir('editar', solicitar);
    (html.querySelector('[name="quitar_marca"]') as HTMLInputElement).checked = true;
    (html.querySelector('[name="quitar_descripcion"]') as HTMLInputElement).checked = true;
    enviar(html);
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalled());
    expect(JSON.parse((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ marca: null, descripcion: null });
  });

  it('pide confirmación del cambio de precio y no envía hasta confirmar', async () => {
    const solicitar = vi.fn(async () => json(editado()));
    const { c, html, fixture, cambiado } = abrir('editar', solicitar);
    llenar(html, { precio: '17.50' });
    enviar(html);
    await vi.waitFor(() => expect(c.pendiente()).not.toBeNull());
    fixture.detectChanges();
    expect(html.textContent).toContain('El precio cambiará de 15.50 a 17.50; las ventas y pedidos ya registrados conservan su precio');
    expect(solicitar).not.toHaveBeenCalled();
    boton(html, 'Volver a editar').click();
    fixture.detectChanges();
    expect(c.pendiente()).toBeNull();
    expect(html.querySelector('form')).not.toBeNull();
    llenar(html, { precio: '17.50' });
    enviar(html);
    await vi.waitFor(() => expect(c.pendiente()).not.toBeNull());
    fixture.detectChanges();
    boton(html, 'Confirmar y guardar').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledOnce());
    expect(JSON.parse((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ precio: '17.50' });
  });

  it('un segundo clic mientras guarda no duplica la solicitud', async () => {
    let liberar!: (r: Response) => void;
    const solicitar = vi.fn(() => new Promise<Response>(r => { liberar = r; }));
    const { c, html, fixture, cambiado, confirmando } = abrir('editar', solicitar);
    llenar(html, { precio: '17.50' });
    enviar(html);
    await vi.waitFor(() => expect(c.pendiente()).not.toBeNull());
    const primera = c.confirmarPrecio();
    const segunda = c.confirmarPrecio();
    await vi.waitFor(() => expect(solicitar).toHaveBeenCalledTimes(1));
    fixture.detectChanges();
    expect(c.ocupado()).toBe(true);
    expect(confirmando).toHaveBeenCalledWith(true);
    liberar(json(editado()));
    await Promise.all([primera, segunda]);
    expect(solicitar).toHaveBeenCalledTimes(1);
    expect(cambiado).toHaveBeenCalledOnce();
    expect(c.ocupado()).toBe(false);
    expect(confirmando).toHaveBeenLastCalledWith(false);
  });

  it('informa cuando el servidor confirma que no hubo cambios', async () => {
    const { html, cambiado } = abrir('editar', vi.fn(async () => json(editado({ cambio: false, campos: [] }))));
    llenar(html, { nombre: 'Otro nombre' });
    enviar(html);
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('El servidor confirmó que el producto ya tenía esos datos; no hubo cambios.'));
  });

  it('rechaza una fotografía que no es WEBP y envía en base64 una WEBP válida', async () => {
    const solicitar = vi.fn(async () => json(editado({ campos: ['imagen'] })));
    const { c, html, cambiado } = abrir('editar', solicitar);
    const entrada = html.querySelector('[name="imagen"]') as HTMLInputElement;
    Object.defineProperty(entrada, 'files', { value: [new File([new Uint8Array([1])], 'foto.png', { type: 'image/png' })], configurable: true });
    enviar(html);
    await vi.waitFor(() => expect(c.error()).toContain('WEBP'));
    expect(solicitar).not.toHaveBeenCalled();
    Object.defineProperty(entrada, 'files', { value: [new File([new Uint8Array([1, 2, 3])], 'foto.webp', { type: 'image/webp' })], configurable: true });
    enviar(html);
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalled());
    expect(JSON.parse((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ imagenBase64: 'AQID' });
  });

  it.each([
    [400, 'precio_invalido', 'mayor que cero'],
    [400, 'imagen_invalida', 'WEBP'],
    [400, 'categoria_no_valida', 'categoría activa'],
    [403, 'sin_permiso', 'permiso'],
    [404, 'no_encontrado', 'no existe'],
    [409, 'ya_existe', 'otro producto con ese nombre'],
    [503, 'no_disponible', 'no se confirma ningún cambio'],
  ] as const)('muestra en español el error %s %s y permite corregir', async (estado, codigo, texto) => {
    const solicitar = vi.fn(async () => json({ error: codigo }, estado));
    const { c, html, fixture, cambiado, cerrar } = abrir('editar', solicitar);
    llenar(html, { nombre: 'Otro nombre' });
    enviar(html);
    await vi.waitFor(() => expect(c.error()).toContain(texto));
    fixture.detectChanges();
    expect(html.querySelector('[role="alert"]')?.textContent).toContain(texto);
    expect(cambiado).not.toHaveBeenCalled();
    expect(cerrar).not.toHaveBeenCalled();
    expect(c.ocupado()).toBe(false);
    expect(html.querySelector('form')).not.toBeNull();
  });

  it('un 401 solicita volver al acceso y cierra sin mostrar éxito', async () => {
    const { html, vencida, cambiado, cerrar } = abrir('editar', vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)));
    llenar(html, { nombre: 'Otro nombre' });
    enviar(html);
    await vi.waitFor(() => expect(vencida).toHaveBeenCalledOnce());
    expect(cerrar).toHaveBeenCalledOnce();
    expect(cambiado).not.toHaveBeenCalled();
  });

  it('tras un error al confirmar el precio vuelve al formulario con el mensaje', async () => {
    const { c, html, fixture } = abrir('editar', vi.fn(async () => json({ error: 'conflicto_concurrencia' }, 503)));
    llenar(html, { precio: '17.50' });
    enviar(html);
    await vi.waitFor(() => expect(c.pendiente()).not.toBeNull());
    await c.confirmarPrecio();
    fixture.detectChanges();
    expect(c.pendiente()).toBeNull();
    expect(c.error()).toContain('concurrencia');
    expect(html.querySelector('form')).not.toBeNull();
  });
});

describe('AdminProductoAccionesComponent: eliminar', () => {
  it('explica la regla de historial y no envía hasta confirmar', () => {
    const solicitar = vi.fn();
    const { html } = abrir('eliminar', solicitar);
    expect(html.textContent).toContain('Solo se puede eliminar un producto que no tiene historial');
    expect(html.textContent).toContain('debe desactivarse');
    expect(boton(html, 'Eliminar producto')).toBeDefined();
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('elimina con DELETE y avisa al contenedor', async () => {
    const solicitar = vi.fn(async () => new Response(null, { status: 204 }));
    const { html, cambiado, cerrar } = abrir('eliminar', solicitar);
    boton(html, 'Eliminar producto').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Producto eliminado.'));
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7');
    expect(opciones.method).toBe('DELETE');
    expect(cerrar).toHaveBeenCalledOnce();
  });

  it('ante 409 con_historial ofrece «Desactivar producto», que usa el PATCH existente', async () => {
    const solicitar = vi.fn(async (_url: string, opciones: RequestInit) => opciones.method === 'DELETE' ? json({ error: 'con_historial' }, 409) : json({ id: '7', activo: false }));
    const { c, html, fixture, cambiado } = abrir('eliminar', solicitar);
    boton(html, 'Eliminar producto').click();
    await vi.waitFor(() => expect(c.conHistorial()).toBe(true));
    fixture.detectChanges();
    expect(html.textContent).toContain('tiene historial');
    expect(Array.from(html.querySelectorAll('button')).some(b => b.textContent?.includes('Eliminar producto'))).toBe(false);
    boton(html, 'Desactivar producto').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Producto desactivado.'));
    expect(llamadas(solicitar, 'DELETE')).toHaveLength(1);
    const patch = llamadas(solicitar, 'PATCH');
    expect(patch).toHaveLength(1);
    expect(JSON.parse((patch[0][1] as RequestInit).body as string)).toEqual({ activo: false });
  });

  it('no ofrece desactivar si el producto ya está inactivo', async () => {
    const { c, html, fixture } = abrir('eliminar', vi.fn(async () => json({ error: 'con_historial' }, 409)), { ...producto, active: false });
    boton(html, 'Eliminar producto').click();
    await vi.waitFor(() => expect(c.conHistorial()).toBe(true));
    fixture.detectChanges();
    expect(Array.from(html.querySelectorAll('button')).some(b => b.textContent?.includes('Desactivar producto'))).toBe(false);
  });

  it.each([
    [403, 'sin_permiso', 'permiso'],
    [404, 'no_encontrado', 'no existe'],
    [503, 'no_disponible', 'no disponible'],
  ] as const)('muestra %s %s sin afirmar la eliminación', async (estado, codigo, texto) => {
    const { c, html, fixture, cambiado } = abrir('eliminar', vi.fn(async () => json({ error: codigo }, estado)));
    boton(html, 'Eliminar producto').click();
    await vi.waitFor(() => expect(c.error()).toContain(texto));
    fixture.detectChanges();
    expect(cambiado).not.toHaveBeenCalled();
    expect(c.conHistorial()).toBe(false);
    expect(html.textContent).not.toContain('Producto eliminado');
  });

  it('un 401 al eliminar solicita volver al acceso', async () => {
    const { html, vencida, cambiado } = abrir('eliminar', vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)));
    boton(html, 'Eliminar producto').click();
    await vi.waitFor(() => expect(vencida).toHaveBeenCalledOnce());
    expect(cambiado).not.toHaveBeenCalled();
  });
});

describe('AdminProductoAccionesComponent: activar o desactivar', () => {
  it('pide confirmación antes de desactivar y envía PATCH solo al confirmar', async () => {
    const solicitar = vi.fn(async () => json({ id: '7', activo: false }));
    const { html, cambiado } = abrir('estado', solicitar);
    expect(html.querySelector('h2')?.textContent).toBe('Desactivar producto');
    expect(html.textContent).toContain('El producto pasará a estado inactivo');
    expect(solicitar).not.toHaveBeenCalled();
    boton(html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Producto desactivado.'));
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7');
    expect(opciones.method).toBe('PATCH');
    expect(JSON.parse(opciones.body as string)).toEqual({ activo: false });
  });

  it('pide confirmación antes de activar un producto inactivo', async () => {
    const solicitar = vi.fn(async () => json({ id: '7', activo: true }));
    const { html, cambiado } = abrir('estado', solicitar, { ...producto, active: false });
    expect(html.querySelector('h2')?.textContent).toBe('Activar producto');
    boton(html, 'Confirmar y activar').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalledWith('Producto activado.'));
    expect(JSON.parse((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ activo: true });
  });

  it('cancelar no envía nada y cierra el diálogo', () => {
    const solicitar = vi.fn();
    const { html, cerrar, cambiado } = abrir('estado', solicitar);
    boton(html, 'Cancelar').click();
    expect(cerrar).toHaveBeenCalledOnce();
    expect(cambiado).not.toHaveBeenCalled();
    expect(solicitar).not.toHaveBeenCalled();
  });

  it.each([
    [403, 'sin_permiso', 'permiso'],
    [404, 'no_encontrado', 'no existe'],
    [503, 'no_disponible', 'no se confirma ningún cambio'],
  ] as const)('muestra %s %s y deja el diálogo abierto', async (estado, codigo, texto) => {
    const { c, html, cambiado, cerrar } = abrir('estado', vi.fn(async () => json({ error: codigo }, estado)));
    boton(html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(c.error()).toContain(texto));
    expect(cambiado).not.toHaveBeenCalled();
    expect(cerrar).not.toHaveBeenCalled();
    expect(c.ocupado()).toBe(false);
  });

  it('un 401 solicita volver al acceso y una respuesta que no coincide no se da por buena', async () => {
    const a = abrir('estado', vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)));
    boton(a.html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(a.vencida).toHaveBeenCalledOnce());
    const b = abrir('estado', vi.fn(async () => json({ id: '7', activo: true })));
    boton(b.html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(b.c.error()).toContain('No se pudo verificar la respuesta'));
    expect(b.cambiado).not.toHaveBeenCalled();
  });
});

describe('AdminProductoAccionesComponent: historial de precios', () => {
  it('consulta la primera página, muestra la tabla en texto plano y la paginación', async () => {
    const solicitar = vi.fn(async () => json(historial(1, 25)));
    const { c, html, fixture } = abrir('historial', solicitar);
    await vi.waitFor(() => expect(c.estadoHistorial()).toBe('listo'));
    fixture.detectChanges();
    expect((solicitar.mock.calls[0] as unknown as [string])[0]).toBe('/api/admin/productos/7/historial-precios?pagina=1&limite=20');
    expect(html.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(html.querySelector('tbody')?.textContent).toContain('12.50');
    expect(html.querySelector('tbody')?.textContent).toContain('No disponible');
    expect(html.textContent).toContain('Página 1 de 2 · 25 cambios');
    expect(html.querySelector('tbody')?.innerHTML).not.toContain('<a');
    expect(boton(html, 'Anterior').disabled).toBe(true);
    expect(boton(html, 'Siguiente').disabled).toBe(false);
  });

  it('pasa a la página siguiente y no sale del rango', async () => {
    const solicitar = vi.fn(async (url: string) => json(historial(url.includes('pagina=2') ? 2 : 1, 25)));
    const { c, html, fixture } = abrir('historial', solicitar);
    await vi.waitFor(() => expect(c.estadoHistorial()).toBe('listo'));
    fixture.detectChanges();
    boton(html, 'Siguiente').click();
    await vi.waitFor(() => expect(solicitar).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(c.historial()?.paginacion.pagina).toBe(2));
    expect((solicitar.mock.calls[1] as unknown as [string])[0]).toContain('pagina=2');
    fixture.detectChanges();
    expect(boton(html, 'Siguiente').disabled).toBe(true);
    c.cambiarPagina(3);
    c.cambiarPagina(0);
    expect(solicitar).toHaveBeenCalledTimes(2);
  });

  it('indica cuando no hay cambios de precio registrados', async () => {
    const { c, html, fixture } = abrir('historial', vi.fn(async () => json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 } })));
    await vi.waitFor(() => expect(c.estadoHistorial()).toBe('listo'));
    fixture.detectChanges();
    expect(html.textContent).toContain('Este producto no tiene cambios de precio registrados.');
    expect(html.querySelector('table')).toBeNull();
  });

  it.each([
    [403, 'sin_permiso', 'permiso'],
    [404, 'no_encontrado', 'no existe'],
    [503, 'no_disponible', 'no se confirma ningún cambio'],
  ] as const)('muestra %s %s y permite volver a consultar', async (estado, codigo, texto) => {
    let falla = true;
    const solicitar = vi.fn(async () => falla ? json({ error: codigo }, estado) : json(historial(1, 2)));
    const { c, html, fixture } = abrir('historial', solicitar);
    await vi.waitFor(() => expect(c.estadoHistorial()).toBe('error'));
    fixture.detectChanges();
    expect(c.error()).toContain(texto);
    expect(html.querySelector('table')).toBeNull();
    falla = false;
    boton(html, 'Volver a consultar el historial').click();
    await vi.waitFor(() => expect(c.estadoHistorial()).toBe('listo'));
    expect(c.historial()?.datos).toHaveLength(2);
  });

  it('un 401 solicita volver al acceso y retira el historial', async () => {
    const { c, vencida } = abrir('historial', vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)));
    await vi.waitFor(() => expect(vencida).toHaveBeenCalledOnce());
    expect(c.historial()).toBeNull();
  });

  it('una respuesta malformada no se muestra', async () => {
    const { c, html, fixture } = abrir('historial', vi.fn(async () => json({ datos: [{ fecha: 'x', precio_anterior: 1 }], paginacion: {} })));
    await vi.waitFor(() => expect(c.estadoHistorial()).toBe('error'));
    fixture.detectChanges();
    expect(c.error()).toContain('No se pudo verificar la respuesta');
    expect(html.querySelector('table')).toBeNull();
  });
});

describe('AdminProductoAccionesComponent: cierre y almacenamiento', () => {
  it('no guarda datos en almacenamiento local ni en cookies', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const { html, cambiado } = abrir('estado', vi.fn(async () => json({ id: '7', activo: false })));
    boton(html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(cambiado).toHaveBeenCalled());
    expect(guardar).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    guardar.mockRestore();
  });

  it('no cierra con Cancelar ni con Escape mientras hay una operación en curso', async () => {
    let liberar!: (r: Response) => void;
    const { c, html, cerrar } = abrir('estado', vi.fn(() => new Promise<Response>(r => { liberar = r; })));
    boton(html, 'Confirmar y desactivar').click();
    await vi.waitFor(() => expect(c.ocupado()).toBe(true));
    c.cerrarDialogo();
    const evento = new Event('cancel', { cancelable: true });
    c.alCancelar(evento);
    expect(evento.defaultPrevented).toBe(true);
    expect(cerrar).not.toHaveBeenCalled();
    liberar(json({ id: '7', activo: false }));
    await vi.waitFor(() => expect(c.ocupado()).toBe(false));
  });
});
