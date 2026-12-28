import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventosCatalogoService } from './eventos-catalogo.service';

class FlujoFicticio {
  static creados: FlujoFicticio[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly handlers = new Map<string, (evento: MessageEvent) => void>();
  cerrado = false;
  constructor(readonly ruta: string) { FlujoFicticio.creados.push(this); }
  addEventListener(tipo: string, handler: EventListenerOrEventListenerObject): void {
    this.handlers.set(tipo, handler as (evento: MessageEvent) => void);
  }
  emitir(tipo: string, datos: object): void {
    this.handlers.get(tipo)?.({ data: JSON.stringify(datos) } as MessageEvent);
  }
  close(): void { this.cerrado = true; }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FlujoFicticio.creados = [];
});

describe('EventosCatalogoService', () => {
  it('comparte una conexión, discrimina recursos y libera el flujo al salir de la última vista', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FlujoFicticio);
    const eventos = TestBed.inject(EventosCatalogoService);
    const catalogo = vi.fn();
    const negocio = vi.fn();
    const cancelarCatalogo = eventos.escuchar('catalogo', catalogo);
    const cancelarNegocio = eventos.escuchar('negocio', negocio);
    expect(FlujoFicticio.creados).toHaveLength(1);
    const flujo = FlujoFicticio.creados[0];
    expect(flujo.ruta).toBe('/api/catalogo/eventos');
    flujo.emitir('hola', { catalogo: 1, negocio: 1 });
    flujo.emitir('cambio', { recurso: 'catalogo', v: 2 });
    flujo.emitir('cambio', { recurso: 'catalogo', v: 2 });
    vi.advanceTimersByTime(250);
    expect(catalogo).toHaveBeenCalledTimes(1);
    expect(negocio).not.toHaveBeenCalled();
    cancelarCatalogo();
    expect(flujo.cerrado).toBe(false);
    cancelarNegocio();
    expect(flujo.cerrado).toBe(true);
  });

  it('sondea únicamente mientras hay una vista activa si EventSource no existe', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', undefined);
    const eventos = TestBed.inject(EventosCatalogoService);
    const notificar = vi.fn();
    const cancelar = eventos.escuchar('catalogo', notificar);
    vi.advanceTimersByTime(5250);
    expect(notificar).toHaveBeenCalledTimes(1);
    cancelar();
    vi.advanceTimersByTime(10000);
    expect(notificar).toHaveBeenCalledTimes(1);
  });
});
