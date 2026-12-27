import { describe, expect, it, vi } from 'vitest';
import { AdminProductosService, ErrorProductosApi, esDescripcionValida, esNombreValido, esPrecioValido, leerImagenWebp, mensajeProductos, precioACentimos, precioDeNumero } from './admin-productos.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const producto = { id: '7', idCategoria: '1', nombre: 'Producto de prueba', descripcion: null, marca: null, presentacion: '750 ml', precio: '15.50', activo: true };
const edicion = (extra: object = {}) => ({ id: '7', cambio: true, campos: ['precio'], producto, ...extra });

describe('precios en céntimos y validaciones', () => {
  it('valida precios de texto con hasta 2 decimales y mayores que cero, sin flotantes', () => {
    for (const bueno of ['0.01', '1', '12.5', '12.50', '9999999.99']) expect(esPrecioValido(bueno)).toBe(true);
    for (const malo of ['0', '0.00', '-1', '1.234', '1,5', 'abc', '', '10000000', '1e3', ' 1']) expect(esPrecioValido(malo)).toBe(false);
    expect(precioACentimos('12.5')).toBe(1250n);
    expect(precioACentimos('0.07')).toBe(7n);
    expect(precioACentimos('12')).toBe(precioACentimos('12.00'));
    expect(precioDeNumero(12.5)).toBe('12.50');
    expect(precioDeNumero(Number.NaN)).toBe('');
  });

  it('valida nombres y descripciones', () => {
    expect(esNombreValido('Nombre', 150)).toBe(true);
    expect(esNombreValido('   ', 150)).toBe(false);
    expect(esNombreValido('a'.repeat(151), 150)).toBe(false);
    expect(esNombreValido('con\u0007control', 150)).toBe(false);
    expect(esDescripcionValida('línea\notra línea')).toBe(true);
    expect(esDescripcionValida('a'.repeat(1001))).toBe(false);
    expect(esDescripcionValida('con\u0007control')).toBe(false);
  });

  it('acepta una fotografía WEBP de hasta 500 KB y rechaza otros tipos o tamaños', async () => {
    const base64 = await leerImagenWebp(new File([new Uint8Array([1, 2, 3])], 'foto.webp', { type: 'image/webp' }));
    expect(base64).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    await expect(leerImagenWebp(new File([new Uint8Array([1])], 'foto.png', { type: 'image/png' }))).rejects.toEqual(new ErrorProductosApi(400, 'imagen_invalida'));
    await expect(leerImagenWebp(new File([new Uint8Array(500 * 1024 + 1)], 'grande.webp', { type: 'image/webp' }))).rejects.toEqual(new ErrorProductosApi(400, 'imagen_invalida'));
    await expect(leerImagenWebp(new File([], 'vacia.webp', { type: 'image/webp' }))).rejects.toEqual(new ErrorProductosApi(400, 'imagen_invalida'));
  });
});

describe('AdminProductosService.editar', () => {
  it('envía PUT con Bearer solo en cabecera y únicamente los campos indicados, recortados', async () => {
    const solicitar = vi.fn(async () => json(edicion()));
    const servicio = new AdminProductosService(() => 'token-ficticio', solicitar as typeof fetch);
    const r = await servicio.editar('7', { nombre: '  Nuevo nombre ', precio: '15.50', marca: null });
    expect(r).toEqual({ id: '7', cambio: true, campos: ['precio'], producto: { id: '7', idCategoria: '1', nombre: 'Producto de prueba', precio: '15.50', activo: true } });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7');
    expect(url).not.toContain('token-ficticio');
    expect(opciones.method).toBe('PUT');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    expect(JSON.parse(opciones.body as string)).toEqual({ nombre: 'Nuevo nombre', precio: '15.50', marca: null });
  });

  it('acepta cambio:false y rechaza respuestas de otro producto o incompletas', async () => {
    const igual = new AdminProductosService(() => 't', vi.fn(async () => json(edicion({ cambio: false, campos: [] }))) as typeof fetch);
    expect((await igual.editar('7', { nombre: 'X' })).cambio).toBe(false);
    for (const mala of [edicion({ id: '9' }), edicion({ cambio: 'si' }), edicion({ campos: [1] }), edicion({ producto: { ...producto, id: '9' } }), edicion({ producto: { ...producto, precio: 15.5 } }), {}]) {
      await expect(new AdminProductosService(() => 't', vi.fn(async () => json(mala)) as typeof fetch).editar('7', { nombre: 'X' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
  });

  it('rechaza cuerpos vacíos, campos ajenos y valores inválidos antes de llamar a la red', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminProductosService(() => 't', solicitar as unknown as typeof fetch);
    for (const cambios of [{}, { activo: true }, { precio: '0' }, { precio: '1.234' }, { nombre: ' ' }, { presentacion: 'a'.repeat(101) }, { descripcion: '' }, { idCategoria: 'x' }, { imagenBase64: 'no es base64!' }] as never[]) {
      await expect(servicio.editar('7', cambios)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    await expect(servicio.editar('x', { nombre: 'A' })).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    expect(solicitar).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'entrada_invalida', 'Revise los campos'],
    [400, 'precio_invalido', 'mayor que cero'],
    [400, 'imagen_invalida', 'WEBP'],
    [400, 'categoria_no_valida', 'categoría activa'],
    [401, 'sesion_no_valida', 'sesión'],
    [403, 'sin_permiso', 'permiso'],
    [404, 'no_encontrado', 'no existe'],
    [409, 'ya_existe', 'otro producto con ese nombre'],
    [409, 'conflicto', 'cambió'],
    [503, 'no_disponible', 'no se confirma ningún cambio'],
  ] as const)('conserva %s %s y lo traduce al español', async (estado, codigo, texto) => {
    const servicio = new AdminProductosService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    const error = await servicio.editar('7', { nombre: 'X' }).catch((e: unknown) => e);
    expect(error).toEqual(new ErrorProductosApi(estado, codigo));
    expect(mensajeProductos(error)).toContain(texto);
  });

  it('un 413 por fotografía grande y un fallo de red dan mensajes seguros', async () => {
    expect(mensajeProductos(new ErrorProductosApi(413, 'no_disponible'))).toContain('500 KB');
    expect(mensajeProductos(new Error('red'))).toContain('No se pudo conectar');
  });
});

describe('AdminProductosService.eliminar y cambiarEstado', () => {
  it('eliminar envía DELETE y acepta 204 o 200 con eliminado:true', async () => {
    const solicitar = vi.fn(async () => new Response(null, { status: 204 }));
    await new AdminProductosService(() => 'token-ficticio', solicitar as typeof fetch).eliminar('7');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7');
    expect(opciones.method).toBe('DELETE');
    expect(opciones.body).toBeUndefined();
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio' });
    await expect(new AdminProductosService(() => 't', vi.fn(async () => json({ id: '7', eliminado: true })) as typeof fetch).eliminar('7')).resolves.toBeUndefined();
    for (const mala of [{ id: '9', eliminado: true }, { id: '7', eliminado: false }]) {
      await expect(new AdminProductosService(() => 't', vi.fn(async () => json(mala)) as typeof fetch).eliminar('7')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
    await expect(new AdminProductosService(() => 't', vi.fn() as unknown as typeof fetch).eliminar('x')).rejects.toMatchObject({ codigo: 'entrada_invalida' });
  });

  it.each([[409, 'con_historial', 'tiene historial'], [404, 'no_encontrado', 'no existe'], [403, 'sin_permiso', 'permiso'], [503, 'no_disponible', 'no disponible']] as const)('eliminar conserva %s %s', async (estado, codigo, texto) => {
    const servicio = new AdminProductosService(() => 't', vi.fn(async () => json({ error: codigo, detalle: 'desactívelo con PATCH' }, estado)) as typeof fetch);
    const error = await servicio.eliminar('7').catch((e: unknown) => e);
    expect(error).toEqual(new ErrorProductosApi(estado, codigo));
    expect(mensajeProductos(error)).toContain(texto);
    expect(mensajeProductos(error)).not.toContain('PATCH');
  });

  it('cambiarEstado usa el PATCH existente con {activo} y valida la respuesta', async () => {
    const solicitar = vi.fn(async () => json({ id: '7', activo: false }));
    const servicio = new AdminProductosService(() => 't', solicitar as typeof fetch);
    expect(await servicio.cambiarEstado('7', false)).toBe(false);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7');
    expect(opciones.method).toBe('PATCH');
    expect(JSON.parse(opciones.body as string)).toEqual({ activo: false });
    await expect(servicio.cambiarEstado('7', true)).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    await expect(servicio.cambiarEstado('x', true)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    await expect(servicio.cambiarEstado('7', 'si' as never)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
  });
});

describe('AdminProductosService.historialPrecios', () => {
  const pagina = { datos: [{ fecha: '2026-12-20T15:00:00.000Z', precio_anterior: '10.00', precio_nuevo: '12.50', id_usuario: '2' }, { fecha: '2026-12-19T15:00:00.000Z', precio_anterior: null, precio_nuevo: '10.00', id_usuario: null }], paginacion: { pagina: 2, limite: 20, total: 22 } };

  it('consulta con pagina y limite, con Bearer en cabecera, y proyecta solo los campos permitidos', async () => {
    const solicitar = vi.fn(async () => json({ ...pagina, datos: pagina.datos.map(d => ({ ...d, correo: 'no-exponer' })) }));
    const servicio = new AdminProductosService(() => 'token-ficticio', solicitar as typeof fetch);
    const r = await servicio.historialPrecios('7', 2);
    expect(r.paginacion).toEqual({ pagina: 2, limite: 20, total: 22 });
    expect(r.datos[0]).toEqual(pagina.datos[0]);
    expect(JSON.stringify(r)).not.toContain('no-exponer');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7/historial-precios?pagina=2&limite=20');
    expect(url).not.toContain('token-ficticio');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio' } });
  });

  it('rechaza parámetros inválidos y respuestas malformadas', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminProductosService(() => 't', solicitar as unknown as typeof fetch);
    for (const [id, p, l] of [['x', 1, 20], ['7', 0, 20], ['7', 1, 51], ['7', 1.5, 20]] as const) {
      await expect(servicio.historialPrecios(id, p, l)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
    for (const mala of [{ ...pagina, datos: [{ ...pagina.datos[0], precio_nuevo: 12.5 }] }, { ...pagina, datos: [{ ...pagina.datos[0], id_usuario: 'x' }] }, { ...pagina, paginacion: { pagina: 1, limite: 20 } }, { datos: 'no' }]) {
      await expect(new AdminProductosService(() => 't', vi.fn(async () => json(mala)) as typeof fetch).historialPrecios('7', 1)).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
  });

  it.each([[401, 'sesion_no_valida'], [403, 'sin_permiso'], [404, 'no_encontrado'], [503, 'no_disponible']] as const)('conserva %s %s', async (estado, codigo) => {
    const servicio = new AdminProductosService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    await expect(servicio.historialPrecios('7', 1)).rejects.toEqual(new ErrorProductosApi(estado, codigo));
  });
});

describe('AdminProductosService: destacados', () => {
  it('consulta y guarda ids ordenados sin parámetros ajenos, con Bearer y sin caché', async () => {
    const solicitar = vi.fn(async (_ruta: string, opciones: RequestInit) => json({ ids: opciones.method === 'GET' ? ['2', '1'] : ['2', '1', '3'] }));
    const servicio = new AdminProductosService(() => 'token-ficticio', solicitar as typeof fetch);
    expect(await servicio.obtenerDestacados()).toEqual(['2', '1']);
    expect(await servicio.guardarDestacados(['2', '1', '3'])).toEqual(['2', '1', '3']);
    expect(solicitar.mock.calls.map(([ruta]) => ruta)).toEqual(['/api/admin/productos-destacados', '/api/admin/productos-destacados']);
    expect(solicitar.mock.calls[0][1]).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio' } });
    expect(solicitar.mock.calls[1][1]).toMatchObject({ method: 'PUT', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio', 'Content-Type': 'application/json' } });
    expect(JSON.parse(solicitar.mock.calls[1][1].body as string)).toEqual({ ids: ['2', '1', '3'] });
  });

  it('valida ids antes de enviar y rechaza respuestas ambiguas sin confirmar cambios', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminProductosService(() => 't', solicitar as unknown as typeof fetch);
    for (const ids of [['1', '1'], ['0'], ['x'], Array.from({ length: 9 }, (_, i) => String(i + 1))]) {
      await expect(servicio.guardarDestacados(ids)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
    for (const respuesta of [{ ids: ['1', '1'] }, { ids: ['x'] }, { ids: Array.from({ length: 9 }, (_, i) => String(i + 1)) }, {}, { ids: ['2', '1'] }]) {
      await expect(new AdminProductosService(() => 't', vi.fn(async () => json(respuesta)) as typeof fetch).guardarDestacados(['1', '2'])).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
    await expect(new AdminProductosService(() => 't', vi.fn(async () => json({ ids: 'no' })) as typeof fetch).obtenerDestacados()).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it.each([[401, 'sesion_no_valida'], [403, 'sin_permiso'], [404, 'no_encontrado'], [503, 'no_disponible']] as const)('conserva errores %s %s de GET y PUT', async (estado, codigo) => {
    const servicio = new AdminProductosService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    await expect(servicio.obtenerDestacados()).rejects.toEqual(new ErrorProductosApi(estado, codigo));
    await expect(servicio.guardarDestacados(['1'])).rejects.toEqual(new ErrorProductosApi(estado, codigo));
  });
});
