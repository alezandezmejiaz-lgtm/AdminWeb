import { describe, expect, it, vi } from 'vitest';
import { AdminCategoriasService, ErrorCategoriasApi, descripcionCategoriaValida, mensajeCategorias, nombreCategoriaValido } from './admin-categorias.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const categoria = { id: '7', nombre: 'Cervezas', descripcion: null, activo: true };
const respuesta = (cambio = true) => ({ cambio, categoria });

describe('AdminCategoriasService', () => {
  it('envía solo los cambios en PATCH con sesión, sin caché ni credenciales en URL', async () => {
    const solicitar = vi.fn(async () => json(respuesta()));
    const servicio = new AdminCategoriasService(() => 'ficticio', solicitar as typeof fetch);
    expect(await servicio.editar('7', { nombre: '  Cervezas  ', descripcion: null })).toEqual(respuesta());
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/categorias/7');
    expect(opciones.method).toBe('PATCH');
    expect(opciones.cache).toBe('no-store');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer ficticio', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    expect(JSON.parse(opciones.body as string)).toEqual({ nombre: 'Cervezas', descripcion: null });
    expect(url).not.toContain('ficticio');
    expect((await servicio.editar('7', { activo: false })).cambio).toBe(true);
    expect(JSON.parse((solicitar.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({ activo: false });
    expect((await new AdminCategoriasService(() => 't', vi.fn(async () => json(respuesta(false))) as typeof fetch).editar('7', { nombre: 'Cervezas' })).cambio).toBe(false);
  });

  it('rechaza cuerpo vacío, propiedades ajenas, ids y tipos inválidos antes de enviar', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminCategoriasService(() => 't', solicitar as unknown as typeof fetch);
    for (const cambios of [{}, { stock: 1 }, { nombre: ' ' }, { nombre: 'x'.repeat(101) }, { nombre: 'x\u0007' }, { descripcion: 'x\u0000' }, { descripcion: 'ñ'.repeat(33000) }, { activo: 'true' }, { activo: undefined }] as never[]) {
      await expect(servicio.editar('7', cambios)).rejects.toMatchObject({ estado: 400, codigo: 'entrada_invalida' });
    }
    await expect(servicio.editar('x', { nombre: 'Cervezas' })).rejects.toMatchObject({ estado: 400 });
    await expect(servicio.eliminar('x')).rejects.toMatchObject({ estado: 400 });
    expect(solicitar).not.toHaveBeenCalled();
    expect(nombreCategoriaValido('Cervezas')).toBe(true);
    expect(descripcionCategoriaValida('Línea\nnueva')).toBe(true);
  });

  it.each([
    [409, 'nombre_duplicado', 'Ya existe'], [403, 'sin_permiso', 'No tiene permiso'],
    [404, 'no_encontrado', 'no existe'], [503, 'no_disponible', 'Servicio no disponible'],
    [401, 'sesion_no_valida', 'La sesión terminó'],
  ] as const)('expone %i %s con aviso en español', async (estado, codigo, mensaje) => {
    const servicio = new AdminCategoriasService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    await expect(servicio.editar('7', { nombre: 'Nuevo' })).rejects.toMatchObject({ estado, codigo });
    expect(mensajeCategorias(new ErrorCategoriasApi(estado, codigo))).toContain(mensaje);
  });

  it('valida la respuesta de actualización y eliminación; no confirma respuestas desconocidas', async () => {
    for (const dato of [{ cambio: true, categoria: { ...categoria, id: '8' } }, { cambio: 'sí', categoria }, { cambio: true, categoria: { ...categoria, activo: 1 } }, {}]) {
      await expect(new AdminCategoriasService(() => 't', vi.fn(async () => json(dato)) as typeof fetch).editar('7', { nombre: 'Nuevo' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
    const solicitar = vi.fn(async () => json({ eliminada: true }));
    await new AdminCategoriasService(() => 't', solicitar as typeof fetch).eliminar('7');
    expect((solicitar.mock.calls[0] as unknown as [string, RequestInit])[0]).toBe('/api/admin/categorias/7');
    expect((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('DELETE');
    await expect(new AdminCategoriasService(() => 't', vi.fn(async () => json({ eliminada: false })) as typeof fetch).eliminar('7')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('comunica bloqueo por productos y fallas de red sin afirmar cambios', async () => {
    const bloqueado = new AdminCategoriasService(() => 't', vi.fn(async () => json({ error: 'con_productos' }, 409)) as typeof fetch);
    await expect(bloqueado.eliminar('7')).rejects.toMatchObject({ estado: 409, codigo: 'con_productos' });
    expect(mensajeCategorias(new ErrorCategoriasApi(409, 'con_productos'))).toContain('desactivarla');
    expect(mensajeCategorias(new Error('red'))).toContain('No se pudo conectar');
  });
});
