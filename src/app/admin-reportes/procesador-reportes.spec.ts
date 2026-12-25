import { afterEach, describe, expect, it, vi } from 'vitest';
import { FabricaTrabajador, ProcesadorReportes, TrabajadorReportes, UMBRAL_FILAS_WORKER } from './procesador-reportes';
import { SolicitudCalculo, calcularLote, responderMensaje } from './reportes-calculo';

const muchos = (n: number): SolicitudCalculo[] => [
  { id: 'importes', unidad: 'importe', orden: 'desc', datos: Array.from({ length: n }, (_, i) => ({ etiqueta: `Fila ${i}`, valor: `${(i * 7) % 90}.${String((i * 13) % 100).padStart(2, '0')}`, texto: `USD ${i}` })) },
  { id: 'unidades', unidad: 'entero', orden: 'asc', datos: Array.from({ length: n }, (_, i) => ({ etiqueta: `P${i}`, valor: String((i * 11) % 40) })) },
  { id: 'con-negativos', unidad: 'importe', datos: Array.from({ length: n }, (_, i) => ({ etiqueta: `N${i}`, valor: i % 3 === 0 ? `-${i % 50}.05` : `${i % 70}.10` })) },
];

interface Doble extends TrabajadorReportes { mensajes: unknown[]; terminado: boolean }

function dobleQueResponde(): Doble {
  const doble: Doble = {
    mensajes: [], terminado: false, onmessage: null, onerror: null, onmessageerror: null,
    postMessage(mensaje) { doble.mensajes.push(structuredClone(mensaje)); queueMicrotask(() => doble.onmessage?.({ data: structuredClone(responderMensaje(mensaje)) })); },
    terminate() { doble.terminado = true; },
  };
  return doble;
}

function dobleConFallo(modo: 'error' | 'mensaje_invalido' | 'respuesta_error' | 'postMessage' | 'silencio'): Doble {
  const doble: Doble = {
    mensajes: [], terminado: false, onmessage: null, onerror: null, onmessageerror: null,
    postMessage(mensaje) {
      doble.mensajes.push(mensaje);
      if (modo === 'postMessage') throw new Error('no clonable');
      if (modo === 'error') queueMicrotask(() => doble.onerror?.({ message: 'fallo' }));
      if (modo === 'mensaje_invalido') queueMicrotask(() => doble.onmessageerror?.({}));
      if (modo === 'respuesta_error') queueMicrotask(() => doble.onmessage?.({ data: { error: 'calculo_fallido' } }));
    },
    terminate() { doble.terminado = true; },
  };
  return doble;
}

afterEach(() => vi.useRealTimers());

describe('ProcesadorReportes', () => {
  it('por debajo del umbral no crea ningún Worker y calcula directamente', async () => {
    const fabrica = vi.fn<FabricaTrabajador>(() => dobleQueResponde());
    const lote = muchos(10);
    const r = await new ProcesadorReportes(fabrica).procesar(lote, UMBRAL_FILAS_WORKER - 1);
    expect(fabrica).not.toHaveBeenCalled();
    expect(r.modo).toBe('directo');
    expect(r.motivo).toBeUndefined();
    expect(r.resultados).toEqual(calcularLote(lote));
  });

  it('en el umbral o por encima usa el Worker, le envía solo las filas y lo termina', async () => {
    const doble = dobleQueResponde();
    const fabrica = vi.fn<FabricaTrabajador>(() => doble);
    const lote = muchos(600);
    const r = await new ProcesadorReportes(fabrica).procesar(lote, 1800);
    expect(fabrica).toHaveBeenCalledOnce();
    expect(r.modo).toBe('worker');
    expect(r.resultados).toEqual(calcularLote(lote));
    expect(doble.mensajes).toHaveLength(1);
    expect(Object.keys(doble.mensajes[0] as object)).toEqual(['lote']);
    expect(doble.terminado).toBe(true);
    expect(doble.onmessage).toBeNull();
    const exacto = await new ProcesadorReportes(() => dobleQueResponde()).procesar(lote, UMBRAL_FILAS_WORKER);
    expect(exacto.modo).toBe('worker');
  });

  it('el Worker no recibe token, credenciales ni la URL de la API', async () => {
    const doble = dobleQueResponde();
    await new ProcesadorReportes(() => doble).procesar(muchos(600), 1800);
    const enviado = JSON.stringify(doble.mensajes);
    expect(enviado).not.toMatch(/token|bearer|authorization|api\/admin|http|password|contrasena/i);
    for (const solicitud of (doble.mensajes[0] as { lote: SolicitudCalculo[] }).lote) {
      expect(Object.keys(solicitud).sort()).toEqual(['datos', 'id', 'orden', 'unidad'].filter(k => k in solicitud).sort());
      for (const dato of solicitud.datos) expect(Object.keys(dato).every(k => ['etiqueta', 'valor', 'texto'].includes(k))).toBe(true);
    }
  });

  it('con Worker no disponible calcula en el hilo principal y lo indica, con resultados idénticos', async () => {
    const lote = muchos(600);
    const conWorker = await new ProcesadorReportes(() => dobleQueResponde()).procesar(lote, 1800);
    const sinWorker = await new ProcesadorReportes(() => null).procesar(lote, 1800);
    expect(sinWorker.modo).toBe('hilo_principal');
    expect(sinWorker.motivo).toBe('sin_worker');
    expect(sinWorker.resultados).toEqual(conWorker.resultados);
    const lanza = await new ProcesadorReportes(() => { throw new Error('sin soporte'); }).procesar(lote, 1800);
    expect(lanza.modo).toBe('hilo_principal');
    expect(lanza.motivo).toBe('sin_worker');
    expect(lanza.resultados).toEqual(conWorker.resultados);
  });

  it.each(['error', 'mensaje_invalido', 'respuesta_error', 'postMessage'] as const)('si el Worker falla (%s) vuelve al hilo principal con el mismo resultado y termina el Worker', async modo => {
    const lote = muchos(600);
    const doble = dobleConFallo(modo);
    const r = await new ProcesadorReportes(() => doble).procesar(lote, 1800);
    expect(r.modo).toBe('hilo_principal');
    expect(r.motivo).toBe('error_worker');
    expect(r.resultados).toEqual(calcularLote(lote));
    expect(doble.terminado).toBe(true);
  });

  it('si el Worker no responde a tiempo vuelve al hilo principal', async () => {
    vi.useFakeTimers();
    const lote = muchos(600);
    const doble = dobleConFallo('silencio');
    const promesa = new ProcesadorReportes(() => doble, 500, 2000).procesar(lote, 1800);
    await vi.advanceTimersByTimeAsync(2001);
    const r = await promesa;
    expect(r.modo).toBe('hilo_principal');
    expect(r.motivo).toBe('error_worker');
    expect(r.resultados).toEqual(calcularLote(lote));
    expect(doble.terminado).toBe(true);
  });

  it('rechaza una respuesta con distinta cantidad de resultados y calcula en el hilo principal', async () => {
    const lote = muchos(600);
    const doble = dobleConFallo('silencio');
    const promesa = new ProcesadorReportes(() => doble).procesar(lote, 1800);
    await Promise.resolve();
    doble.onmessage?.({ data: { resultados: [] } });
    const r = await promesa;
    expect(r.modo).toBe('hilo_principal');
    expect(r.motivo).toBe('error_worker');
    expect(r.resultados).toEqual(calcularLote(lote));
  });

  it('con importes grandes y miles de filas la suma en bigint es exacta (sin errores de coma flotante)', async () => {
    const datos = Array.from({ length: 5000 }, (_, i) => ({ etiqueta: `F${i}`, valor: '0.10' }));
    const lote: SolicitudCalculo[] = [{ id: 'x', unidad: 'importe', datos }];
    const principal = await new ProcesadorReportes(() => null).procesar(lote, 5000);
    const worker = await new ProcesadorReportes(() => dobleQueResponde()).procesar(lote, 5000);
    expect(principal.resultados[0].total).toBe('500.00');
    expect(worker.resultados[0].total).toBe('500.00');
    expect(worker.resultados).toEqual(principal.resultados);
  });
});
