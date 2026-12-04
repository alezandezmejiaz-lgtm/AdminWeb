import { Injectable, signal } from '@angular/core';

export interface Usuario {
  id: number;
  nombreCompleto: string;
  correo: string;
  telefono: string;
  rol: 'Administrador' | 'Usuario';
  estado?: string;
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

// Same-origin /api; deployment must proxy /api to the authorized Backend.
// Never place server keys or credentials in this application.
@Injectable({ providedIn: 'root' })
export class SessionService {
  readonly user = signal<Usuario | null>(null);
  private token: string | null = null; // In-memory only: a reload requires a fresh login.

  async login(correo: string, password: string): Promise<void> {
    const result = await this.request<{ token: string; usuario: Usuario }>('POST', '/auth/login', { correo, password }, false);
    if (!result.token || result.usuario?.rol !== 'Administrador') {
      throw new ApiError(403, 'Esta aplicación es exclusiva para administradores.');
    }
    this.token = result.token;
    try {
      await this.verifyOrThrow();
    } catch (error) {
      this.clear();
      throw error;
    }
  }

  async verify(): Promise<boolean> {
    if (!this.token) return false;
    try { await this.verifyOrThrow(); return true; }
    catch { this.clear(); return false; }
  }

  private async verifyOrThrow(): Promise<void> {
    const { usuario } = await this.request<{ usuario: Usuario }>('GET', '/auth/yo');
    if (usuario?.rol !== 'Administrador') throw new ApiError(403, 'Acceso administrativo denegado.');
    this.user.set(usuario);
  }

  async logout(): Promise<void> {
    // A failed request cannot be presented as a completed server-side logout.
    await this.request<void>('POST', '/auth/logout');
    this.clear();
  }

  clear(): void { this.token = null; this.user.set(null); }

  async request<T>(method: string, path: string, body?: object, authenticated = true): Promise<T> {
    if (authenticated && !this.token) throw new ApiError(401, 'Inicia sesión para continuar.');
    let response: Response;
    try {
      response = await fetch('/api' + path, {
        method,
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(authenticated && this.token ? { Authorization: `Bearer ${this.token}` } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
    } catch {
      throw new ApiError(0, 'No se pudo conectar con el servidor. Revisa la conexión e inténtalo de nuevo.');
    }
    if (response.status === 204) return undefined as T;
    const content = await response.json().catch(() => null);
    if (!response.ok) {
      if (authenticated && response.status === 401) this.clear();
      const fallback = response.status === 403 ? 'No tienes permiso para realizar esta operación.' :
        response.status === 429 ? 'Demasiadas solicitudes. Espera antes de intentarlo de nuevo.' :
        response.status === 503 ? 'El servicio de autenticación no está disponible.' :
        'No se pudo completar la solicitud.';
      throw new ApiError(response.status, typeof content?.error?.mensaje === 'string' ? content.error.mensaje : fallback);
    }
    if (content === null) throw new ApiError(response.status, 'El servidor devolvió una respuesta no válida.');
    return content as T;
  }
}
