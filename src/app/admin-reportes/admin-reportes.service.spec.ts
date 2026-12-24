import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminReportesService, ErrorReportesApi, mesActualEcuador, periodoValido } from './admin-reportes.service';

const periodo = { desde: '2026-12-01', hasta: '2027-01-01' };
const cabecera = { periodo, zona: 'America/Guayaquil', actualizado_en: '2026-12-23T19:00:00.000Z' };
const recientes = [{ id_pedido: '12', codigo: 'PED-12', estado: 'confirmado', fecha_pedido: cabecera.actualizado_en, total: '17.50' }];
const dashboard = { ...cabecera, productos_registrados: 8, pedidos_recibidos: 1, pedidos_operativos: 1, pedidos_pendientes: 2, existencias_bajas: { agotados: 1, bajo_minimo: 2 }, pedidos_recientes: recientes };
const estados = ['pendiente', 'confirmado', 'en_preparacion', 'preparado', 'entregado', 'cancelado'].map((estado, i) => ({ estado, cantidad: i === 5 ? 2 : 0 }));
const inventario = { datos: [{ id_producto: '9', nombre: 'Producto ficticio', activo: true, stock_actual: 0, stock_minimo: 3, estado: 'agotado' }], paginacion: { pagina: 2, limite: 20, total: 22 }, zona: cabecera.zona, actualizado_en: cabecera.actualizado_en };
const movimientos = { ...cabecera, datos: [{ id_movimiento: '31', id_producto: '9', nombre: 'Producto ficticio', tipo: 'reversion', cantidad_cambio: 2, fecha: cabecera.actualizado_en, referencia_tipo: 'pedido', referencia_id: '12' }], paginacion: { pagina: 1, limite: 20, total: 1 } };
const json = (valor: object, status = 200) => new Response(JSON.stringify(valor), { status });
afterEach(() => vi.restoreAllMocks());

describe('AdminReportesService con dobles HTTP', () => {
  it('calcula el mes ecuatoriano cruzando año y valida fechas reales y límite de 366 días', () => {
    expect(mesActualEcuador(new Date('2027-01-01T03:00:00Z'))).toEqual(periodo);
    expect(periodoValido(periodo)).toBe(true);
    expect(periodoValido({ desde: '2026-02-30', hasta: periodo.hasta })).toBe(false);
    expect(periodoValido({ desde: periodo.hasta, hasta: periodo.desde })).toBe(false);
    expect(periodoValido({ desde: '2025-01-01', hasta: '2027-01-01' })).toBe(false);
  });
  it('usa solo cuatro GET autorizados con Bearer, sin cuerpo y sin caché; proyecta únicamente datos permitidos', async () => {
    const solicitar = vi.fn(async (url: string) => json(url.includes('/dashboard?') ? { ...dashboard, correo: 'no-exponer' } : url.includes('/pedidos-por-estado?') ? { ...cabecera, datos: estados, total: 2 } : url.includes('/inventario?') ? inventario : movimientos));
    const servicio = new AdminReportesService(() => 'ficticio', solicitar as typeof fetch);
    expect((await servicio.dashboard(periodo)).pedidos_recientes[0].total).toBe('17.50');
    expect((await servicio.pedidosPorEstado(periodo)).datos.at(-1)).toEqual({ estado: 'cancelado', cantidad: 2 });
    expect((await servicio.inventario({ estado: 'agotado', producto: '9', pagina: 2, limite: 20 })).datos[0].activo).toBe(true);
    expect((await servicio.movimientos({ ...periodo, tipo: 'reversion', producto: '9', pagina: 1, limite: 20 })).datos[0].cantidad_cambio).toBe(2);
    const llamadas = solicitar.mock.calls as unknown as [string, RequestInit][];
    expect(llamadas.map(([url]) => url)).toEqual([
      '/api/admin/reportes/dashboard?desde=2026-12-01&hasta=2027-01-01',
      '/api/admin/reportes/pedidos-por-estado?desde=2026-12-01&hasta=2027-01-01',
      '/api/admin/reportes/inventario?pagina=2&limite=20&producto=9&estado=agotado',
      '/api/admin/reportes/movimientos?desde=2026-12-01&hasta=2027-01-01&pagina=1&limite=20&producto=9&tipo=reversion',
    ]);
    for (const [, opciones] of llamadas) {
      expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ficticio', 'Cache-Control': 'no-store' } });
      expect(opciones.body).toBeUndefined();
    }
    expect(JSON.stringify(await servicio.dashboard(periodo))).not.toContain('correo');
  });
  it('rechaza filtros inválidos antes del transporte y respuestas que alteran estado o período', async () => {
    const solicitar = vi.fn(async () => json({ ...dashboard, periodo: { desde: '2026-01-01', hasta: periodo.hasta } }));
    const servicio = new AdminReportesService(() => 'ficticio', solicitar as typeof fetch);
    await expect(servicio.inventario({ producto: '9 OR 1=1', pagina: 1, limite: 20 })).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    await expect(servicio.movimientos({ ...periodo, tipo: 'anulado' as never, pagina: 1, limite: 20 })).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    expect(solicitar).not.toHaveBeenCalled();
    await expect(servicio.dashboard(periodo)).rejects.toEqual(new ErrorReportesApi(503, 'respuesta_invalida'));
    const inconsistente = new AdminReportesService(() => 'ficticio', vi.fn(async () => json({ ...cabecera, datos: estados, total: 3 })) as typeof fetch);
    await expect(inconsistente.pedidosPorEstado(periodo)).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });
  it.each([[400, 'entrada_invalida'], [401, 'sesion_no_valida'], [403, 'sin_permiso'], [503, 'no_disponible']] as const)('propaga %s sin presentar datos de una respuesta de error', async (estado, codigo) => {
    const servicio = new AdminReportesService(() => 'ficticio', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    await expect(servicio.dashboard(periodo)).rejects.toEqual(new ErrorReportesApi(estado, codigo));
  });
});
