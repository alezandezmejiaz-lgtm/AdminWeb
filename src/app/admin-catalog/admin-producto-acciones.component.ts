import { Component, ElementRef, afterNextRender, computed, input, output, signal, viewChild } from '@angular/core';
import type { AdminCategoryView, AdminProductView } from './admin-catalog.component';
import { AdminProductosService, CambiosProducto, ErrorProductosApi, PaginaHistorialPrecios, esDescripcionValida, esNombreValido, esPrecioValido, leerImagenWebp, mensajeProductos, precioACentimos, precioDeNumero } from './admin-productos.service';

export type ModoAccionProducto = 'editar' | 'eliminar' | 'estado' | 'historial';

@Component({
  selector: 'app-admin-producto-acciones',
  standalone: true,
  imports: [],
  templateUrl: './admin-producto-acciones.component.html',
  styleUrl: './admin-producto-acciones.component.scss',
})
export class AdminProductoAccionesComponent {
  readonly token = input.required<string>();
  readonly modo = input.required<ModoAccionProducto>();
  readonly producto = input.required<AdminProductView>();
  readonly categorias = input<readonly AdminCategoryView[]>([]);
  readonly cerrar = output<void>();
  readonly cambiado = output<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminProductosService(() => this.token());
  readonly dialogo = viewChild<ElementRef<HTMLDialogElement>>('dialogo');
  readonly ocupado = signal(false);
  readonly error = signal('');
  readonly pendiente = signal<{ cambios: CambiosProducto; anterior: string; nuevo: string } | null>(null);
  readonly conHistorial = signal(false);
  readonly historial = signal<PaginaHistorialPrecios | null>(null);
  readonly estadoHistorial = signal<'cargando' | 'listo' | 'error'>('cargando');
  readonly precioActual = computed(() => precioDeNumero(this.producto().priceUsd));
  readonly categoriasDisponibles = computed(() => this.categorias().filter(c => c.active || c.id === this.producto().categoryId));
  readonly ultimaPagina = computed(() => Math.max(1, Math.ceil((this.historial()?.paginacion.total ?? 0) / (this.historial()?.paginacion.limite || 20))));
  private cerrado = false;

  constructor() {
    afterNextRender(() => {
      const elemento = this.dialogo()?.nativeElement;
      if (elemento) {
        if (typeof elemento.showModal === 'function') elemento.showModal();
        else elemento.setAttribute('open', '');
      }
      if (this.modo() === 'historial') void this.cargarHistorial(1);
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
    if (error instanceof ErrorProductosApi && error.estado === 401) {
      this.cerrado = true;
      this.sesionVencida.emit();
      this.cerrar.emit();
      return;
    }
    this.error.set(mensajeProductos(error));
  }

  private async ejecutar(trabajo: () => Promise<void>): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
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
    const formulario = evento.target as HTMLFormElement;
    const datos = new FormData(formulario);
    const actual = this.producto();
    const nombre = String(datos.get('nombre') ?? '').trim();
    const idCategoria = String(datos.get('idCategoria') ?? '');
    const precio = String(datos.get('precio') ?? '').trim();
    const presentacion = String(datos.get('presentacion') ?? '').trim();
    const descripcion = String(datos.get('descripcion') ?? '').trim();
    const marca = String(datos.get('marca') ?? '').trim();
    const archivo = (formulario.elements.namedItem('imagen') as HTMLInputElement | null)?.files?.[0];
    const cambios: CambiosProducto = {};
    if (!esNombreValido(nombre, 150)) { this.error.set('El nombre es obligatorio y admite hasta 150 caracteres sin caracteres de control.'); return; }
    if (nombre !== actual.name) cambios.nombre = nombre;
    if (!idCategoria || !this.categoriasDisponibles().some(c => c.id === idCategoria)) { this.error.set('Seleccione una categoría activa.'); return; }
    if (idCategoria !== actual.categoryId) cambios.idCategoria = idCategoria;
    if (!esPrecioValido(precio)) { this.error.set('El precio debe ser mayor que cero, con máximo dos decimales (use punto).'); return; }
    const nuevoCentimos = precioACentimos(precio);
    const actualCentimos = precioACentimos(this.precioActual());
    if (nuevoCentimos !== actualCentimos) cambios.precio = precio;
    if (presentacion !== '') {
      if (!esNombreValido(presentacion, 100)) { this.error.set('La presentación admite hasta 100 caracteres sin caracteres de control.'); return; }
      cambios.presentacion = presentacion;
    }
    if (datos.has('quitar_descripcion')) cambios.descripcion = null;
    else if (descripcion !== '') {
      if (!esDescripcionValida(descripcion)) { this.error.set('La descripción admite hasta 1000 caracteres sin caracteres de control.'); return; }
      cambios.descripcion = descripcion;
    }
    if (datos.has('quitar_marca')) cambios.marca = null;
    else if (marca !== '') {
      if (!esNombreValido(marca, 100)) { this.error.set('La marca admite hasta 100 caracteres sin caracteres de control.'); return; }
      cambios.marca = marca;
    }
    if (archivo && archivo.size > 0) {
      try {
        cambios.imagenBase64 = await leerImagenWebp(archivo);
      } catch (error) {
        this.error.set(mensajeProductos(error));
        return;
      }
    }
    if (!Object.keys(cambios).length) { this.error.set('No hay cambios para guardar.'); return; }
    if (cambios.precio !== undefined) {
      this.pendiente.set({ cambios, anterior: this.precioActual(), nuevo: cambios.precio });
      return;
    }
    await this.enviarEdicion(cambios);
  }

  volverAEditar(): void {
    if (this.ocupado()) return;
    this.pendiente.set(null);
  }

  async confirmarPrecio(): Promise<void> {
    const pendiente = this.pendiente();
    if (!pendiente || this.ocupado()) return;
    await this.enviarEdicion(pendiente.cambios);
  }

  private async enviarEdicion(cambios: CambiosProducto): Promise<void> {
    await this.ejecutar(async () => {
      try {
        const resultado = await this.servicio.editar(this.producto().id, cambios);
        this.finalizar(resultado.cambio ? 'Producto actualizado según el servidor.' : 'El servidor confirmó que el producto ya tenía esos datos; no hubo cambios.');
      } catch (error) {
        this.pendiente.set(null);
        throw error;
      }
    });
  }

  async eliminar(): Promise<void> {
    await this.ejecutar(async () => {
      try {
        await this.servicio.eliminar(this.producto().id);
        this.finalizar('Producto eliminado.');
      } catch (error) {
        if (error instanceof ErrorProductosApi && error.estado === 409 && error.codigo === 'con_historial') this.conHistorial.set(true);
        throw error;
      }
    });
  }

  async cambiarEstado(): Promise<void> {
    const activar = !this.producto().active;
    await this.ejecutar(async () => {
      await this.servicio.cambiarEstado(this.producto().id, activar);
      this.finalizar(activar ? 'Producto activado.' : 'Producto desactivado.');
    });
  }

  async desactivarPorHistorial(): Promise<void> {
    if (!this.producto().active) return;
    await this.ejecutar(async () => {
      await this.servicio.cambiarEstado(this.producto().id, false);
      this.finalizar('Producto desactivado.');
    });
  }

  async cargarHistorial(pagina: number): Promise<void> {
    this.estadoHistorial.set('cargando');
    this.error.set('');
    try {
      this.historial.set(await this.servicio.historialPrecios(this.producto().id, pagina));
      this.estadoHistorial.set('listo');
    } catch (error) {
      this.historial.set(null);
      this.estadoHistorial.set('error');
      this.fallo(error);
    }
  }

  cambiarPagina(pagina: number): void {
    if (this.estadoHistorial() === 'cargando' || pagina < 1 || pagina > this.ultimaPagina()) return;
    void this.cargarHistorial(pagina);
  }

  fecha(valor: string): string {
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(instante);
  }
}
