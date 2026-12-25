import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminReportesService, ErrorReportesApi, descargarArchivo, mensajeExportacion, nombreArchivoDescarga, sumarImportes } from './admin-reportes.service';

const periodo = { desde: '2026-12-01', hasta: '2027-01-01' };
const cabecera = { periodo, zona: 'America/Guayaquil', actualizado_en: '2026-12-23T19:00:00.000Z' };
const agregado = { cantidad_ventas: 2, total_vendido: '17.50', base: '15.22', iva: '2.28', base_valorada: '15.22', costo: '8.00', utilidad_bruta: '7.22', lineas_sin_costo: 1, lineas_sin_iva: 0 };
const ventas = { ...cabecera, agrupacion: 'dia', datos: [{ periodo: '2026-12-05', ...agregado }], totales: agregado, por_canal: [{ canal: 'local', ...agregado }, { canal: 'digital', ...agregado, total_vendido: '0.00' }], por_metodo_pago: [{ metodo: 'efectivo', ...agregado }, { metodo: 'banca_movil', ...agregado }] };
const fila = { unidades: 3, base: '10.00', costo: '4.00', utilidad_bruta: '6.00', utilidad_por_unidad: '2.00', lineas_sin_costo: 0, lineas_sin_iva: 1 };
const json = (valor: object, status = 200) => new Response(JSON.stringify(valor), { status });
afterEach(() => vi.restoreAllMocks());

function servicio(respuesta: () => Response | Promise<Response>) {
  const solicitar = vi.fn(async () => respuesta());
  return { solicitar, servicio: new AdminReportesService(() => 'token-ficticio', solicitar as unknown as typeof fetch) };
}

describe('AdminReportesService: reportes financieros', () => {
  it('consulta ventas con agrupación, Bearer en cabecera y proyecta solo campos conocidos', async () => {
    const { solicitar, servicio: s } = servicio(() => json({ ...ventas, correo: 'no-exponer' }));
    const r = await s.ventas({ ...periodo, agrupacion: 'dia' });
    expect(r.totales.utilidad_bruta).toBe('7.22');
    expect(r.por_canal.map(c => c.canal)).toEqual(['local', 'digital']);
    expect(JSON.stringify(r)).not.toContain('correo');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/reportes/ventas?desde=2026-12-01&hasta=2027-01-01&agrupacion=dia');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio' } });
    expect(url).not.toContain('token-ficticio');
  });

  it('rechaza importes como número y agrupaciones o límites inválidos antes de la red', async () => {
    const { solicitar, servicio: s } = servicio(() => json({ ...ventas, totales: { ...agregado, total_vendido: 17.5 } }));
    await expect(s.ventas({ ...periodo, agrupacion: 'dia' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    await expect(s.ventas({ ...periodo, agrupacion: 'anio' as never })).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    await expect(s.productosVendidos({ ...periodo, orden: 'mas', limite: 51 })).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    await expect(s.utilidades({ ...periodo, agrupacion: 'mes', limite: 0 })).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    await expect(s.iva({ desde: '2025-01-01', hasta: '2027-01-01' })).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    await expect(s.domicilios('2026-13')).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    expect(solicitar).toHaveBeenCalledTimes(1);
  });

  it('productos vendidos, utilidades, IVA, pérdidas y domicilios usan sus rutas y validan la respuesta', async () => {
    const respuestas: Record<string, object> = {
      'productos-vendidos': { ...cabecera, orden: 'menos', datos: [{ id_producto: '9', nombre: 'Producto ficticio', unidades: 0, total: '0.00', base: '0.00', costo: '0.00', utilidad_bruta: '0.00', utilidad_por_unidad: null }] },
      utilidades: { ...cabecera, agrupacion: 'mes', por_periodo: [{ periodo: '2026-12', ...fila }], por_producto: [{ id_producto: '9', nombre: 'Producto ficticio', ...fila, utilidad_bruta: '-1.50' }], totales: fila },
      iva: { ...cabecera, datos: [{ tarifa: '15.00', base: '10.00', iva: '1.50', total_vendido: '11.50' }], totales: { base: '10.00', iva: '1.50', total_vendido: '11.50' }, sin_iva: { lineas: 2, total_vendido: '3.00' } },
      perdidas: { ...cabecera, por_causa: [{ causa: 'danado', registros: 1, unidades: 2, valor_perdida: '4.00' }], por_producto: [{ id_producto: '9', nombre: 'Producto ficticio', registros: 1, unidades: 2, valor_perdida: '4.00' }], totales: { registros: 1, unidades: 2, valor_perdida: '4.00' } },
      domicilios: { mes: '2026-12', periodo_inicio: '2026-12-01', periodo_fin: '2026-12-31', zona: 'America/Guayaquil', actualizado_en: cabecera.actualizado_en, ingresos_domicilio: '10.00', pedidos_domicilio_entregados: 2, gastos: [{ tipo: 'combustible', registros: 1, monto: '12.00' }, { tipo: 'transporte', registros: 0, monto: '0.00' }], total_gastos: '12.00', saldo_servicio: '-2.00' },
    };
    const solicitar = vi.fn(async (url: string) => json(respuestas[/reportes\/([a-z-]+)\?/.exec(url)![1]]));
    const s = new AdminReportesService(() => 't', solicitar as unknown as typeof fetch);
    expect((await s.productosVendidos({ ...periodo, orden: 'menos', limite: 10 })).datos[0].utilidad_por_unidad).toBeNull();
    expect((await s.utilidades({ ...periodo, agrupacion: 'mes', limite: 20 })).por_producto[0].utilidad_bruta).toBe('-1.50');
    expect((await s.iva(periodo)).sin_iva).toEqual({ lineas: 2, total_vendido: '3.00' });
    expect((await s.perdidas(periodo)).totales.valor_perdida).toBe('4.00');
    expect((await s.domicilios('2026-12')).saldo_servicio).toBe('-2.00');
    expect((solicitar.mock.calls as unknown as [string][]).map(([u]) => u)).toEqual([
      '/api/admin/reportes/productos-vendidos?desde=2026-12-01&hasta=2027-01-01&orden=menos&limite=10',
      '/api/admin/reportes/utilidades?desde=2026-12-01&hasta=2027-01-01&agrupacion=mes&limite=20',
      '/api/admin/reportes/iva?desde=2026-12-01&hasta=2027-01-01',
      '/api/admin/reportes/perdidas?desde=2026-12-01&hasta=2027-01-01',
      '/api/admin/reportes/domicilios?mes=2026-12',
    ]);
  });

  it.each([[400, 'entrada_invalida'], [401, 'sesion_no_valida'], [403, 'sin_permiso'], [422, 'exportacion_excede_limite'], [503, 'no_disponible']] as const)('propaga %s de las consultas financieras', async (estado, codigo) => {
    const { servicio: s } = servicio(() => json({ error: codigo }, estado));
    await expect(s.iva(periodo)).rejects.toEqual(new ErrorReportesApi(estado, codigo));
  });

  it('el dashboard expone finanzas solo cuando finanzas_disponible es true y exige que sean válidas', async () => {
    const base = { ...cabecera, productos_registrados: 1, pedidos_recibidos: 0, pedidos_operativos: 0, pedidos_pendientes: 0, existencias_bajas: { agotados: 0, bajo_minimo: 0 }, pedidos_recientes: [] };
    const con = servicio(() => json({ ...base, finanzas_disponible: true, ventas: { cantidad: 2, total_vendido: '17.50' }, utilidad_bruta: '7.22', iva: '2.28', perdidas: { valor: '4.00' }, saldo_domicilios: '-2.00' }));
    const r = await con.servicio.dashboard(periodo);
    expect(r.finanzas_disponible).toBe(true);
    expect(r.finanzas).toEqual({ ventas: { cantidad: 2, total_vendido: '17.50' }, utilidad_bruta: '7.22', iva: '2.28', perdidas: { valor: '4.00' }, saldo_domicilios: '-2.00' });
    const sin = await servicio(() => json({ ...base, finanzas_disponible: false, ventas: { cantidad: 9, total_vendido: '99.00' } })).servicio.dashboard(periodo);
    expect(sin.finanzas_disponible).toBe(false);
    expect(sin.finanzas).toBeUndefined();
    await expect(servicio(() => json({ ...base, finanzas_disponible: true })).servicio.dashboard(periodo)).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('exporta CSV con Bearer en la cabecera, sin token en la URL y con el nombre de Content-Disposition', async () => {
    const solicitar = vi.fn(async () => new Response('periodo,total\r\n', { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="reporte-ventas-2026-12-01-2027-01-01.csv"' } }));
    const s = new AdminReportesService(() => 'token-ficticio', solicitar as unknown as typeof fetch);
    const archivo = await s.exportarCsv('ventas', { periodo, agrupacion: 'semana' });
    expect(archivo.nombre).toBe('reporte-ventas-2026-12-01-2027-01-01.csv');
    const texto = await new Promise<string>((resolver, rechazar) => {
      const lector = new FileReader();
      lector.onload = () => resolver(String(lector.result));
      lector.onerror = () => rechazar(lector.error);
      lector.readAsText(archivo.contenido);
    });
    expect(texto).toBe('periodo,total\r\n');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/reportes/ventas/exportacion?desde=2026-12-01&hasta=2027-01-01&agrupacion=semana&formato=csv');
    expect(url).not.toContain('token-ficticio');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio' });
    expect(opciones.method).toBe('GET');
  });

  it('arma los parámetros de exportación de cada reporte sin enviar límites ni paginación', async () => {
    const solicitar = vi.fn(async () => new Response('x', { status: 200 }));
    const s = new AdminReportesService(() => 't', solicitar as unknown as typeof fetch);
    await s.exportarCsv('productos-vendidos', { periodo, orden: 'menos' });
    await s.exportarCsv('domicilios', { mes: '2026-12' });
    await s.exportarCsv('inventario', { estado: 'agotado', producto: '9' });
    await s.exportarCsv('movimientos', { periodo, tipo: 'venta' });
    expect((solicitar.mock.calls as unknown as [string][]).map(([u]) => u)).toEqual([
      '/api/admin/reportes/productos-vendidos/exportacion?desde=2026-12-01&hasta=2027-01-01&orden=menos&formato=csv',
      '/api/admin/reportes/domicilios/exportacion?mes=2026-12&formato=csv',
      '/api/admin/reportes/inventario/exportacion?producto=9&estado=agotado&formato=csv',
      '/api/admin/reportes/movimientos/exportacion?desde=2026-12-01&hasta=2027-01-01&tipo=venta&formato=csv',
    ]);
    await expect(s.exportarCsv('ventas', { periodo: { desde: '2026-02-30', hasta: '2027-01-01' }, agrupacion: 'dia' })).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    await expect(s.exportarCsv('iva', {})).rejects.toEqual(new ErrorReportesApi(400, 'entrada_invalida'));
    expect(solicitar).toHaveBeenCalledTimes(4);
  });

  it.each([[403, 'sin_permiso', 'No tiene permiso para exportar'], [422, 'exportacion_excede_limite', 'excede el límite'], [503, 'no_disponible', 'no está disponible']] as const)('exportación %s se traduce al español', async (estado, codigo, texto) => {
    const { servicio: s } = servicio(() => json({ error: codigo }, estado));
    const error = await s.exportarCsv('iva', { periodo }).catch((e: unknown) => e);
    expect(error).toEqual(new ErrorReportesApi(estado, codigo));
    expect(mensajeExportacion(error)).toContain(texto);
  });

  it('elige un nombre de archivo seguro cuando Content-Disposition falta o es sospechoso', () => {
    expect(nombreArchivoDescarga(null, 'iva')).toBe('reporte-iva.csv');
    expect(nombreArchivoDescarga('attachment; filename="../../etc/passwd"', 'iva')).toBe('reporte-iva.csv');
    expect(nombreArchivoDescarga('attachment; filename="a b.csv"', 'iva')).toBe('reporte-iva.csv');
    expect(nombreArchivoDescarga('attachment; filename="reporte-iva-2026-12-01-2027-01-01.csv"', 'iva')).toBe('reporte-iva-2026-12-01-2027-01-01.csv');
  });

  it('descarga con un object URL y lo libera', () => {
    const crear = vi.fn(() => 'blob:ficticio');
    const liberar = vi.fn();
    const original = { crear: URL.createObjectURL, liberar: URL.revokeObjectURL };
    URL.createObjectURL = crear;
    URL.revokeObjectURL = liberar;
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      descargarArchivo({ nombre: 'reporte-iva.csv', contenido: new Blob(['x']) });
      expect(crear).toHaveBeenCalledOnce();
      expect(clic).toHaveBeenCalledOnce();
      expect(liberar).toHaveBeenCalledWith('blob:ficticio');
      expect(document.querySelector('a[download]')).toBeNull();
    } finally {
      URL.createObjectURL = original.crear;
      URL.revokeObjectURL = original.liberar;
    }
  });

  it('suma importes en céntimos enteros, incluso negativos', () => {
    expect(sumarImportes(['0.10', '0.20'])).toBe('0.30');
    expect(sumarImportes(['10.00', '-12.50'])).toBe('-2.50');
    expect(sumarImportes([])).toBe('0.00');
    expect(() => sumarImportes(['1e3'])).toThrow();
  });
});
