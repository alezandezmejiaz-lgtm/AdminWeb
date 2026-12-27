import { inject, Injectable, InjectionToken, signal } from '@angular/core';
import { environment } from '../../environments/environment';

export type EstadoPushAdmin = 'no_configurado' | 'no_disponible' | 'inactivo' | 'activando' | 'activo' | 'bloqueado' | 'pendiente_servidor' | 'error';

export interface ClienteBeamsAdmin {
  start(): Promise<unknown>;
  setUserId(usuario: string, proveedor: { fetchToken(usuario: string): Promise<{ token: string }> }): Promise<unknown>;
  stop(): Promise<unknown>;
}
export interface SdkBeamsAdmin { Client: new (opciones: { instanceId: string }) => ClienteBeamsAdmin }

export const BEAMS_ADMIN_INSTANCIA = new InjectionToken<string>('BEAMS_ADMIN_INSTANCIA', {
  providedIn: 'root', factory: () => environment.pushBeamsInstanceId,
});
export const BEAMS_ADMIN_SDK = new InjectionToken<() => Promise<SdkBeamsAdmin>>('BEAMS_ADMIN_SDK', {
  providedIn: 'root', factory: () => () => import('@pusher/push-notifications-web'),
});
export const BEAMS_ADMIN_COMPATIBLE = new InjectionToken<() => boolean>('BEAMS_ADMIN_COMPATIBLE', {
  providedIn: 'root', factory: () => navegadorBeamsCompatible,
});
export const BEAMS_ADMIN_ESPERAR = new InjectionToken<(milisegundos: number) => Promise<void>>('BEAMS_ADMIN_ESPERAR', {
  providedIn: 'root', factory: () => milisegundos => new Promise(resolve => setTimeout(resolve, milisegundos)),
});

export function navegadorBeamsCompatible(): boolean {
  return typeof window !== 'undefined' && typeof navigator !== 'undefined' && window.isSecureContext &&
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && 'indexedDB' in window;
}

function permiso(): NotificationPermission | null {
  return typeof Notification === 'undefined' ? null : Notification.permission;
}

function usuarioDeToken(token: string): string {
  const partes = token.split('.');
  if (partes.length !== 3) throw new Error('respuesta_invalida');
  let sub: unknown;
  try { sub = (JSON.parse(atob(partes[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown }).sub; }
  catch { throw new Error('respuesta_invalida'); }
  if (typeof sub !== 'string' || !/^[A-Za-z0-9_\-=@,.;]{1,164}$/.test(sub)) throw new Error('respuesta_invalida');
  return sub;
}

class FalloBeamsAdmin extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

@Injectable({ providedIn: 'root' })
export class PushBeamsAdminService {
  private readonly instancia = inject(BEAMS_ADMIN_INSTANCIA).trim();
  private readonly sdk = inject(BEAMS_ADMIN_SDK);
  private readonly compatible = inject(BEAMS_ADMIN_COMPATIBLE);
  private readonly esperar = inject(BEAMS_ADMIN_ESPERAR);
  private cliente: ClienteBeamsAdmin | null = null;
  private sinClienteRevisado = false;
  private operacion: Promise<void> | null = null;
  private version = 0;
  private readonly estadoInterno = signal<EstadoPushAdmin>(!this.instancia ? 'no_configurado' : this.compatible() ? 'inactivo' : 'no_disponible');
  readonly estado = this.estadoInterno.asReadonly();
  private readonly errorInterno = signal('');
  readonly error = this.errorInterno.asReadonly();

  async activar(credencial: string, vigente: () => boolean): Promise<void> {
    if (!credencial || !vigente() || this.estado() === 'no_configurado' || this.estado() === 'no_disponible' ||
        this.estado() === 'activando' || this.estado() === 'activo') return;
    if (permiso() === 'denied') { this.estadoInterno.set('bloqueado'); return; }
    const version = ++this.version;
    this.sinClienteRevisado = false;
    this.estadoInterno.set('activando');
    this.errorInterno.set('');
    const tarea = this.registrar(credencial, vigente, version);
    this.operacion = tarea;
    try { await tarea; } finally { if (this.operacion === tarea) this.operacion = null; }
  }

  private async registrar(credencial: string, vigente: () => boolean, version: number): Promise<void> {
    try {
      for (let intento = 0; intento < 3; intento++) {
        if (version !== this.version || !vigente()) return;
        if (permiso() === 'denied') { this.estadoInterno.set('bloqueado'); return; }
        const token = await this.solicitarToken(credencial, vigente);
        const usuario = usuarioDeToken(token);
        if (version !== this.version || !vigente()) return;
        const sdk = await this.sdk();
        if (version !== this.version || !vigente()) return;
        const cliente = this.cliente ?? new sdk.Client({ instanceId: this.instancia });
        this.cliente = cliente;
        let iniciado = false;
        try {
          await cliente.start();
          iniciado = true;
          if (version !== this.version || !vigente() || permiso() !== 'granted') {
            await cliente.stop();
            this.cliente = null;
            if (version === this.version) this.estadoInterno.set(permiso() === 'denied' ? 'bloqueado' : 'inactivo');
            return;
          }
          let primero: string | null = token;
          await cliente.setUserId(usuario, {
            fetchToken: async () => {
              if (version !== this.version || !vigente() || permiso() !== 'granted') throw new Error('sesion_reemplazada');
              if (primero) { const valor = primero; primero = null; return { token: valor }; }
              const renovado = await this.solicitarToken(credencial, vigente);
              if (usuarioDeToken(renovado) !== usuario) throw new Error('sesion_reemplazada');
              return { token: renovado };
            },
          });
          if (version !== this.version || !vigente() || permiso() !== 'granted') {
            await cliente.stop();
            this.cliente = null;
            if (version === this.version) this.estadoInterno.set(permiso() === 'denied' ? 'bloqueado' : 'inactivo');
            return;
          }
          this.estadoInterno.set('activo');
          return;
        } catch (error) {
          if (intento === 2 || version !== this.version || !vigente() || permiso() !== 'granted' ||
              error instanceof FalloBeamsAdmin && (error.estado === 401 || error.estado === 403 || error.estado === 503 && error.codigo === 'push_no_configurado') ||
              error instanceof Error && error.message === 'sesion_reemplazada') throw error;
          if (iniciado) {
            try { await cliente.stop(); this.cliente = null; } catch {}
          }
          await this.esperar(intento === 0 ? 2000 : 4000);
        }
      }
    } catch (error) {
      if (this.cliente) {
        try { await this.cliente.stop(); this.cliente = null; } catch { this.errorInterno.set('No se pudo desvincular este navegador. Revise los permisos antes de salir.'); }
      }
      if (version !== this.version) return;
      if (permiso() === 'denied') this.estadoInterno.set('bloqueado');
      else if (error instanceof FalloBeamsAdmin && error.estado === 503 && error.codigo === 'push_no_configurado') this.estadoInterno.set('pendiente_servidor');
      else {
        this.estadoInterno.set('error');
        if (error instanceof FalloBeamsAdmin && error.estado === 401) this.errorInterno.set('sesion_no_valida');
        else if (error instanceof FalloBeamsAdmin && error.estado === 403) this.errorInterno.set('sin_permiso');
      }
    }
  }

  async desactivar(): Promise<void> {
    ++this.version;
    await this.operacion?.catch(() => undefined);
    let cliente = this.cliente;
    if (!cliente && !this.sinClienteRevisado && this.instancia && this.compatible()) {
      try {
        const sdk = await this.sdk();
        cliente = new sdk.Client({ instanceId: this.instancia });
        this.cliente = cliente;
      } catch {
        this.estadoInterno.set('error');
        this.errorInterno.set('No se pudo desvincular este navegador. Revise los permisos antes de salir.');
        return;
      }
    }
    if (cliente) {
      try { await cliente.stop(); this.cliente = null; this.sinClienteRevisado = true; }
      catch { this.estadoInterno.set('error'); this.errorInterno.set('No se pudo desvincular este navegador. Revise los permisos antes de salir.'); return; }
    }
    this.errorInterno.set('');
    if (this.estado() !== 'no_configurado' && this.estado() !== 'no_disponible') this.estadoInterno.set(permiso() === 'denied' ? 'bloqueado' : 'inactivo');
  }

  async comprobarPermiso(): Promise<void> {
    if (this.estado() === 'activo' && permiso() !== 'granted') await this.desactivar();
    else if (this.estado() === 'bloqueado' && permiso() !== 'denied') this.estadoInterno.set('inactivo');
    else if (this.estado() === 'inactivo' && permiso() === 'denied') this.estadoInterno.set('bloqueado');
  }

  private async solicitarToken(credencial: string, vigente: () => boolean): Promise<string> {
    if (!vigente()) throw new Error('sesion_reemplazada');
    const respuesta = await fetch('/api/admin/notificaciones/beams-token', {
      method: 'GET', headers: { Authorization: `Bearer ${credencial}`, 'Cache-Control': 'no-store' },
      cache: 'no-store', signal: AbortSignal.timeout(8000),
    });
    if (!vigente()) throw new Error('sesion_reemplazada');
    const datos: unknown = await respuesta.json().catch(() => ({}));
    if (!vigente()) throw new Error('sesion_reemplazada');
    if (!respuesta.ok) {
      const codigo = datos && typeof datos === 'object' && 'error' in datos && typeof datos.error === 'string' ? datos.error : 'no_disponible';
      throw new FalloBeamsAdmin(respuesta.status, codigo);
    }
    if (!datos || typeof datos !== 'object' || !('token' in datos) || typeof datos.token !== 'string' || !datos.token) throw new Error('respuesta_invalida');
    return datos.token;
  }
}
