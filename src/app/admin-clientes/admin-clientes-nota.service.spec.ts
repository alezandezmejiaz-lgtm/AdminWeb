import { describe, expect, it, vi } from 'vitest';
import { AdminClientesService, ErrorClientesApi, esNotaValida, mensajeClientes } from './admin-clientes.service';

const cliente = { id_usuario: '7', nombre_completo: 'Persona ficticia', estado: 'activo', fecha_registro: '2026-12-20T15:00:00Z', numero_pedidos: 2 };
const pedido = { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'entregado', modalidad_entrega: 'retiro', fecha_pedido: '2026-12-22T15:00:00Z', total: '14.50' };
const detalle = { ...cliente, actualizado_en: '2026-12-23T15:00:00Z', monto_total_pedidos: '14.50', direcciones: [], pedidos_recientes: [pedido] };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });

describe('AdminClientesService: nota administrativa y compras', () => {
  it('el detalle conserva nota_administrativa solo si el servidor la entrega', async () => {
    const con = new AdminClientesService(() => 't', vi.fn(async () => json({ ...detalle, nota_administrativa: 'Nota interna' })) as typeof fetch);
    expect((await con.detalle('7')).nota_administrativa).toBe('Nota interna');
    const nula = new AdminClientesService(() => 't', vi.fn(async () => json({ ...detalle, nota_administrativa: null })) as typeof fetch);
    expect((await nula.detalle('7')).nota_administrativa).toBeNull();
    const sin = await new AdminClientesService(() => 't', vi.fn(async () => json(detalle)) as typeof fetch).detalle('7');
    expect(sin).not.toHaveProperty('nota_administrativa');
    expect(sin).not.toHaveProperty('nota_administrativa_disponible');
  });

  it('el detalle conserva nota_administrativa_disponible:false y rechaza valores incoherentes', async () => {
    const no = await new AdminClientesService(() => 't', vi.fn(async () => json({ ...detalle, nota_administrativa_disponible: false })) as typeof fetch).detalle('7');
    expect(no.nota_administrativa_disponible).toBe(false);
    for (const malo of [{ nota_administrativa: 5 }, { nota_administrativa_disponible: true }, { nota_administrativa: { texto: 'x' } }]) {
      const servicio = new AdminClientesService(() => 't', vi.fn(async () => json({ ...detalle, ...malo })) as typeof fetch);
      await expect(servicio.detalle('7')).rejects.toEqual(new ErrorClientesApi(503, 'respuesta_invalida'));
    }
  });

  it('guardarNota envía PUT cerrado {nota} recortado con Bearer en cabecera y valida la respuesta', async () => {
    const solicitar = vi.fn(async () => json({ id_usuario: '7', cambio: true, longitud: 22 }));
    const servicio = new AdminClientesService(() => 'token-ficticio', solicitar as typeof fetch);
    expect(await servicio.guardarNota('7', '  Nota interna\ncon salto  ')).toEqual({ id_usuario: '7', cambio: true, longitud: 22 });
    const [, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(opciones.body as string)).toEqual({ nota: 'Nota interna\ncon salto' });
  });

  it('guardarNota usa la ruta correcta y el método PUT', async () => {
    const solicitar = vi.fn(async () => json({ id_usuario: '7', cambio: false, longitud: 4 }));
    const servicio = new AdminClientesService(() => 'token-ficticio', solicitar as typeof fetch);
    const r = await servicio.guardarNota('7', 'Nota');
    expect(r.cambio).toBe(false);
    const [ruta, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/clientes/7/nota');
    expect(ruta).not.toContain('token-ficticio');
    expect(opciones.method).toBe('PUT');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    expect(JSON.parse(opciones.body as string)).toEqual({ nota: 'Nota' });
  });

  it('guardarNota con texto vacío borra la nota enviando nota vacía', async () => {
    const solicitar = vi.fn(async () => json({ id_usuario: '7', cambio: true, longitud: 0 }));
    const servicio = new AdminClientesService(() => 't', solicitar as typeof fetch);
    expect(await servicio.guardarNota('7', '   ')).toEqual({ id_usuario: '7', cambio: true, longitud: 0 });
    expect(JSON.parse((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ nota: '' });
  });

  it('rechaza notas inválidas, identificador inválido y respuestas incoherentes', async () => {
    const solicitar = vi.fn(async () => json({ id_usuario: '8', cambio: true, longitud: 4 }));
    const servicio = new AdminClientesService(() => 't', solicitar as typeof fetch);
    for (const [id, nota] of [['x', 'Nota'], ['7', 'a'.repeat(1001)], ['7', 'con\u0007control'], ['7', 'con\ttab']] as const) {
      await expect(servicio.guardarNota(id, nota)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
    await expect(servicio.guardarNota('7', 'Nota')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    for (const mala of [{ id_usuario: '7', cambio: 'si', longitud: 4 }, { id_usuario: '7', cambio: true, longitud: 9 }, { id_usuario: '7', cambio: true }]) {
      const s = new AdminClientesService(() => 't', vi.fn(async () => json(mala)) as typeof fetch);
      await expect(s.guardarNota('7', 'Nota')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
    expect(esNotaValida('a'.repeat(1000))).toBe(true);
    expect(esNotaValida('línea\notra línea')).toBe(true);
  });

  it.each([[400, 'entrada_invalida', 'nota'], [401, 'sesion_no_valida', 'sesión'], [403, 'sin_permiso', 'permiso'], [404, 'no_encontrado', 'no encontrado'], [503, 'no_disponible', 'no se confirma']] as const)('PUT de nota %s %s conserva el código y lo traduce', async (estado, codigo, texto) => {
    const servicio = new AdminClientesService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    const error = await servicio.guardarNota('7', 'Nota').catch((e: unknown) => e);
    expect(error).toEqual(new ErrorClientesApi(estado, codigo));
    expect(mensajeClientes(error)).toContain(texto);
  });

  it('el historial solo admite pedidos entregados y no pide otros estados', async () => {
    const solicitar = vi.fn(async (_ruta: string) => json({ id_usuario: '7', pedidos: [pedido], pagina: 1, limite: 20, total: 1 }));
    const servicio = new AdminClientesService(() => 't', solicitar as typeof fetch);
    for (const estado of ['pendiente', 'confirmado', 'en_preparacion', 'preparado', 'cancelado'] as const) {
      await expect(servicio.pedidos('7', 1, 20, estado)).rejects.toEqual(new ErrorClientesApi(400, 'entrada_invalida'));
    }
    expect(solicitar).not.toHaveBeenCalled();
    await servicio.pedidos('7', 1, 20, 'entregado');
    await servicio.pedidos('7', 1);
    expect(solicitar.mock.calls.map(([ruta]) => ruta)).toEqual(['/api/admin/clientes/7/pedidos?pagina=1&limite=20&estado=entregado', '/api/admin/clientes/7/pedidos?pagina=1&limite=20']);
  });
});
