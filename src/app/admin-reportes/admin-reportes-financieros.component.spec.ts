import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminReportesComponent, construirBarras } from './admin-reportes.component';

const periodo = { desde: '2026-12-01', hasta: '2027-01-01' };
const cabecera = { periodo, zona: 'America/Guayaquil', actualizado_en: '2026-12-23T19:00:00.000Z' };
const agregado = { cantidad_ventas: 2, total_vendido: '17.50', base: '15.22', iva: '2.28', base_valorada: '15.22', costo: '8.00', utilidad_bruta: '7.22', lineas_sin_costo: 3, lineas_sin_iva: 4 };
const fila = { unidades: 3, base: '10.00', costo: '4.00', utilidad_bruta: '6.00', utilidad_por_unidad: '2.00', lineas_sin_costo: 5, lineas_sin_iva: 6 };
const respuestas: Record<string, object> = {
  ventas: { ...cabecera, agrupacion: 'dia', datos: [{ periodo: '2026-12-05', ...agregado }, { periodo: '2026-12-06', ...agregado, total_vendido: '8.75' }], totales: agregado, por_canal: [{ canal: 'local', ...agregado }, { canal: 'digital', ...agregado, total_vendido: '0.00' }], por_metodo_pago: [{ metodo: 'efectivo', ...agregado }, { metodo: 'banca_movil', ...agregado, total_vendido: '0.00' }] },
  'productos-vendidos': { ...cabecera, orden: 'mas', datos: [{ id_producto: '9', nombre: 'Producto ficticio', unidades: 4, total: '20.00', base: '17.39', costo: '8.00', utilidad_bruta: '9.39', utilidad_por_unidad: '2.35' }] },
  utilidades: { ...cabecera, agrupacion: 'mes', por_periodo: [{ periodo: '2026-12', ...fila }], por_producto: [{ id_producto: '9', nombre: 'Producto ficticio', ...fila }], totales: { ...fila, utilidad_bruta: '-3.00' } },
  iva: { ...cabecera, datos: [{ tarifa: '15.00', base: '10.00', iva: '1.50', total_vendido: '11.50' }], totales: { base: '10.00', iva: '1.50', total_vendido: '11.50' }, sin_iva: { lineas: 2, total_vendido: '3.00' } },
  perdidas: { ...cabecera, por_causa: [{ causa: 'danado', registros: 1, unidades: 2, valor_perdida: '4.00' }, { causa: 'roto', registros: 0, unidades: 0, valor_perdida: '0.00' }], por_producto: [{ id_producto: '9', nombre: 'Producto ficticio', registros: 1, unidades: 2, valor_perdida: '4.00' }], totales: { registros: 1, unidades: 2, valor_perdida: '4.00' } },
  domicilios: { mes: '2026-12', periodo_inicio: '2026-12-01', periodo_fin: '2026-12-31', zona: 'America/Guayaquil', actualizado_en: cabecera.actualizado_en, ingresos_domicilio: '10.00', pedidos_domicilio_entregados: 2, gastos: [{ tipo: 'combustible', registros: 1, monto: '12.00' }, { tipo: 'transporte', registros: 0, monto: '0.00' }], total_gastos: '12.00', saldo_servicio: '-2.00' },
};
const json = (valor: object, status = 200) => new Response(JSON.stringify(valor), { status });
const ruta = (url: string) => /reportes\/([a-z-]+)(\/exportacion)?\?/.exec(url);
afterEach(() => vi.unstubAllGlobals());

async function abrir(seccion: 'ventas' | 'productos' | 'utilidades' | 'iva' | 'perdidas' | 'domicilios', solicitar = vi.fn(async (url: string) => {
  const m = ruta(url);
  return m?.[2] ? new Response('a,b\r\n', { status: 200, headers: { 'Content-Disposition': `attachment; filename="reporte-${m[1]}.csv"` } }) : json(respuestas[m![1]] ?? { ...cabecera, datos: [], total: 0 });
})) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminReportesComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentInstance.periodo.set(periodo);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.componentInstance.ventasFiltro.set({ ...periodo, agrupacion: 'dia' });
  fixture.componentInstance.productosFiltro.set({ ...periodo, orden: 'mas', limite: 10 });
  fixture.componentInstance.utilidadesFiltro.set({ ...periodo, agrupacion: 'mes', limite: 20 });
  fixture.componentInstance.ivaFiltro.set(periodo);
  fixture.componentInstance.perdidasFiltro.set(periodo);
  fixture.componentInstance.domiciliosMes.set('2026-12');
  fixture.componentInstance.seleccionar(seccion);
  await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estado()).toBe('listo'); });
  return { fixture, solicitar, html: fixture.nativeElement as HTMLElement };
}

describe('AdminReportesComponent: secciones financieras', () => {
  it('construye barras proporcionales en céntimos y marca los valores negativos sin depender del color', () => {
    const barras = construirBarras([{ etiqueta: 'a', valor: '10.00' }, { etiqueta: 'b', valor: '2.50', texto: 'USD 2.50' }, { etiqueta: 'c', valor: '-3.00' }, { etiqueta: 'd', valor: '0.00' }]);
    expect(barras.map(b => b.porcentaje)).toEqual([100, 25, 0, 0]);
    expect(barras[1].texto).toBe('USD 2.50');
    expect(barras[2].negativo).toBe(true);
    expect(construirBarras([])).toEqual([]);
  });

  it('Ventas muestra tabla con totales, sin_costo y sin_iva, las notas de utilidad y locales frente a digitales', async () => {
    const { html } = await abrir('ventas');
    expect(html.textContent).toContain('Utilidad bruta = ingresos sin IVA menos costo histórico; no incluye luz, refrigeración ni servicios básicos');
    expect(html.textContent).toContain('Líneas sin costo o sin IVA no entran en la utilidad');
    expect(html.textContent).toContain('sin_costo: 3 líneas');
    expect(html.textContent).toContain('sin_iva: 4 líneas');
    expect(html.textContent).toContain('Ventas locales frente a digitales');
    expect(html.textContent).toContain('Hasta (excluido)');
    expect(html.querySelectorAll('table caption')[0].textContent).toContain('Ventas por período');
    expect(html.querySelectorAll('tfoot tr')).toHaveLength(1);
    const barras = html.querySelectorAll('figure.grafico li');
    expect(barras.length).toBeGreaterThanOrEqual(4);
    expect(html.querySelector('figure.grafico .pista')?.getAttribute('aria-hidden')).toBe('true');
    expect(html.querySelector('figure.grafico .valor')?.textContent).toContain('USD 17.50');
  });

  it('Productos vendidos aplica orden y cantidad válidos y rechaza un límite fuera de rango sin consultar', async () => {
    const { fixture, solicitar, html } = await abrir('productos');
    expect(html.textContent).toContain('Producto ficticio');
    expect(html.textContent).toContain('4 unidades');
    const form = html.querySelector('section[aria-labelledby="titulo-productos"] form') as HTMLFormElement;
    (form.elements.namedItem('orden') as HTMLSelectElement).value = 'menos';
    (form.elements.namedItem('limite') as HTMLInputElement).value = '51';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(fixture.componentInstance.error()).toContain('no son válidos');
    const antes = solicitar.mock.calls.length;
    (form.elements.namedItem('limite') as HTMLInputElement).value = '5';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(solicitar.mock.calls.length).toBe(antes + 1));
    expect((solicitar.mock.calls.at(-1) as unknown as [string])[0]).toContain('orden=menos&limite=5');
  });

  it('Utilidades explica la utilidad bruta, muestra líneas sin costo o sin IVA y la utilidad negativa en texto', async () => {
    const { html } = await abrir('utilidades');
    expect(html.textContent).toContain('Utilidad bruta = ingresos sin IVA menos costo histórico');
    expect(html.textContent).toContain('sin_costo: 5 líneas');
    expect(html.textContent).toContain('sin_iva: 6 líneas');
    expect(html.textContent).toContain('Los ingresos de domicilio se muestran aparte de la utilidad de productos');
    expect(html.textContent).toContain('USD -3.00');
    expect(html.querySelectorAll('table')).toHaveLength(2);
  });

  it('IVA, Pérdidas y Domicilios muestran totales, avisos y gráficos con tabla equivalente', async () => {
    const iva = await abrir('iva');
    expect(iva.html.textContent).toContain('sin_iva: 2 líneas');
    expect(iva.html.textContent).toContain('IVA del período: USD 1.50');
    expect(iva.html.querySelector('tfoot')?.textContent).toContain('11.50');
    const perdidas = await abrir('perdidas');
    expect(perdidas.html.textContent).toContain('Dañado');
    expect(perdidas.html.textContent).toContain('Valor de las pérdidas: USD 4.00');
    const domicilios = await abrir('domicilios');
    expect(domicilios.html.textContent).toContain('Los ingresos de domicilio se muestran aparte de la utilidad de productos');
    expect(domicilios.html.textContent).toContain('Saldo del servicio: USD -2.00');
    expect(domicilios.html.textContent).toContain('Gastos de combustible');
    expect(domicilios.html.querySelector('input[name="mes"]')?.getAttribute('type')).toBe('month');
  });

  it('muestra vacío, error 403 y error 503 con recuperación', async () => {
    let respuesta: Response = json({ ...respuestas['iva'], datos: [], totales: { base: '0.00', iva: '0.00', total_vendido: '0.00' }, sin_iva: { lineas: 0, total_vendido: '0.00' } });
    const { fixture, html } = await abrir('iva', vi.fn(async () => respuesta.clone()));
    expect(html.textContent).toContain('No hay ventas con IVA registrado en el período');
    respuesta = json({ error: 'sin_permiso' }, 403);
    await fixture.componentInstance.cargar();
    expect(fixture.componentInstance.estado()).toBe('sin_permiso');
    expect(fixture.componentInstance.iva()).toBeNull();
    expect(fixture.componentInstance.error()).toContain('No tiene permiso');
    respuesta = json({ error: 'no_disponible' }, 503);
    await fixture.componentInstance.cargar();
    expect(fixture.componentInstance.estado()).toBe('error');
  });

  it('401 en una sección financiera emite sesión vencida', async () => {
    let respuesta: Response = json(respuestas['iva']);
    const { fixture } = await abrir('iva', vi.fn(async () => respuesta.clone()));
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    respuesta = json({ error: 'sesion_no_valida' }, 401);
    await fixture.componentInstance.cargar();
    expect(vencida).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.iva()).toBeNull();
  });

  it('Descargar CSV usa la exportación con Bearer en cabecera, libera el object URL y muestra el aviso', async () => {
    const crear = vi.fn(() => 'blob:ficticio');
    const liberar = vi.fn();
    const original = { crear: URL.createObjectURL, liberar: URL.revokeObjectURL };
    URL.createObjectURL = crear;
    URL.revokeObjectURL = liberar;
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      const { fixture, solicitar, html } = await abrir('ventas');
      const boton = Array.from(html.querySelectorAll('button')).find(b => b.textContent?.includes('Descargar CSV')) as HTMLButtonElement;
      expect(boton).toBeTruthy();
      boton.click();
      await vi.waitFor(() => expect(fixture.componentInstance.avisoExportacion()).toContain('reporte-ventas.csv'));
      const [url, opciones] = solicitar.mock.calls.at(-1) as unknown as [string, RequestInit];
      expect(url).toBe('/api/admin/reportes/ventas/exportacion?desde=2026-12-01&hasta=2027-01-01&agrupacion=dia&formato=csv');
      expect(url).not.toContain('ficticio');
      expect(opciones.headers).toMatchObject({ Authorization: 'Bearer ficticio' });
      expect(crear).toHaveBeenCalledOnce();
      expect(clic).toHaveBeenCalledOnce();
      expect(liberar).toHaveBeenCalledWith('blob:ficticio');
    } finally {
      URL.createObjectURL = original.crear;
      URL.revokeObjectURL = original.liberar;
    }
  });

  it.each([[403, 'sin_permiso', 'No tiene permiso para exportar'], [422, 'exportacion_excede_limite', 'límite de 20 000 filas'], [503, 'no_disponible', 'no está disponible']] as const)('Descargar CSV con %s muestra el mensaje en español', async (estado, codigo, texto) => {
    const { fixture } = await abrir('ventas', vi.fn(async (url: string) => ruta(url)?.[2] ? json({ error: codigo }, estado) : json(respuestas['ventas'])));
    await fixture.componentInstance.descargarCsv();
    expect(fixture.componentInstance.errorExportacion()).toContain(texto);
    expect(fixture.componentInstance.avisoExportacion()).toBe('');
  });
});
