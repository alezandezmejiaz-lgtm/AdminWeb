import { CurrencyPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, effect, inject, input, output, signal } from '@angular/core';
import { AdminProductoAccionesComponent, ModoAccionProducto } from './admin-producto-acciones.component';
import { AdminCategoriaAccionesComponent, ModoAccionCategoria } from './admin-categoria-acciones.component';
import { AdminProductosService, ErrorProductosApi, mensajeProductos } from './admin-productos.service';
import { EventosCatalogoService } from '../panel/eventos-catalogo.service';

/** Modelos de presentación; no representan contratos de la API ni autorizan operaciones. */
export interface AdminProductView {
  readonly id: string;
  readonly name: string;
  readonly categoryId: string;
  readonly categoryName: string;
  readonly priceUsd: number;
  readonly active: boolean;
  readonly imageUrl?: string | null;
}

export interface AdminCategoryView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly active: boolean;
  /** Solo mostrar el total cuando proceda de una consulta autorizada y completa. */
  readonly productCount?: number;
}

export interface AdminStockView {
  readonly productId: string;
  readonly productName: string;
  readonly available: number;
  readonly minimum: number;
}

type Section = 'productos' | 'categorias' | 'inventario';
type StateFilter = 'todos' | 'activos' | 'inactivos';
type StockFilter = 'todos' | 'bajos' | 'agotados';
type CatalogLoadState = 'idle' | 'loading' | 'ready' | 'error' | 'forbidden';
type StockStatus = 'error' | 'agotado' | 'bajo' | 'disponible';

/** Unidad aislada: el contenedor autorizado aporta los datos; aquí nunca se consulta ni se modifica stock. */
@Component({
  selector: 'app-admin-catalog',
  standalone: true,
  imports: [CurrencyPipe, AdminProductoAccionesComponent, AdminCategoriaAccionesComponent],
  template: `
    <section class="management" aria-labelledby="catalog-title">
      <header class="heading">
        <div>
          <p class="context">Licorería Junín Currinchero · Administración</p>
          <h1 id="catalog-title">Productos, categorías e inventario</h1>
          <p>Registros guardados en la base de datos.</p>
        </div>
      </header>

      @switch (loadState()) {
        @case ('idle') { <p class="notice" role="status">Consulta sin conectar. La información se mostrará cuando exista una integración autorizada.</p> }
        @case ('loading') { <p class="notice" role="status">Cargando registros autorizados…</p> }
        @case ('error') { <p class="notice error" role="alert">No se pudieron cargar los registros. Intente nuevamente desde el módulo autorizado.</p> }
        @case ('forbidden') { <p class="notice error" role="alert">No tiene autorización para consultar estos registros.</p> }
      }

      @if (loadState() === 'ready') {
      @if (nuevos()) { <p class="notice" role="status">Hay cambios nuevos. Termine o cierre la edición para actualizar el listado.</p> }
      <nav class="sections" aria-label="Secciones de gestión">
        <button type="button" [attr.aria-pressed]="section() === 'productos'" (click)="choose('productos')">Productos</button>
        <button type="button" [attr.aria-pressed]="section() === 'categorias'" (click)="choose('categorias')">Categorías</button>
        <button type="button" [attr.aria-pressed]="section() === 'inventario'" (click)="choose('inventario')">Inventario</button>
      </nav>

      <div class="toolbar">
        <div class="field search">
          <label for="catalog-search">Buscar {{ section() === 'inventario' ? 'producto en inventario' : section() === 'categorias' ? 'categoría' : 'producto' }}</label>
          <input id="catalog-search" type="search" autocomplete="off" [value]="search()" (input)="updateSearch($event)" placeholder="Escriba un nombre" />
        </div>
        <div class="field">
          <label for="catalog-filter">{{ section() === 'inventario' ? 'Existencias' : 'Estado' }}</label>
          @if (section() === 'inventario') {
            <select id="catalog-filter" [value]="stockFilter()" (change)="updateStockFilter($event)">
              <option value="todos">Todos</option>
              <option value="bajos">Stock bajo</option>
              <option value="agotados">Agotados</option>
            </select>
          } @else {
            <select id="catalog-filter" [value]="stateFilter()" (change)="updateStateFilter($event)">
              <option value="todos">Todos</option>
              <option value="activos">Activos</option>
              <option value="inactivos">Inactivos</option>
            </select>
          }
        </div>
        @if (section() === 'productos') {
          <div class="field">
            <label for="catalog-category">Categoría</label>
            <select id="catalog-category" [value]="categoryFilter()" (change)="updateCategoryFilter($event)">
              <option value="">Todas</option>
              @for (category of categories(); track category.id) {
                <option [value]="category.id">{{ category.name }}</option>
              }
            </select>
          </div>
        }
      </div>

      @switch (section()) {
        @case ('productos') {
          <h2>Productos <small>{{ visibleProducts().length }} en esta consulta</small></h2>
          @if (token()) {
            @if (estadoDestacados() === 'listo') {
              <p class="destacados-contador" role="status">Destacados: {{ destacados().length }} de 8</p>
              @if (destacados().length === 8) { <p class="notice limite" role="status">Llegó al límite de 8 destacados. Quite uno para destacar otro.</p> }
            } @else if (estadoDestacados() === 'cargando') {
              <p class="notice" role="status">Cargando productos destacados…</p>
            } @else if (estadoDestacados() === 'error') {
              <p class="notice error" role="alert">{{ errorDestacados() }} <button type="button" (click)="recargarDestacados()">Reintentar consulta</button></p>
            }
          }
          @if (visibleProducts().length) {
            <div class="table-scroll" role="region" aria-label="Listado de productos" tabindex="0">
              <table><thead><tr><th scope="col">Producto</th><th scope="col">Categoría</th><th scope="col">Precio</th><th scope="col">Estado</th>@if (token()) { <th scope="col">Acciones</th> }</tr></thead>
                <tbody>@for (product of visibleProducts(); track product.id) {
                  <tr><th scope="row"><span class="producto-nombre">@if (product.imageUrl && !imagenFallida(product)) { <img class="miniatura" [src]="product.imageUrl" [alt]="product.name" width="48" height="48" loading="lazy" (error)="marcarImagenFallida(product)" /> } @else { <span class="miniatura sin-imagen" role="img" aria-label="Sin imagen">Sin imagen</span> }<span>{{ product.name }}</span></span></th><td>{{ product.categoryName }}</td><td>{{ product.priceUsd | currency:'USD':'symbol':'1.2-2' }}</td><td><span class="status" [class.inactive]="!product.active">{{ product.active ? 'Activo' : 'Inactivo' }}</span> <button type="button" class="cambiar-estado" (click)="cambiarEstado(product)">{{ product.active ? 'Desactivar' : 'Activar' }}</button></td>@if (token()) { <td class="acciones-producto"><button type="button" class="accion-destacar" [attr.aria-label]="(destacados().includes(product.id) ? 'Quitar de destacados ' : 'Destacar ') + product.name" [attr.aria-pressed]="destacados().includes(product.id)" [disabled]="estadoDestacados() !== 'listo' || ocupandoDestacados() || (!destacados().includes(product.id) && (destacados().length === 8 || !product.active))" (click)="alternarDestacado(product)">{{ destacados().includes(product.id) ? 'Quitar de destacados' : 'Destacar' }}</button> <button type="button" class="accion-editar" [attr.aria-label]="'Editar ' + product.name" (click)="abrirAccion('editar', product)">Editar</button> <button type="button" class="accion-eliminar" [attr.aria-label]="'Eliminar ' + product.name" (click)="abrirAccion('eliminar', product)">Eliminar</button> <button type="button" class="accion-historial" [attr.aria-label]="'Historial de precios de ' + product.name" (click)="abrirAccion('historial', product)">Historial de precios</button></td> }</tr>
                }</tbody>
              </table>
            </div>
          } @else { <p class="empty" role="status">{{ products().length ? 'Ningún producto coincide con los filtros. Cambie la búsqueda o los filtros.' : noDataMessage }}</p> }
        }
        @case ('categorias') {
          <h2>Categorías <small>{{ visibleCategories().length }} en esta consulta</small></h2>
          @if (visibleCategories().length) {
            <div class="table-scroll" role="region" aria-label="Listado de categorías" tabindex="0">
              <table><thead><tr><th scope="col">Categoría</th><th scope="col">Descripción</th><th scope="col">Productos registrados</th><th scope="col">Estado</th>@if (token()) { <th scope="col">Acciones</th> }</tr></thead>
                <tbody>@for (category of visibleCategories(); track category.id) {
                  <tr><th scope="row">{{ category.name }}</th><td>{{ category.description || 'Sin descripción' }}</td><td>{{ category.productCount ?? 'No disponible' }}</td><td><span class="status" [class.inactive]="!category.active">{{ category.active ? 'Activa' : 'Inactiva' }}</span></td>@if (token()) { <td class="acciones-producto"><button type="button" [attr.aria-label]="'Editar ' + category.name" (click)="abrirAccionCategoria('editar', category)">Editar</button> <button type="button" [attr.aria-label]="(category.active ? 'Desactivar ' : 'Activar ') + category.name" (click)="abrirAccionCategoria('estado', category)">{{ category.active ? 'Desactivar' : 'Activar' }}</button> <button type="button" [attr.aria-label]="'Eliminar ' + category.name" (click)="abrirAccionCategoria('eliminar', category)">Eliminar</button></td> }</tr>
                }</tbody>
              </table>
            </div>
          } @else { <p class="empty" role="status">{{ categories().length ? 'Ninguna categoría coincide con los filtros. Cambie la búsqueda o los filtros.' : noDataMessage }}</p> }
        }
        @case ('inventario') {
          <h2>Inventario <small>{{ visibleStock().length }} en esta consulta</small></h2>
          <p class="hint">Existencias informativas. Las entradas, salidas, ajustes y movimientos requieren servicios autorizados del Backend.</p>
          @if (invalidStockCount() > 0) {
            <p class="notice error" role="alert">Hay {{ invalidStockCount() }} registro(s) de inventario con datos inconsistentes. Verifique la información en el servicio autorizado; no se consideran stock bajo ni agotado.</p>
          }
          @if (visibleStock().length) {
            <div class="table-scroll" role="region" aria-label="Existencias por producto" tabindex="0">
              <table><thead><tr><th scope="col">Producto</th><th scope="col">Disponible</th><th scope="col">Mínimo</th><th scope="col">Situación</th></tr></thead>
                <tbody>@for (item of visibleStock(); track item.productId) {
                  <tr><th scope="row">{{ item.productName }}</th><td>{{ item.available }}</td><td>{{ item.minimum }}</td><td><span class="status" [class.warning]="stockStatus(item) === 'bajo' || stockStatus(item) === 'agotado'" [class.invalid]="stockStatus(item) === 'error'">{{ stockLabel(item) }}</span></td></tr>
                }</tbody>
              </table>
            </div>
          } @else { <p class="empty" role="status">{{ stock().length ? 'Ningún producto coincide con los filtros. Cambie la búsqueda o los filtros.' : noDataMessage }}</p> }
        }
      }
      }
      @if (accion(); as actual) {
        <app-admin-producto-acciones [token]="token()" [modo]="actual.modo" [producto]="actual.producto" [categorias]="categories()" (cerrar)="cerrarAccion()" (cambiado)="alCambiar($event)" (sesionVencida)="sessionExpired.emit()" (confirmando)="busy.emit($event)" />
      }
      @if (accionCategoria(); as actual) {
        <app-admin-categoria-acciones [token]="token()" [modo]="actual.modo" [categoria]="actual.categoria" (cerrar)="cerrarAccionCategoria()" (cambiado)="alCambiar($event)" (sesionVencida)="sessionExpired.emit()" (confirmando)="busy.emit($event)" />
      }
    </section>
  `,
  styleUrl: './admin-catalog.component.scss',
})
export class AdminCatalogComponent implements OnInit, OnDestroy {
  private readonly eventos = inject(EventosCatalogoService);
  private cancelarEventos?: () => void;
  readonly products = input<readonly AdminProductView[]>([]);
  /** Solicita activar o desactivar; el contenedor llama al Backend, que autoriza la operación. */
  readonly toggleProduct = output<{ id: string; active: boolean }>();
  readonly token = input('');
  readonly catalogChanged = output<string>();
  readonly actualizar = output<void>();
  readonly sessionExpired = output<void>();
  readonly busy = output<boolean>();
  readonly accion = signal<{ modo: ModoAccionProducto; producto: AdminProductView } | null>(null);
  readonly accionCategoria = signal<{ modo: ModoAccionCategoria; categoria: AdminCategoryView } | null>(null);
  readonly categories = input<readonly AdminCategoryView[]>([]);
  readonly stock = input<readonly AdminStockView[]>([]);
  /** El contenedor debe indicar 'ready' solo tras una consulta autorizada; no es una comprobación de permisos. */
  readonly loadState = input<CatalogLoadState>('idle');
  readonly noDataMessage = 'No hay registros en esta consulta.';

  readonly section = signal<Section>('productos');
  readonly search = signal('');
  readonly stateFilter = signal<StateFilter>('todos');
  readonly stockFilter = signal<StockFilter>('todos');
  readonly categoryFilter = signal('');
  readonly destacados = signal<string[]>([]);
  readonly estadoDestacados = signal<'sin_consulta' | 'cargando' | 'listo' | 'error'>('sin_consulta');
  readonly errorDestacados = signal('');
  readonly ocupandoDestacados = signal(false);
  readonly imagenesFallidas = signal<ReadonlyMap<string, string>>(new Map());
  readonly nuevos = signal(false);
  private generacionDestacados = 0;

  imagenFallida(producto: AdminProductView): boolean {
    return this.imagenesFallidas().get(producto.id) === producto.imageUrl;
  }

  marcarImagenFallida(producto: AdminProductView): void {
    if (producto.imageUrl) this.imagenesFallidas.update(actual => new Map(actual).set(producto.id, producto.imageUrl!));
  }

  constructor() {
    effect(() => {
      const token = this.token();
      const estado = this.loadState();
      const generacion = ++this.generacionDestacados;
      this.destacados.set([]);
      this.estadoDestacados.set('sin_consulta');
      if (token && estado === 'ready') void this.cargarDestacados(token, generacion);
    });
  }

  ngOnInit(): void {
    if (this.token()) this.cancelarEventos = this.eventos.escuchar('catalogo', () => {
      if (this.accion() || this.accionCategoria()) this.nuevos.set(true);
      else {
        this.actualizar.emit();
        this.recargarDestacados();
      }
    });
  }

  ngOnDestroy(): void { this.cancelarEventos?.(); }

  cerrarAccion(): void {
    this.accion.set(null);
    this.aplicarPendientes();
  }

  cerrarAccionCategoria(): void {
    this.accionCategoria.set(null);
    this.aplicarPendientes();
  }

  private aplicarPendientes(): void {
    if (!this.nuevos()) return;
    this.nuevos.set(false);
    this.actualizar.emit();
    this.recargarDestacados();
  }

  private async cargarDestacados(token: string, generacion: number): Promise<void> {
    this.estadoDestacados.set('cargando');
    this.errorDestacados.set('');
    try {
      const ids = await new AdminProductosService(() => token).obtenerDestacados();
      if (generacion !== this.generacionDestacados) return;
      this.destacados.set(ids);
      this.estadoDestacados.set('listo');
    } catch (error) {
      if (generacion !== this.generacionDestacados) return;
      if (error instanceof ErrorProductosApi && error.estado === 401) this.sessionExpired.emit();
      this.errorDestacados.set(mensajeProductos(error));
      this.estadoDestacados.set('error');
    }
  }

  recargarDestacados(): void {
    if (!this.token() || this.loadState() !== 'ready' || this.ocupandoDestacados()) return;
    void this.cargarDestacados(this.token(), ++this.generacionDestacados);
  }

  async alternarDestacado(producto: AdminProductView): Promise<void> {
    if (!this.token() || this.loadState() !== 'ready' || this.estadoDestacados() !== 'listo' || this.ocupandoDestacados()) return;
    const actual = this.destacados();
    const marcado = actual.includes(producto.id);
    if (!marcado && (!producto.active || actual.length >= 8)) return;
    const ids = marcado ? actual.filter(id => id !== producto.id) : [...actual, producto.id];
    const generacion = this.generacionDestacados;
    const token = this.token();
    this.ocupandoDestacados.set(true);
    this.busy.emit(true);
    try {
      const confirmado = await new AdminProductosService(() => token).guardarDestacados(ids);
      if (generacion !== this.generacionDestacados) return;
      this.destacados.set(confirmado);
      this.catalogChanged.emit(marcado ? 'Producto quitado de destacados.' : 'Producto destacado.');
    } catch (error) {
      if (generacion !== this.generacionDestacados) return;
      if (error instanceof ErrorProductosApi && error.estado === 401) this.sessionExpired.emit();
      this.errorDestacados.set(mensajeProductos(error));
      this.estadoDestacados.set('error');
    } finally {
      this.ocupandoDestacados.set(false);
      this.busy.emit(false);
    }
  }

  readonly visibleProducts = computed(() => this.products().filter(product =>
    this.matches(product.name) &&
    (this.categoryFilter() === '' || product.categoryId === this.categoryFilter()) &&
    (this.stateFilter() === 'todos' || product.active === (this.stateFilter() === 'activos'))
  ));
  readonly visibleCategories = computed(() => this.categories().filter(category =>
    this.matches(category.name) &&
    (this.stateFilter() === 'todos' || category.active === (this.stateFilter() === 'activos'))
  ));
  readonly visibleStock = computed(() => this.stock().filter(item =>
    this.matches(item.productName) &&
    (this.stockFilter() === 'todos' ||
      (this.stockFilter() === 'agotados' ? this.stockStatus(item) === 'agotado' : this.stockStatus(item) === 'bajo'))
  ));
  readonly invalidStockCount = computed(() => this.stock().filter(item => this.stockStatus(item) === 'error').length);

  stockStatus(item: AdminStockView): StockStatus {
    if (!Number.isSafeInteger(item.available) || !Number.isSafeInteger(item.minimum) || item.available < 0 || item.minimum < 0) {
      return 'error';
    }
    if (item.available === 0) return 'agotado';
    if (item.available <= item.minimum) return 'bajo';
    return 'disponible';
  }

  stockLabel(item: AdminStockView): string {
    const labels: Record<StockStatus, string> = {
      error: 'Dato inconsistente',
      agotado: 'Agotado',
      bajo: 'Stock bajo',
      disponible: 'Disponible',
    };
    return labels[this.stockStatus(item)];
  }

  abrirAccion(modo: ModoAccionProducto, producto: AdminProductView): void {
    if (this.accion() === null && this.accionCategoria() === null) this.accion.set({ modo, producto });
  }

  abrirAccionCategoria(modo: ModoAccionCategoria, categoria: AdminCategoryView): void {
    if (this.token() && this.accion() === null && this.accionCategoria() === null) this.accionCategoria.set({ modo, categoria });
  }

  cambiarEstado(producto: AdminProductView): void {
    if (this.token()) this.abrirAccion('estado', producto);
    else this.toggleProduct.emit({ id: producto.id, active: !producto.active });
  }

  alCambiar(mensaje: string): void {
    this.catalogChanged.emit(mensaje);
  }

  choose(section: Section): void {
    this.section.set(section);
    this.search.set('');
    this.stateFilter.set('todos');
    this.stockFilter.set('todos');
    this.categoryFilter.set('');
  }

  updateSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.search.set(event.target.value);
  }

  updateStateFilter(event: Event): void {
    if (event.target instanceof HTMLSelectElement && ['todos', 'activos', 'inactivos'].includes(event.target.value)) {
      this.stateFilter.set(event.target.value as StateFilter);
    }
  }

  updateStockFilter(event: Event): void {
    if (event.target instanceof HTMLSelectElement && ['todos', 'bajos', 'agotados'].includes(event.target.value)) {
      this.stockFilter.set(event.target.value as StockFilter);
    }
  }

  updateCategoryFilter(event: Event): void {
    if (event.target instanceof HTMLSelectElement) this.categoryFilter.set(event.target.value);
  }

  private matches(name: string): boolean {
    return name.toLocaleLowerCase('es').includes(this.search().trim().toLocaleLowerCase('es'));
  }
}
