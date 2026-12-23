import { describe, expect, it, vi } from 'vitest';
import { AdminInventarioService, ErrorInventarioApi, mensajeInventario } from './admin-inventario.service';

const json = (datos: object, status = 200) => new Response(JSON.stringify(datos), { status });
const existencia = { id_producto: '3', nombre: 'Producto ficticio', stock_actual: 4, stock_minimo: 5, estado: 'bajo_minimo' };

describe('AdminInventarioService', () => {
  it('consulta existencias y movimientos paginados sin caché y con Bearer solo en cabecera', async () => {
    const solicitar = vi.fn(async (ruta: string) => json(ruta.includes('movimientos') ? { id_producto: '3', movimientos: [{ id_movimiento: '12', tipo: 'venta', cantidad_cambio: -1, motivo: null, referencia_tipo: 'pedido', referencia_id: '9', fecha: '2026-12-23T12:00:00Z', id_usuario: null }], pagina: 1, limite: 20, total: 1 } : { existencias: [existencia], pagina: 2, limite: 20, total: 21 }));
    const servicio = new AdminInventarioService(() => 'ficticio', solicitar as typeof fetch);
    expect((await servicio.listar({ pagina: 2, limite: 20, estado: 'bajo_minimo', q: 'Ficticio' })).existencias[0].estado).toBe('bajo_minimo');
    expect((await servicio.movimientos('3', 1)).movimientos[0].tipo).toBe('venta');
    const [ruta, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/inventario?pagina=2&limite=20&estado=bajo_minimo&q=Ficticio');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer ficticio', 'Cache-Control': 'no-store' });
    expect(opciones.cache).toBe('no-store');
    expect(ruta).not.toContain('ficticio');
    expect(solicitar.mock.calls[1][0]).toBe('/api/admin/inventario/3/movimientos?pagina=1&limite=20');
  });

  it('envía solo campos manuales cerrados y respeta signo, rutas y método del mínimo', async () => {
    const solicitar = vi.fn(async (ruta: string) => json(ruta.endsWith('/minimo') ? { id_producto: '3', stock_minimo: 2, stock_actual: 4, estado: 'disponible', cambio: true, alerta: false } : { id_movimiento: '13', id_producto: '3', tipo: ruta.endsWith('/entradas') ? 'entrada' : ruta.endsWith('/salidas') ? 'salida' : 'ajuste', cantidad_cambio: -2, stock_anterior: 6, stock_actual: 4, stock_minimo: 5, estado: 'bajo_minimo', repetida: false }, ruta.endsWith('/minimo') ? 200 : 201));
    const servicio = new AdminInventarioService(() => 'ficticio', solicitar as typeof fetch);
    await servicio.entrada('3', 2);
    await servicio.salida('3', 2, 'Deterioro');
    await servicio.ajuste('3', -2, 'Conteo físico');
    await servicio.minimo('3', 2);
    const peticiones = solicitar.mock.calls as unknown as [string, RequestInit][];
    expect(peticiones.map(([ruta]) => ruta)).toEqual(['/api/admin/inventario/3/entradas', '/api/admin/inventario/3/salidas', '/api/admin/inventario/3/ajustes', '/api/admin/inventario/3/minimo']);
    expect(peticiones.map(([, opciones]) => JSON.parse(opciones.body as string))).toEqual([{ cantidad: 2 }, { cantidad: 2, motivo: 'Deterioro' }, { cambio: -2, motivo: 'Conteo físico' }, { stock_minimo: 2 }]);
    expect(peticiones.map(([, opciones]) => opciones.method)).toEqual(['POST', 'POST', 'POST', 'PUT']);
  });

  it('rechaza respuestas inválidas y traduce 403, 409 y 503 sin afirmar éxito', async () => {
    const invalido = new AdminInventarioService(() => 'ficticio', vi.fn(async () => json({ id_movimiento: '3', tipo: 'venta', id_producto: '3' }, 201)) as typeof fetch);
    await expect(invalido.entrada('3', 1)).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    for (const [estado, codigo, texto] of [[403, 'sin_permiso', 'permiso'], [409, 'stock_insuficiente', 'existencias suficientes'], [409, 'stock_maximo_excedido', 'máximo'], [503, 'conflicto_concurrencia', 'historial'], [503, 'no_disponible', 'historial']] as const) {
      const servicio = new AdminInventarioService(() => 'ficticio', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      await expect(servicio.salida('3', 1)).rejects.toEqual(new ErrorInventarioApi(estado, codigo));
      expect(mensajeInventario(new ErrorInventarioApi(estado, codigo))).toContain(texto);
    }
  });
});
