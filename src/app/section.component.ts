import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { SessionService, Usuario } from './session.service';

type Category = { id: number; nombre: string; descripcion?: string | null; activo?: boolean; totalProductos?: number };
type Product = { id: number; nombre: string; precio: string; categoria?: { id: number; nombre: string }; activo?: boolean; stockActual?: number; stockMinimo?: number; descripcion?: string; marca?: string; presentacion?: string; imagenUrl?: string };
type Inventory = { idProducto?: number; producto?: { id: number; nombre: string }; nombre?: string; stockActual: number; stockMinimo: number };
type Listing<T> = { datos: T[]; paginacion?: { pagina: number; limite: number; total: number } };
type Section = 'dashboard' | 'productos' | 'categorias' | 'inventario' | 'usuarios';

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <main class="content">
      <div class="page-heading"><div><span class="eyebrow">PANEL / {{ title() | uppercase }}</span><h1>{{ title() }}</h1><p>{{ description() }}</p></div>
        <div class="page-actions"><button class="button outline" type="button" (click)="load()" [disabled]="loading() || busy()">Actualizar</button>
          @if (section() === 'productos' || section() === 'categorias') { <button class="button primary" type="button" (click)="openCreate()">+ Nuevo {{ section() === 'productos' ? 'producto' : 'categoría' }}</button> }
        </div></div>
      @if (notice()) { <p class="message success" role="status">{{ notice() }}</p> }
      @if (error()) { <p class="message error" role="alert">{{ error() }}</p> }
      @if (section() === 'dashboard') {
        <div class="intro-panel"><div><span class="eyebrow">VISTA GENERAL</span><h2>Bienvenido al panel</h2><p>Estos indicadores se consultan en tiempo real. Las ventas y los pedidos se mostrarán cuando el Backend publique sus rutas administrativas.</p></div><span aria-hidden="true">↗</span></div>
        <div class="metrics">
          <article class="metric"><span>Productos registrados</span><strong>{{ metrics().products === null ? '—' : metrics().products }}</strong><small>{{ metrics().products === null ? 'No disponible o sin permiso' : 'Total del catálogo administrativo' }}</small></article>
          <article class="metric"><span>Categorías</span><strong>{{ metrics().categories === null ? '—' : metrics().categories }}</strong><small>{{ metrics().categories === null ? 'No disponible o sin permiso' : 'Categorías registradas' }}</small></article>
          <article class="metric"><span>Ventas del período</span><strong>—</strong><small>Ruta administrativa aún no disponible</small></article>
          <article class="metric"><span>Pedidos pendientes</span><strong>—</strong><small>Ruta administrativa aún no disponible</small></article>
        </div>
        <div class="panel"><h2>Estado de la información</h2><p>Los valores ausentes no representan cero. El acceso a cada módulo depende de los permisos asignados en el servidor.</p></div>
      } @else if (supported()) {
        @if (section() === 'productos') {
          <div class="toolbar"><label for="search">Buscar productos</label><input id="search" type="search" placeholder="Nombre, marca o presentación" [(ngModel)]="search" (keyup.enter)="applyFilters()" />
            <label for="category-filter">Categoría</label><select id="category-filter" [(ngModel)]="categoryFilter" (change)="applyFilters()"><option value="">Todas</option>@for (cat of categories(); track cat.id) { <option [value]="cat.id">{{ cat.nombre }}</option> }</select>
            <label for="product-state">Estado</label><select id="product-state" [(ngModel)]="productState" (change)="applyFilters()"><option value="">Todos</option><option value="activo">Activo</option><option value="inactivo">Inactivo</option></select><button class="button outline" type="button" (click)="applyFilters()">Buscar</button></div>
        }
        @if (section() === 'inventario') { <div class="toolbar"><label for="stock-state">Existencias</label><select id="stock-state" [(ngModel)]="stockState" (change)="applyFilters()"><option value="">Todos</option><option value="bajo">Stock bajo</option><option value="agotado">Agotados</option></select></div> }
        @if (loading()) { <p class="panel" role="status">Cargando datos del servidor…</p> }
        @else if (rows().length === 0 && !error()) { <div class="panel empty"><span aria-hidden="true">◇</span><h2>Sin resultados</h2><p>No hay registros disponibles para esta consulta.</p></div> }
        @else if (rows().length > 0) {
          <div class="table-panel"><div class="table-header"><strong>{{ title() }}</strong><span>{{ total() }} registro(s)</span></div><div class="table-scroll"><table>
            @switch (section()) {
              @case ('productos') { <thead><tr><th scope="col">Producto</th><th scope="col">Categoría</th><th scope="col">Precio</th><th scope="col">Stock</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
                <tbody>@for (p of products(); track p.id) { <tr><td><strong>{{ p.nombre }}</strong><small>{{ p.marca || 'Sin marca' }}</small></td><td>{{ p.categoria?.nombre || '—' }}</td><td>{{ p.precio | currency:'USD':'symbol':'1.2-2':'es-EC' }}</td><td>{{ p.stockActual ?? '—' }}</td><td><span class="badge" [class.badge-off]="!p.activo">{{ p.activo ? 'Activo' : 'Inactivo' }}</span></td><td><button class="text-button" type="button" (click)="editProduct(p)">Editar</button><button class="text-button danger" type="button" (click)="deleteProduct(p)" [disabled]="busy()">Eliminar / desactivar</button></td></tr> }</tbody> }
              @case ('categorias') { <thead><tr><th scope="col">Categoría</th><th scope="col">Descripción</th><th scope="col">Productos</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
                <tbody>@for (cat of categories(); track cat.id) { <tr><td><strong>{{ cat.nombre }}</strong></td><td>{{ cat.descripcion || '—' }}</td><td>{{ cat.totalProductos ?? '—' }}</td><td><span class="badge" [class.badge-off]="!cat.activo">{{ cat.activo ? 'Activa' : 'Inactiva' }}</span></td><td><button class="text-button" type="button" (click)="editCategory(cat)">Editar</button><button class="text-button danger" type="button" (click)="deleteCategory(cat)" [disabled]="busy()">Eliminar</button></td></tr> }</tbody> }
              @case ('inventario') { <thead><tr><th scope="col">Producto</th><th scope="col">Existencias</th><th scope="col">Mínimo</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
                <tbody>@for (item of inventory(); track item.idProducto || item.producto?.id || $index) { <tr><td><strong>{{ item.producto?.nombre || item.nombre || ('Producto #' + (item.idProducto || item.producto?.id)) }}</strong></td><td>{{ item.stockActual }}</td><td>{{ item.stockMinimo }}</td><td><span class="badge" [class.badge-warning]="item.stockActual <= item.stockMinimo">{{ item.stockActual === 0 ? 'Agotado' : item.stockActual <= item.stockMinimo ? 'Stock bajo' : 'Disponible' }}</span></td><td><button class="text-button" type="button" (click)="editStock(item)">Mínimo</button><button class="text-button" type="button" (click)="openMovement(item)">Movimiento</button><button class="text-button" type="button" (click)="showMovements(item)">Historial</button></td></tr> }</tbody> }
              @case ('usuarios') { <thead><tr><th scope="col">Nombre</th><th scope="col">Correo</th><th scope="col">Teléfono</th><th scope="col">Rol</th><th scope="col">Estado</th></tr></thead>
                <tbody>@for (u of users(); track u.id) { <tr><td><strong>{{ u.nombreCompleto }}</strong></td><td>{{ u.correo }}</td><td>{{ u.telefono }}</td><td>{{ u.rol }}</td><td>{{ u.estado }}</td></tr> }</tbody> }
            }
          </table></div></div>
          @if (section() !== 'categorias') { <div class="pagination"><span>Página {{ page() }} · {{ total() }} registro(s)</span><div><button class="button outline" type="button" [disabled]="page() <= 1 || loading()" (click)="goPage(-1)">Anterior</button><button class="button outline" type="button" [disabled]="page() * 20 >= total() || loading()" (click)="goPage(1)">Siguiente</button></div></div> }
        }
        @if (section() === 'usuarios') { <p class="hint">La asignación de roles, el cambio de estado y la gestión de permisos no están disponibles en el contrato HTTP actual.</p> }
      } @else { <div class="panel empty"><h2>Módulo no disponible</h2><p>No existe un contrato HTTP autorizado para esta sección. No se mostrarán datos de ejemplo.</p></div> }
      @if (formOpen()) {
        <div class="dialog-backdrop"><section class="dialog" role="dialog" aria-modal="true" [attr.aria-label]="formTitle()">
          <div class="dialog-head"><h2>{{ formTitle() }}</h2><button class="icon-button" type="button" aria-label="Cerrar formulario" (click)="closeForm()">×</button></div>
          @if (formMode() === 'categoria') {
            <form (ngSubmit)="saveCategory()"><label for="cat-name">Nombre *</label><input id="cat-name" name="name" required maxlength="150" [(ngModel)]="categoryForm.nombre" />
              <label for="cat-desc">Descripción</label><textarea id="cat-desc" name="description" [(ngModel)]="categoryForm.descripcion"></textarea>
              <label class="check"><input type="checkbox" name="active" [(ngModel)]="categoryForm.activo" /> Categoría activa</label>
              <div class="dialog-actions"><button class="button outline" type="button" (click)="closeForm()">Cancelar</button><button class="button primary" [disabled]="busy()">Guardar categoría</button></div></form>
          } @else if (formMode() === 'producto') {
            <form (ngSubmit)="saveProduct()"><label for="prod-name">Nombre *</label><input id="prod-name" name="nombre" required maxlength="150" [(ngModel)]="productForm.nombre" />
              <label for="prod-category">Categoría *</label><select id="prod-category" name="categoria" required [(ngModel)]="productForm.idCategoria"><option [ngValue]="0">Selecciona una categoría</option>@for (cat of categories(); track cat.id) { <option [ngValue]="cat.id">{{ cat.nombre }}</option> }</select>
              <label for="prod-price">Precio en USD *</label><input id="prod-price" name="precio" type="number" min="0.01" step="0.01" required [(ngModel)]="productForm.precio" />
              <label for="prod-description">Descripción</label><textarea id="prod-description" name="descripcion" [(ngModel)]="productForm.descripcion"></textarea>
              <label for="prod-brand">Marca</label><input id="prod-brand" name="marca" [(ngModel)]="productForm.marca" />
              <label for="prod-presentation">Presentación</label><input id="prod-presentation" name="presentacion" [(ngModel)]="productForm.presentacion" />
              <label for="prod-image">URL de imagen (HTTPS)</label><input id="prod-image" name="imagenUrl" type="url" pattern="https://.*" [(ngModel)]="productForm.imagenUrl" />
              @if (!editingId()) { <label for="prod-minimum">Stock mínimo</label><input id="prod-minimum" name="minimo" type="number" min="0" step="1" [(ngModel)]="productForm.stockMinimo" /> }
              <label class="check"><input type="checkbox" name="activo" [(ngModel)]="productForm.activo" /> Producto activo</label>
              <div class="dialog-actions"><button class="button outline" type="button" (click)="closeForm()">Cancelar</button><button class="button primary" [disabled]="busy() || !categories().length">Guardar producto</button></div></form>
          } @else if (formMode() === 'minimo') {
            <form (ngSubmit)="saveMinimum()"><label for="stock-min">Stock mínimo *</label><input id="stock-min" name="minimum" type="number" min="0" step="1" required [(ngModel)]="minimum" /><div class="dialog-actions"><button class="button outline" type="button" (click)="closeForm()">Cancelar</button><button class="button primary" [disabled]="busy()">Guardar mínimo</button></div></form>
          } @else if (formMode() === 'movimiento') {
            <form (ngSubmit)="saveMovement()"><p class="hint">Cada envío registra un movimiento único. No repitas la operación si la conexión falla hasta comprobar el historial.</p>
              <label for="movement-type">Tipo *</label><select id="movement-type" name="type" [(ngModel)]="movement.tipo"><option value="entrada">Entrada</option><option value="salida">Salida</option><option value="ajuste">Ajuste</option></select>
              <label for="movement-quantity">Cantidad * {{ movement.tipo === 'ajuste' ? '(con signo)' : '(positiva)' }}</label><input id="movement-quantity" name="quantity" type="number" step="1" required [(ngModel)]="movement.cantidad" />
              <label for="movement-reason">Motivo {{ movement.tipo === 'ajuste' ? '*' : '' }}</label><textarea id="movement-reason" name="reason" [required]="movement.tipo === 'ajuste'" [(ngModel)]="movement.motivo"></textarea>
              <div class="dialog-actions"><button class="button outline" type="button" (click)="closeForm()">Cancelar</button><button class="button primary" [disabled]="busy()">Registrar una vez</button></div></form>
          } @else if (formMode() === 'historial') {
            @if (loadingHistory()) { <p role="status">Cargando movimientos…</p> }
            @else if (!history().length) { <p>No hay movimientos registrados.</p> }
            @else { <div class="table-scroll"><table><thead><tr><th>Tipo</th><th>Cantidad</th><th>Motivo</th><th>Fecha</th></tr></thead><tbody>@for (row of history(); track $index) { <tr><td>{{ row['tipo'] }}</td><td>{{ row['cantidad'] }}</td><td>{{ row['motivo'] || '—' }}</td><td>{{ row['fecha'] || row['createdAt'] || '—' }}</td></tr> }</tbody></table></div> }
          }
          @if (formError()) { <p class="message error" role="alert">{{ formError() }}</p> }
        </section></div>
      }
    </main>
  `
})
export class SectionComponent implements OnInit, OnDestroy {
  private readonly api = inject(SessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private subscription?: Subscription;
  ngOnInit(): void { this.subscription = this.route.paramMap.subscribe(params => {
    const name = params.get('section') || 'dashboard';
    this.section.set((['dashboard', 'productos', 'categorias', 'inventario', 'usuarios'] as string[]).includes(name) ? name as Section : 'dashboard');
    this.closeForm(); this.page.set(1); this.search = ''; this.categoryFilter = ''; this.productState = ''; this.stockState = '';
    void this.load();
  }); }
  readonly section = signal<Section>('dashboard');
  readonly title = () => ({ dashboard: 'Dashboard', productos: 'Productos', categorias: 'Categorías', inventario: 'Inventario', usuarios: 'Usuarios y permisos' })[this.section()];
  readonly description = () => ({ dashboard: 'Una mirada clara a la operación de tu negocio.', productos: 'Administra el catálogo y su disponibilidad.', categorias: 'Organiza los productos de tu catálogo.', inventario: 'Controla las existencias y sus movimientos.', usuarios: 'Consulta las cuentas del sistema según tus permisos.' })[this.section()];
  readonly supported = () => true;
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly products = signal<Product[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly inventory = signal<Inventory[]>([]);
  readonly users = signal<Usuario[]>([]);
  readonly metrics = signal<{ products: number | null; categories: number | null }>({ products: null, categories: null });
  readonly page = signal(1);
  readonly total = signal(0);
  search = ''; categoryFilter = ''; productState = ''; stockState = '';
  readonly formOpen = signal(false);
  readonly formMode = signal<'categoria' | 'producto' | 'minimo' | 'movimiento' | 'historial'>('categoria');
  readonly formError = signal('');
  readonly editingId = signal(0);
  readonly history = signal<Record<string, unknown>[]>([]);
  readonly loadingHistory = signal(false);
  categoryForm = { nombre: '', descripcion: '', activo: true };
  productForm = { idCategoria: 0, nombre: '', precio: 0, descripcion: '', marca: '', presentacion: '', imagenUrl: '', activo: true, stockMinimo: 0 };
  minimum = 0;
  movement = { tipo: 'entrada', cantidad: 1, motivo: '' };

  ngOnDestroy(): void { this.subscription?.unsubscribe(); }
  rows(): unknown[] { return ({ productos: this.products(), categorias: this.categories(), inventario: this.inventory(), usuarios: this.users(), dashboard: [] })[this.section()]; }
  formTitle(): string { return ({ categoria: this.editingId() ? 'Editar categoría' : 'Nueva categoría', producto: this.editingId() ? 'Editar producto' : 'Nuevo producto', minimo: 'Actualizar stock mínimo', movimiento: 'Registrar movimiento', historial: 'Historial de movimientos' })[this.formMode()]; }
  applyFilters(): void { this.page.set(1); void this.load(); }
  goPage(direction: number): void { this.page.update(p => p + direction); void this.load(); }

  async load(): Promise<void> {
    const section = this.section();
    this.loading.set(true); this.error.set(''); this.notice.set('');
    try {
      if (section === 'dashboard') {
        const [p, c] = await Promise.allSettled([
          this.api.request<Listing<Product>>('GET', '/admin/productos?pagina=1&limite=1'),
          this.api.request<Listing<Category>>('GET', '/admin/categorias')
        ]);
        this.metrics.set({ products: p.status === 'fulfilled' ? p.value.paginacion?.total ?? null : null, categories: c.status === 'fulfilled' ? c.value.datos.length : null });
        if (p.status === 'rejected' && c.status === 'rejected') this.error.set('No se pudieron consultar los indicadores. Revisa la conexión y tus permisos.');
      } else if (section === 'categorias') {
        const response = await this.api.request<Listing<Category>>('GET', '/admin/categorias');
        this.categories.set(response.datos); this.total.set(response.datos.length);
      } else if (section === 'productos') {
        const params = new URLSearchParams({ pagina: String(this.page()), limite: '20' });
        if (this.search.trim()) params.set('busqueda', this.search.trim());
        if (this.categoryFilter) params.set('categoria', this.categoryFilter);
        if (this.productState) params.set('estado', this.productState);
        const response = await this.api.request<Listing<Product>>('GET', '/admin/productos?' + params);
        this.products.set(response.datos); this.total.set(response.paginacion?.total ?? response.datos.length);
        // Category consultation is a separate permission; retain the list if unavailable.
        try { this.categories.set((await this.api.request<Listing<Category>>('GET', '/admin/categorias')).datos); } catch { this.categories.set([]); }
      } else if (section === 'inventario') {
        const params = new URLSearchParams({ pagina: String(this.page()), limite: '20' });
        if (this.stockState) params.set('estado', this.stockState);
        const response = await this.api.request<Listing<Inventory>>('GET', '/admin/inventario?' + params);
        this.inventory.set(response.datos); this.total.set(response.paginacion?.total ?? response.datos.length);
      } else {
        const response = await this.api.request<Listing<Usuario>>('GET', `/admin/usuarios?pagina=${this.page()}&limite=20`);
        this.users.set(response.datos); this.total.set(response.paginacion?.total ?? response.datos.length);
      }
    } catch (error) {
      this.products.set([]); this.categories.set([]); this.inventory.set([]); this.users.set([]); this.total.set(0);
      this.error.set(error instanceof Error ? error.message : 'No se pudo cargar la información.');
      if (!this.api.user()) void this.router.navigateByUrl('/acceso');
    } finally { this.loading.set(false); }
  }
  closeForm(): void { this.formOpen.set(false); this.formError.set(''); }
  openCreate(): void {
    this.editingId.set(0); this.formError.set('');
    if (this.section() === 'categorias') { this.formMode.set('categoria'); this.categoryForm = { nombre: '', descripcion: '', activo: true }; }
    else { this.formMode.set('producto'); this.productForm = { idCategoria: 0, nombre: '', precio: 0, descripcion: '', marca: '', presentacion: '', imagenUrl: '', activo: true, stockMinimo: 0 }; }
    this.formOpen.set(true);
  }
  editCategory(cat: Category): void { this.editingId.set(cat.id); this.categoryForm = { nombre: cat.nombre, descripcion: cat.descripcion || '', activo: !!cat.activo }; this.formMode.set('categoria'); this.formOpen.set(true); }
  editProduct(p: Product): void { this.editingId.set(p.id); this.productForm = { idCategoria: p.categoria?.id || 0, nombre: p.nombre, precio: Number(p.precio), descripcion: p.descripcion || '', marca: p.marca || '', presentacion: p.presentacion || '', imagenUrl: p.imagenUrl || '', activo: !!p.activo, stockMinimo: p.stockMinimo || 0 }; this.formMode.set('producto'); this.formOpen.set(true); }

  private async mutate(method: string, path: string, body?: object): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true); this.formError.set(''); this.error.set('');
    try { await this.api.request(method, path, body); this.closeForm(); await this.load(); this.notice.set('Operación confirmada por el servidor.'); }
    catch (error) { (this.formOpen() ? this.formError : this.error).set(error instanceof Error ? error.message : 'Operación no completada.'); }
    finally { this.busy.set(false); }
  }
  async saveCategory(): Promise<void> {
    const name = this.categoryForm.nombre.trim();
    if (!name) { this.formError.set('Ingresa el nombre de la categoría.'); return; }
    const body = { ...this.categoryForm, nombre: name };
    await this.mutate(this.editingId() ? 'PATCH' : 'POST', this.editingId() ? `/admin/categorias/${this.editingId()}` : '/admin/categorias', body);
  }
  async saveProduct(): Promise<void> {
    const p = this.productForm;
    if (!p.nombre.trim() || !p.idCategoria || !Number.isFinite(p.precio) || p.precio <= 0 || !Number.isInteger(p.stockMinimo) || p.stockMinimo < 0) { this.formError.set('Revisa nombre, categoría, precio y stock mínimo.'); return; }
    const body = { idCategoria: p.idCategoria, nombre: p.nombre.trim(), precio: Number(p.precio).toFixed(2), descripcion: p.descripcion, marca: p.marca, presentacion: p.presentacion, ...(p.imagenUrl ? { imagenUrl: p.imagenUrl } : {}), activo: p.activo, ...(!this.editingId() ? { stockMinimo: p.stockMinimo } : {}) };
    await this.mutate(this.editingId() ? 'PATCH' : 'POST', this.editingId() ? `/admin/productos/${this.editingId()}` : '/admin/productos', body);
  }
  async deleteCategory(cat: Category): Promise<void> { if (confirm(`¿Eliminar la categoría «${cat.nombre}»? Solo se eliminará si no tiene productos relacionados.`)) await this.mutate('DELETE', `/admin/categorias/${cat.id}`); }
  async deleteProduct(p: Product): Promise<void> { if (confirm(`¿Eliminar o desactivar «${p.nombre}» según las reglas del servidor?`)) await this.mutate('DELETE', `/admin/productos/${p.id}`); }
  private itemId(item: Inventory): number { return item.idProducto || item.producto?.id || 0; }
  editStock(item: Inventory): void { this.editingId.set(this.itemId(item)); this.minimum = item.stockMinimo; this.formMode.set('minimo'); this.formOpen.set(true); }
  async saveMinimum(): Promise<void> { if (!this.editingId() || !Number.isInteger(this.minimum) || this.minimum < 0) { this.formError.set('Ingresa un stock mínimo válido.'); return; } await this.mutate('PATCH', `/admin/inventario/${this.editingId()}`, { stockMinimo: this.minimum }); }
  openMovement(item: Inventory): void { this.editingId.set(this.itemId(item)); this.movement = { tipo: 'entrada', cantidad: 1, motivo: '' }; this.formMode.set('movimiento'); this.formOpen.set(true); }
  async saveMovement(): Promise<void> {
    const { tipo, cantidad, motivo } = this.movement;
    if (!this.editingId() || !Number.isInteger(cantidad) || (tipo === 'ajuste' ? cantidad === 0 || !motivo.trim() : cantidad <= 0)) { this.formError.set('Revisa la cantidad y el motivo obligatorio del ajuste.'); return; }
    if (!confirm('¿Registrar este movimiento? Esta operación no es idempotente y no debe reenviarse.')) return;
    await this.mutate('POST', `/admin/inventario/${this.editingId()}/movimientos`, { tipo, cantidad, ...(motivo.trim() ? { motivo: motivo.trim() } : {}) });
  }
  async showMovements(item: Inventory): Promise<void> {
    const id = this.itemId(item); if (!id) { this.error.set('No se encontró el identificador del producto.'); return; }
    this.history.set([]); this.formError.set(''); this.formMode.set('historial'); this.formOpen.set(true); this.loadingHistory.set(true);
    try { this.history.set((await this.api.request<Listing<Record<string, unknown>>>('GET', `/admin/inventario/${id}/movimientos?pagina=1&limite=20`)).datos); }
    catch (error) { this.formError.set(error instanceof Error ? error.message : 'No se pudo cargar el historial.'); }
    finally { this.loadingHistory.set(false); }
  }
}
