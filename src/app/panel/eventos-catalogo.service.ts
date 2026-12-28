import { Injectable, NgZone, inject } from '@angular/core';

type Recurso = 'catalogo' | 'negocio';

@Injectable({ providedIn: 'root' })
export class EventosCatalogoService {
  private readonly zone = inject(NgZone);
  private readonly oyentes = new Map<Recurso, Set<() => void>>([
    ['catalogo', new Set()], ['negocio', new Set()],
  ]);
  private flujo: EventSource | null = null;
  private sondeo: ReturnType<typeof setInterval> | null = null;
  private reintento: ReturnType<typeof setInterval> | null = null;
  private readonly pendientes = new Map<Recurso, ReturnType<typeof setTimeout>>();
  private readonly versiones = new Map<Recurso, number>();
  private fallos = 0;
  private reconectando = false;

  constructor() {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => this.visibilidad());
  }

  escuchar(recurso: Recurso, notificar: () => void): () => void {
    this.oyentes.get(recurso)!.add(notificar);
    this.conectar();
    return () => {
      this.oyentes.get(recurso)!.delete(notificar);
      if (!this.hayOyentes()) this.detener();
    };
  }

  private hayOyentes(): boolean {
    return [...this.oyentes.values()].some(oyentes => oyentes.size > 0);
  }

  private activa(): boolean {
    return typeof document !== 'undefined' && !document.hidden && this.hayOyentes();
  }

  private visibilidad(): void {
    if (!this.activa()) {
      this.detener();
      return;
    }
    this.conectar();
    this.emitir('catalogo');
    this.emitir('negocio');
  }

  private emitir(recurso: Recurso): void {
    if (!this.activa() || !this.oyentes.get(recurso)!.size) return;
    clearTimeout(this.pendientes.get(recurso));
    this.pendientes.set(recurso, setTimeout(() => {
      this.pendientes.delete(recurso);
      if (this.activa()) this.zone.run(() => this.oyentes.get(recurso)!.forEach(oyente => oyente()));
    }, 250));
  }

  private conectar(): void {
    if (!this.activa() || this.flujo) return;
    if (typeof EventSource === 'undefined') {
      this.iniciarSondeo();
      return;
    }
    try {
      const flujo = new EventSource('/api/catalogo/eventos');
      this.flujo = flujo;
      flujo.onopen = () => {
        if (this.flujo !== flujo) return;
        this.fallos = 0;
        this.detenerSondeo();
        if (this.reconectando) {
          this.emitir('catalogo');
          this.emitir('negocio');
          this.reconectando = false;
        }
      };
      flujo.addEventListener('hola', evento => {
        if (this.flujo !== flujo) return;
        try {
          const datos: unknown = JSON.parse((evento as MessageEvent).data);
          if (!datos || typeof datos !== 'object') return;
          for (const recurso of ['catalogo', 'negocio'] as const) {
            const v = (datos as Record<string, unknown>)[recurso];
            if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) continue;
            const anterior = this.versiones.get(recurso);
            this.versiones.set(recurso, v);
            if (anterior !== undefined && anterior !== v) this.emitir(recurso);
          }
        } catch {}
      });
      flujo.addEventListener('cambio', evento => {
        if (this.flujo !== flujo) return;
        try {
          const datos: unknown = JSON.parse((evento as MessageEvent).data);
          if (!datos || typeof datos !== 'object') return;
          const { recurso, v } = datos as Record<string, unknown>;
          if (recurso !== 'catalogo' && recurso !== 'negocio') return;
          if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) return;
          const anterior = this.versiones.get(recurso);
          if (anterior !== undefined && v <= anterior) return;
          this.versiones.set(recurso, v);
          this.emitir(recurso);
        } catch {}
      });
      flujo.onerror = () => {
        if (this.flujo !== flujo || !this.activa()) return;
        this.reconectando = true;
        if (++this.fallos < 3) return;
        flujo.close();
        this.flujo = null;
        this.iniciarSondeo();
        this.reintento ??= setInterval(() => this.conectar(), 5000);
      };
    } catch {
      this.iniciarSondeo();
      this.reintento ??= setInterval(() => this.conectar(), 5000);
    }
  }

  private iniciarSondeo(): void {
    if (this.sondeo || !this.activa()) return;
    this.sondeo = setInterval(() => {
      if (!this.activa()) return;
      this.emitir('catalogo');
      this.emitir('negocio');
    }, 5000);
  }

  private detenerSondeo(): void {
    if (this.sondeo) clearInterval(this.sondeo);
    this.sondeo = null;
    if (this.reintento) clearInterval(this.reintento);
    this.reintento = null;
  }

  private detener(): void {
    this.flujo?.close();
    this.flujo = null;
    this.detenerSondeo();
    for (const pendiente of this.pendientes.values()) clearTimeout(pendiente);
    this.pendientes.clear();
    this.fallos = 0;
    this.reconectando = true;
  }
}
