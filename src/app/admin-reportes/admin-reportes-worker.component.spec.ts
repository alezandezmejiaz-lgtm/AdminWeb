import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminReportesComponent } from './admin-reportes.component';
import { FABRICA_TRABAJADOR_REPORTES, FabricaTrabajador, TrabajadorReportes, UMBRAL_WORKER_REPORTES } from './procesador-reportes';
import { responderMensaje } from './reportes-calculo';

const periodo = { desde: '2026-12-01', hasta: '2027-01-01' };
const cabecera = { periodo, zona: 'America/Guayaquil', actualizado_en: '2026-12-23T19:00:00.000Z' };
const json = (valor: object, status = 200) => new Response(JSON.stringify(valor), { status });

function agregado(i: number) {
  const total = `${(i * 7) % 90}.${String((i * 13) % 100).padStart(2, '0')}`;
  return { cantidad_ventas: 1 + (i % 4), total_vendido: total, base: total, iva: '0.00', base_valorada: total, costo: '0.00', utilidad_bruta: total, lineas_sin_costo: 0, lineas_sin_iva: 0 };
}

function ventas(n: number) {
  return {
    ...cabecera, agrupacion: 'dia',
    datos: Array.from({ length: n }, (_, i) => ({ periodo: `P-${i}`, ...agregado(i) })),
    totales: agregado(1),
    por_canal: [{ canal: 'local', ...agregado(2) }, { canal: 'digital', ...agregado(3) }],
    por_metodo_pago: [{ metodo: 'efectivo', ...agregado(2) }, { metodo: 'banca_movil', ...agregado(3) }],
  };
}

interface Doble extends TrabajadorReportes { mensajes: unknown[]; terminado: boolean }

function dobleQueResponde(): Doble {
  const doble: Doble = {
    mensajes: [], terminado: false, onmessage: null, onerror: null, onmessageerror: null,
    postMessage(mensaje) { doble.mensajes.push(structuredClone(mensaje)); queueMicrotask(() => doble.onmessage?.({ data: structuredClone(responderMensaje(mensaje)) })); },
    terminate() { doble.terminado = true; },
  };
  return doble;
}

function dobleConError(): Doble {
  const doble: Doble = {
    mensajes: [], terminado: false, onmessage: null, onerror: null, onmessageerror: null,
    postMessage(mensaje) { doble.mensajes.push(mensaje); queueMicrotask(() => doble.onerror?.({ message: 'fallo' })); },
    terminate() { doble.terminado = true; },
  };
  return doble;
}

async function abrir(filas: number, fabrica: FabricaTrabajador, umbral = 500) {
  TestBed.configureTestingModule({ providers: [{ provide: FABRICA_TRABAJADOR_REPORTES, useValue: fabrica }, { provide: UMBRAL_WORKER_REPORTES, useValue: umbral }] });
  vi.stubGlobal('fetch', vi.fn(async () => json(ventas(filas))));
  const fixture = TestBed.createComponent(AdminReportesComponent);
  fixture.componentRef.setInput('token', 'token-ficticio');
  fixture.componentInstance.periodo.set(periodo);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.componentInstance.ventasFiltro.set({ ...periodo, agrupacion: 'dia' });
  fixture.componentInstance.seleccionar('ventas');
  await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estado()).toBe('listo'); });
  return { fixture, c: fixture.componentInstance, html: fixture.nativeElement as HTMLElement };
}

afterEach(() => vi.unstubAllGlobals());

describe('AdminReportesComponent: cálculo con Web Worker', () => {
  it('con muchas filas y Worker disponible procesa en segundo plano y lo indica', async () => {
    const doble = dobleQueResponde();
    const fabrica = vi.fn<FabricaTrabajador>(() => doble);
    const { c, html } = await abrir(600, fabrica);
    expect(fabrica).toHaveBeenCalledOnce();
    expect(c.modoProcesamiento()).toBe('worker');
    expect(html.textContent).toContain('Procesamiento en segundo plano (Web Worker)');
    expect(html.textContent).not.toContain('Procesamiento en el hilo principal');
    expect(c.resultadoGrafico('ventas').barras).toHaveLength(600);
    expect(doble.terminado).toBe(true);
    expect(html.querySelectorAll('figure.grafico')[0].querySelectorAll('li')).toHaveLength(600);
  });

  it('el Worker recibe solo las filas ya descargadas: ni token ni URL de la API', async () => {
    const doble = dobleQueResponde();
    await abrir(600, () => doble);
    const enviado = JSON.stringify(doble.mensajes);
    expect(enviado).not.toMatch(/token|bearer|authorization|api\/admin|http/i);
    expect(Object.keys(doble.mensajes[0] as object)).toEqual(['lote']);
  });

  it('con Worker no disponible calcula en el hilo principal y muestra «Procesamiento en el hilo principal»', async () => {
    const { c, html } = await abrir(600, () => null);
    expect(c.modoProcesamiento()).toBe('hilo_principal');
    expect(html.textContent).toContain('Procesamiento en el hilo principal');
    expect(html.textContent).not.toContain('segundo plano');
    expect(c.resultadoGrafico('ventas').barras).toHaveLength(600);
  });

  it('si el Worker falla, calcula en el hilo principal, lo indica y no deja el reporte en error', async () => {
    const doble = dobleConError();
    const { c, html } = await abrir(600, () => doble);
    expect(c.estado()).toBe('listo');
    expect(c.error()).toBe('');
    expect(c.modoProcesamiento()).toBe('hilo_principal');
    expect(html.textContent).toContain('Procesamiento en el hilo principal');
    expect(doble.terminado).toBe(true);
    expect(c.resultadoGrafico('ventas').barras).toHaveLength(600);
  });

  it('resultados idénticos con y sin Worker para los mismos datos', async () => {
    const conWorker = await abrir(600, () => dobleQueResponde());
    const copiaConWorker = JSON.parse(JSON.stringify(conWorker.c.calculados()));
    const textoConWorker = (conWorker.html.querySelector('figure.grafico') as HTMLElement).textContent;
    TestBed.resetTestingModule();
    const sinWorker = await abrir(600, () => null);
    expect(conWorker.c.modoProcesamiento()).toBe('worker');
    expect(sinWorker.c.modoProcesamiento()).toBe('hilo_principal');
    expect(JSON.parse(JSON.stringify(sinWorker.c.calculados()))).toEqual(copiaConWorker);
    expect((sinWorker.html.querySelector('figure.grafico') as HTMLElement).textContent).toBe(textoConWorker);
  });

  it('por debajo del umbral no usa Worker ni muestra indicadores de modo', async () => {
    const fabrica = vi.fn<FabricaTrabajador>(() => dobleQueResponde());
    const { c, html } = await abrir(40, fabrica);
    expect(fabrica).not.toHaveBeenCalled();
    expect(c.modoProcesamiento()).toBe('directo');
    expect(html.textContent).not.toContain('Procesamiento en');
    expect(c.resultadoGrafico('ventas').barras).toHaveLength(40);
  });

  it('el umbral predeterminado es de 500 filas', async () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(UMBRAL_WORKER_REPORTES)).toBe(500);
  });

  it('sin Worker en el navegador (jsdom) la fábrica predeterminada devuelve null y se usa el hilo principal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(ventas(600))));
    const fixture = TestBed.createComponent(AdminReportesComponent);
    fixture.componentRef.setInput('token', 'ficticio');
    fixture.componentInstance.periodo.set(periodo);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.ventasFiltro.set({ ...periodo, agrupacion: 'dia' });
    fixture.componentInstance.seleccionar('ventas');
    await vi.waitFor(() => expect(fixture.componentInstance.estado()).toBe('listo'));
    expect(fixture.componentInstance.modoProcesamiento()).toBe('hilo_principal');
  });

  it('los importes siguen como texto decimal y los totales se calculan en céntimos exactos', async () => {
    const { c } = await abrir(600, () => dobleQueResponde());
    const grafico = c.resultadoGrafico('ventas');
    expect(grafico.total).toMatch(/^\d+\.\d{2}$/);
    const esperado = Array.from({ length: 600 }, (_, i) => BigInt(agregado(i).total_vendido.replace('.', ''))).reduce((a, b) => a + b, 0n);
    expect(grafico.total.replace('.', '')).toBe(esperado.toString());
    expect(grafico.barras.every(b => typeof b.texto === 'string' && b.texto.startsWith('USD '))).toBe(true);
  });
});
