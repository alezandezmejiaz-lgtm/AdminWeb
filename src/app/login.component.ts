import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SessionService } from './session.service';

@Component({
  standalone: true,
  imports: [FormsModule],
  template: `
    <main class="login-shell">
      <section class="login-brand" aria-label="Licorería Junín Currinchero">
        <img src="logo-licoreria-junin-currinchero.png" alt="Licorería Junín Currinchero" />
        <div><span class="eyebrow">PANEL DE ADMINISTRACIÓN</span>
          <h1>Tu negocio,<br />en orden.</h1>
          <p>Gestiona el catálogo, las existencias y las cuentas desde un solo lugar.</p>
        </div>
        <small>Junín · Manabí · Ecuador</small>
      </section>
      <section class="login-form" aria-labelledby="login-title">
        <div class="login-card">
          <span class="eyebrow">ACCESO SEGURO</span>
          <h2 id="login-title">Bienvenido de nuevo</h2>
          <p>Ingresa con tu cuenta de administrador.</p>
          <form (ngSubmit)="submit()">
            <label for="correo">Correo electrónico</label>
            <input id="correo" name="correo" type="email" autocomplete="username" required [(ngModel)]="correo" />
            <label for="password">Contraseña</label>
            <input id="password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
            @if (error()) { <p class="message error" role="alert">{{ error() }}</p> }
            <button class="button primary full" type="submit" [disabled]="busy()">{{ busy() ? 'Verificando acceso…' : 'Ingresar al panel' }}</button>
          </form>
          <p class="help">¿No puedes acceder? Contacta al responsable del sistema. La recuperación de contraseña aún no está disponible.</p>
        </div>
      </section>
    </main>
  `
})
export class LoginComponent {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  correo = '';
  password = '';
  readonly error = signal('');
  readonly busy = signal(false);

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true); this.error.set('');
    try { await this.session.login(this.correo.trim(), this.password); this.password = ''; await this.router.navigateByUrl('/dashboard'); }
    catch (error) { this.password = ''; this.error.set(error instanceof Error ? error.message : 'No se pudo iniciar sesión.'); }
    finally { this.busy.set(false); }
  }
}
