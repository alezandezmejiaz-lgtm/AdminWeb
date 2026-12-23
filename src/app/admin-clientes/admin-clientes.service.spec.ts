import { describe, expect, it, vi } from 'vitest';
import { AdminClientesService, ErrorClientesApi, mensajeClientes } from './admin-clientes.service';

const cliente = { id_usuario: '7', nombre_completo: 'Persona ficticia', estado: 'activo', fecha_registro: '2026-12-20T15:00:00Z', numero_pedidos: 2 };
const pedido = { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'entregado', modalidad_entrega: 'retiro', fecha_pedido: '2026-12-22T15:00:00Z', total: '14.50' };
const detalle = { ...cliente, actualizado_en: '2026-12-23T15:00:00Z', monto_total_pedidos: '14.50', direcciones: [{ id_direccion: '1', direccion: 'Dirección ficticia', referencia: null, principal: true, tiene_ubicacion: false }], pedidos_recientes: [pedido] };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });

describe('AdminClientesService', () => {
  it('lista filtros y paginación con Bearer solo en cabecera; no infiere correo ni teléfono ausentes', async () => {
    const solicitar = vi.fn(async () => json({ clientes: [{ ...cliente, fecha_nacimiento: 'dato-omitido' }], pagina: 2, limite: 20, total: 22 }));
    const servicio = new AdminClientesService(() => 'ficticio', solicitar as typeof fetch);
    const pagina = await servicio.listar({ q: 'Persona ficticia', estado: 'activo', pagina: 2, limite: 20 });
    expect(pagina.clientes[0]).not.toHaveProperty('correo');
    expect(pagina.clientes[0]).not.toHaveProperty('telefono');
    expect(pagina.clientes[0]).not.toHaveProperty('fecha_nacimiento');
    const [ruta, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/clientes?pagina=2&limite=20&estado=activo&q=Persona+ficticia');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer ficticio', 'Cache-Control': 'no-store' });
    expect(opciones.cache).toBe('no-store');
    expect(opciones.body).toBeUndefined();
    expect(ruta).not.toContain('ficticio');
  });

  it('consulta detalle e historial paginado de la misma cuenta; conserva contacto solo si viene autorizado', async () => {
    const solicitar = vi.fn(async (url: string) => json(url.includes('/pedidos?') ? { id_usuario: '7', pedidos: [pedido], pagina: 2, limite: 20, total: 21 } : { ...detalle, correo: 'ficticio@example.test', telefono: '0990000000', fecha_nacimiento: 'omitido' }));
    const servicio = new AdminClientesService(() => 'ficticio', solicitar as typeof fetch);
    const resultado = await servicio.detalle('7');
    expect(resultado).toMatchObject({ correo: 'ficticio@example.test', telefono: '0990000000', monto_total_pedidos: '14.50' });
    expect(resultado).not.toHaveProperty('fecha_nacimiento');
    expect((await servicio.pedidos('7', 2)).pedidos[0].codigo).toBe('PED-FICTICIO');
    expect(solicitar.mock.calls.map(([ruta]) => ruta)).toEqual(['/api/admin/clientes/7', '/api/admin/clientes/7/pedidos?pagina=2&limite=20']);
  });

  it('envía PATCH cerrado y acepta cambio:false; rechaza extras antes de enviar', async () => {
    const solicitar = vi.fn(async () => json({ id_usuario: '7', cambio: false, campos: [] }));
    const servicio = new AdminClientesService(() => 'ficticio', solicitar as typeof fetch);
    expect(await servicio.actualizar('7', { nombre_completo: 'Nombre cambiado' })).toEqual({ id_usuario: '7', cambio: false, campos: [] });
    const [, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(opciones.method).toBe('PATCH');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer ficticio', 'Content-Type': 'application/json' });
    expect(JSON.parse(opciones.body as string)).toEqual({ nombre_completo: 'Nombre cambiado' });
    await expect(servicio.actualizar('7', {})).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    await expect(servicio.actualizar('7', { correo: 'no' } as never)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    expect(solicitar).toHaveBeenCalledTimes(1);
  });

  it('rechaza detalle ajeno, historial ajeno y respuesta malformada sin mostrar éxito', async () => {
    const servicio = new AdminClientesService(() => 'ficticio', vi.fn(async (url: string) => json(url.includes('pedidos') ? { id_usuario: '8', pedidos: [], pagina: 1, limite: 20, total: 0 } : { ...detalle, id_usuario: '8' })) as typeof fetch);
    await expect(servicio.detalle('7')).rejects.toEqual(new ErrorClientesApi(503, 'respuesta_invalida'));
    await expect(servicio.pedidos('7', 1)).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    const defectuoso = new AdminClientesService(() => 'ficticio', vi.fn(async () => json({ id_usuario: '7', cambio: true, campos: ['estado'] })) as typeof fetch);
    await expect(defectuoso.actualizar('7', { telefono: '0990000000' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('informa 401, 403, 404, 409 y 503 conforme al código del servidor', async () => {
    for (const [estado, codigo, texto] of [[401, 'sesion_no_valida', 'sesión'], [403, 'sin_permiso', 'permiso'], [404, 'no_encontrado', 'no encontrado'], [409, 'conflicto', 'cambió'], [503, 'no_disponible', 'Consulte el detalle']] as const) {
      const servicio = new AdminClientesService(() => 'ficticio', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      await expect(servicio.actualizar('7', { telefono: '0990000000' })).rejects.toEqual(new ErrorClientesApi(estado, codigo));
      expect(mensajeClientes(new ErrorClientesApi(estado, codigo))).toContain(texto);
    }
  });
});
