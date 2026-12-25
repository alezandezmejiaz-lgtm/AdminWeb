import { InjectionToken } from '@angular/core';
import { MensajeCalculo, RespuestaCalculo, ResultadoCalculo, SolicitudCalculo, calcularLote } from './reportes-calculo';

export const UMBRAL_FILAS_WORKER = 500;
export const TIEMPO_MAXIMO_WORKER_MS = 10000;

export type ModoProcesamiento = 'directo' | 'worker' | 'hilo_principal';
export type MotivoRespaldo = 'sin_worker' | 'error_worker';

export interface ResultadoProcesamiento { resultados: ResultadoCalculo[]; modo: ModoProcesamiento; motivo?: MotivoRespaldo }

export interface TrabajadorReportes {
  onmessage: ((evento: { data: unknown }) => void) | null;
  onerror: ((evento: unknown) => void) | null;
  onmessageerror: ((evento: unknown) => void) | null;
  postMessage(mensaje: MensajeCalculo): void;
  terminate(): void;
}

export type FabricaTrabajador = () => TrabajadorReportes | null;

export function crearTrabajadorReportes(): TrabajadorReportes | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./reportes.worker', import.meta.url), { type: 'module' }) as unknown as TrabajadorReportes;
  } catch {
    return null;
  }
}

export const FABRICA_TRABAJADOR_REPORTES = new InjectionToken<FabricaTrabajador>('FABRICA_TRABAJADOR_REPORTES', { providedIn: 'root', factory: () => crearTrabajadorReportes });
export const UMBRAL_WORKER_REPORTES = new InjectionToken<number>('UMBRAL_WORKER_REPORTES', { providedIn: 'root', factory: () => UMBRAL_FILAS_WORKER });

const esRespuesta = (valor: unknown): valor is RespuestaCalculo => valor !== null && typeof valor === 'object' && ('resultados' in valor || 'error' in valor);

export class ProcesadorReportes {
  constructor(private readonly fabrica: FabricaTrabajador = crearTrabajadorReportes, private readonly umbral = UMBRAL_FILAS_WORKER, private readonly tiempoMaximoMs = TIEMPO_MAXIMO_WORKER_MS) {}

  async procesar(lote: readonly SolicitudCalculo[], filas: number): Promise<ResultadoProcesamiento> {
    if (filas < this.umbral) return { resultados: calcularLote(lote), modo: 'directo' };
    let trabajador: TrabajadorReportes | null = null;
    try {
      trabajador = this.fabrica();
    } catch {
      trabajador = null;
    }
    if (!trabajador) return { resultados: calcularLote(lote), modo: 'hilo_principal', motivo: 'sin_worker' };
    try {
      const resultados = await this.ejecutarEnTrabajador(trabajador, lote);
      return { resultados, modo: 'worker' };
    } catch {
      return { resultados: calcularLote(lote), modo: 'hilo_principal', motivo: 'error_worker' };
    }
  }

  private ejecutarEnTrabajador(trabajador: TrabajadorReportes, lote: readonly SolicitudCalculo[]): Promise<ResultadoCalculo[]> {
    return new Promise<ResultadoCalculo[]>((resolver, rechazar) => {
      const limpiar = () => {
        clearTimeout(temporizador);
        trabajador.onmessage = null;
        trabajador.onerror = null;
        trabajador.onmessageerror = null;
        try { trabajador.terminate(); } catch { void 0; }
      };
      const temporizador = setTimeout(() => { limpiar(); rechazar(new Error('tiempo_agotado')); }, this.tiempoMaximoMs);
      trabajador.onmessage = evento => {
        const respuesta = evento.data;
        limpiar();
        if (esRespuesta(respuesta) && 'resultados' in respuesta && Array.isArray(respuesta.resultados) && respuesta.resultados.length === lote.length) resolver(respuesta.resultados);
        else rechazar(new Error('respuesta_invalida'));
      };
      trabajador.onerror = () => { limpiar(); rechazar(new Error('error_worker')); };
      trabajador.onmessageerror = () => { limpiar(); rechazar(new Error('error_worker')); };
      try {
        trabajador.postMessage({ lote: lote.map(s => ({ id: s.id, datos: s.datos.map(d => ({ etiqueta: d.etiqueta, valor: d.valor, ...(d.texto !== undefined ? { texto: d.texto } : {}) })), unidad: s.unidad, ...(s.orden ? { orden: s.orden } : {}) })) });
      } catch {
        limpiar();
        rechazar(new Error('error_worker'));
      }
    });
  }
}
