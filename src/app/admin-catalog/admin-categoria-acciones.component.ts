import { Component, ElementRef, afterNextRender, input, output, signal, viewChild } from '@angular/core';
import type { AdminCategoryView } from './admin-catalog.component';
import { AdminCategoriasService, CambiosCategoria, ErrorCategoriasApi, descripcionCategoriaValida, mensajeCategorias, nombreCategoriaValido } from './admin-categorias.service';

export type ModoAccionCategoria = 'editar' | 'eliminar' | 'estado';

@Component({
  selector: 'app-admin-categoria-acciones',
  standalone: true,
  template: `
    <dialog #dialogo class="acciones" [attr.aria-labelledby]="'titulo-categoria-' + modo()" (cancel)="alCancelar($event)" (close)="alCerrarNativo()">
      @switch (modo()) {
        @case ('editar') {
          <h2 id="titulo-categoria-editar">Editar categoría</h2>
          <p class="ayuda">Solo se enviarán los campos que modifique.</p>
          @if (error() && !errorNombre()) { <p class="aviso error" role="alert">{{ error() }}</p> }
          <form class="formulario" (submit)="revisarEdicion($event)">
            <label>Nombre <input name="nombre" maxlength="100" required [value]="categoria().name" [attr.aria-invalid]="errorNombre() ? 'true' : null" [attr.aria-describedby]="errorNombre() ? 'error-nombre-categoria' : null" [disabled]="ocupado()" /></label>
            @if (errorNombre()) { <p id="error-nombre-categoria" class="aviso error" role="alert">{{ errorNombre() }}</p> }
            <label>Descripción (opcional) <textarea name="descripcion" rows="3" maxlength="65535" [value]="categoria().description" [disabled]="ocupado()"></textarea></label>
            <div class="botones"><button type="button" class="secundario" [disabled]="ocupado()" (click)="cerrarDialogo()">Cancelar</button><button type="submit" class="principal" [disabled]="ocupado()">{{ ocupado() ? 'Guardando…' : 'Guardar cambios' }}</button></div>
          </form>
        }
        @case ('estado') {
          <h2 id="titulo-categoria-estado">{{ categoria().active ? 'Desactivar categoría' : 'Activar categoría' }}</h2>
          <p>{{ categoria().name }}</p>
          <p>{{ categoria().active ? 'Los productos de la categoría dejarán de mostrarse como disponibles en el catálogo público y no podrán agregarse al carrito.' : 'Los productos de la categoría podrán volver a mostrarse como disponibles, si cumplen las demás condiciones del catálogo.' }} La categoría no se elimina. El Backend comprueba el permiso.</p>
          @if (error()) { <p class="aviso error" role="alert">{{ error() }}</p> }
          <div class="botones"><button type="button" class="secundario" [disabled]="ocupado()" (click)="cerrarDialogo()">Cancelar</button><button type="button" class="principal" [disabled]="ocupado()" (click)="cambiarEstado()">{{ ocupado() ? 'Guardando…' : categoria().active ? 'Confirmar y desactivar' : 'Confirmar y activar' }}</button></div>
        }
        @case ('eliminar') {
          <h2 id="titulo-categoria-eliminar">Eliminar categoría</h2>
          <p>{{ categoria().name }}</p>
          <p>Solo se puede eliminar si no tiene productos asociados, activos o inactivos, ni otras relaciones que lo impidan. No se eliminarán productos ni historial.</p>
          @if (error()) { <p class="aviso error" role="alert">{{ error() }}</p> }
          <div class="botones"><button type="button" class="secundario" [disabled]="ocupado()" (click)="cerrarDialogo()">Cancelar</button>
            @if (conProductos()) {
              @if (categoria().active) { <button type="button" class="principal" [disabled]="ocupado()" (click)="desactivarPorProductos()">{{ ocupado() ? 'Desactivando…' : 'Desactivar en su lugar' }}</button> }
            } @else { <button type="button" class="peligro" [disabled]="ocupado()" (click)="eliminar()">{{ ocupado() ? 'Eliminando…' : 'Eliminar categoría' }}</button> }
          </div>
        }
      }
    </dialog>
  `,
  styleUrl: './admin-producto-acciones.component.scss',
})
export class AdminCategoriaAccionesComponent {
  readonly token = input.required<string>();
  readonly modo = input.required<ModoAccionCategoria>();
  readonly categoria = input.required<AdminCategoryView>();
  readonly cerrar = output<void>();
  readonly cambiado = output<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  readonly dialogo = viewChild<ElementRef<HTMLDialogElement>>('dialogo');
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly errorNombre = signal('');
  readonly conProductos = signal(false);
  private readonly servicio = new AdminCategoriasService(() => this.token());
  private cerrado = false;

  constructor() {
    afterNextRender(() => {
      const elemento = this.dialogo()?.nativeElement;
      if (elemento) {
        if (typeof elemento.showModal === 'function') elemento.showModal();
        else elemento.setAttribute('open', '');
      }
    });
  }

  cerrarDialogo(): void {
    if (this.ocupado() || this.cerrado) return;
    this.cerrado = true;
    const elemento = this.dialogo()?.nativeElement;
    if (elemento) {
      if (typeof elemento.close === 'function') elemento.close();
      else elemento.removeAttribute('open');
    }
    this.cerrar.emit();
  }

  alCancelar(evento: Event): void {
    if (this.ocupado()) evento.preventDefault();
  }

  alCerrarNativo(): void {
    if (this.cerrado) return;
    this.cerrado = true;
    this.cerrar.emit();
  }

  private finalizar(mensaje: string): void {
    this.cerrado = true;
    const elemento = this.dialogo()?.nativeElement;
    if (elemento) {
      if (typeof elemento.close === 'function') elemento.close();
      else elemento.removeAttribute('open');
    }
    this.cambiado.emit(mensaje);
    this.cerrar.emit();
  }

  private fallo(error: unknown): void {
    if (error instanceof ErrorCategoriasApi && error.estado === 401) {
      this.cerrado = true;
      this.sesionVencida.emit();
      this.cerrar.emit();
      return;
    }
    if (error instanceof ErrorCategoriasApi && error.estado === 409 && error.codigo === 'nombre_duplicado') {
      this.errorNombre.set(mensajeCategorias(error));
    } else {
      this.error.set(mensajeCategorias(error));
    }
  }

  private async ejecutar(trabajo: () => Promise<void>): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.errorNombre.set('');
    try {
      await trabajo();
    } catch (error) {
      this.fallo(error);
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  async revisarEdicion(evento: Event): Promise<void> {
    evento.preventDefault();
    if (this.ocupado()) return;
    this.error.set('');
    this.errorNombre.set('');
    const datos = new FormData(evento.target as HTMLFormElement);
    const nombre = String(datos.get('nombre') ?? '').trim();
    const descripcion = String(datos.get('descripcion') ?? '').trim();
    if (!nombreCategoriaValido(nombre)) {
      this.errorNombre.set('El nombre es obligatorio y admite hasta 100 caracteres sin caracteres de control.');
      return;
    }
    if (!descripcionCategoriaValida(descripcion)) {
      this.error.set('La descripción excede la longitud permitida o contiene caracteres de control.');
      return;
    }
    const cambios: CambiosCategoria = {};
    if (nombre !== this.categoria().name) cambios.nombre = nombre;
    if (descripcion !== (this.categoria().description ?? '').trim()) cambios.descripcion = descripcion || null;
    if (!Object.keys(cambios).length) {
      this.error.set('No hay cambios para guardar.');
      return;
    }
    await this.ejecutar(async () => {
      const resultado = await this.servicio.editar(this.categoria().id, cambios);
      this.finalizar(resultado.cambio ? 'Categoría actualizada según el servidor.' : 'El servidor confirmó que la categoría ya tenía esos datos; no hubo cambios.');
    });
  }

  async cambiarEstado(): Promise<void> {
    const activar = !this.categoria().active;
    await this.ejecutar(async () => {
      await this.servicio.editar(this.categoria().id, { activo: activar });
      this.finalizar(activar ? 'Categoría activada.' : 'Categoría desactivada.');
    });
  }

  async eliminar(): Promise<void> {
    await this.ejecutar(async () => {
      try {
        await this.servicio.eliminar(this.categoria().id);
        this.finalizar('Categoría eliminada.');
      } catch (error) {
        if (error instanceof ErrorCategoriasApi && error.estado === 409 && error.codigo === 'con_productos') this.conProductos.set(true);
        throw error;
      }
    });
  }

  async desactivarPorProductos(): Promise<void> {
    if (!this.categoria().active) return;
    await this.ejecutar(async () => {
      await this.servicio.editar(this.categoria().id, { activo: false });
      this.finalizar('Categoría desactivada.');
    });
  }
}
