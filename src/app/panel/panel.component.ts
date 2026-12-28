import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { AdminCatalogComponent } from '../admin-catalog/admin-catalog.component';
import type { AdminCategoryView, AdminProductView, AdminStockView } from '../admin-catalog/admin-catalog.component';
import { AdminOrdersComponent } from '../admin-orders/admin-orders.component';
import { AdminUsuariosComponent } from '../admin-usuarios/admin-usuarios.component';
import { AdminInventarioComponent } from '../admin-inventario/admin-inventario.component';
import { AdminConfiguracionComponent } from '../admin-configuracion/admin-configuracion.component';
import { AdminClientesComponent } from '../admin-clientes/admin-clientes.component';
import { AdminDashboardComponent } from '../admin-dashboard/admin-dashboard.component';
import { AdminReportesComponent } from '../admin-reportes/admin-reportes.component';
import { AdminPagosComponent } from '../admin-pagos/admin-pagos.component';
import { AdminNotificacionesComponent } from '../admin-notificaciones/admin-notificaciones.component';
import { PushBeamsAdminService } from '../admin-notificaciones/push-beams-admin.service';
import { AdminIvaComponent } from '../admin-iva/admin-iva.component';
import { AdminVentasComponent } from '../admin-ventas/admin-ventas.component';
import { AdminPerdidasComponent } from '../admin-perdidas/admin-perdidas.component';
import { AdminGastosComponent } from '../admin-gastos/admin-gastos.component';
import { AdminSoporteComponent } from '../admin-soporte/admin-soporte.component';
import { AdminAsistentesConsumoComponent } from '../admin-asistentes-consumo/admin-asistentes-consumo.component';
import { RestablecimientoService, mensajeRestablecimiento } from './restablecimiento.service';

interface Categoria {
  id: string;
  nombre: string;
  descripcion: string;
  activo: boolean;
}

interface Producto {
  id: string;
  idCategoria: string;
  categoria: string;
  nombre: string;
  precio: number;
  activo: boolean;
  stock: number;
  minimo: number;
  imagen_url: string | null;
}

// Productos de demostración: nombre, categoría, presentación, precio, existencias y nombre del archivo.
const DEMOSTRACION: readonly [string, string, string, string, number, string][] = [
  ['Pilsener', 'Cervezas', '600 ml', '1.50', 24, 'pilsener'],
  ['Casillero del Diablo', 'Vinos', '750 ml', '12.50', 8, 'casillero-del-diablo'],
  ['Freixenet Cordon Negro', 'Vinos', '750 ml', '15.00', 5, 'freixenet-cordon-negro'],
  ['Bacardi Carta Blanca', 'Licores', '750 ml', '14.00', 10, 'bacardi-carta-blanca'],
  ['Bombay Sapphire', 'Licores', '750 ml', '28.00', 4, 'bombay-sapphire'],
  ['Johnnie Walker Red Label', 'Licores', '750 ml', '22.00', 6, 'johnnie-walker-red-label'],
  ['Jose Cuervo Especial', 'Licores', '750 ml', '21.00', 3, 'jose-cuervo-especial'],
  ['Smirnoff', 'Licores', '750 ml', '13.00', 7, 'smirnoff'],
  ['Torres 10', 'Licores', '700 ml', '24.00', 0, 'torres-10'],
  ['Cristal Valle de Yunguilla', 'Licores', '750 ml', '8.00', 12, 'cristal-valle-de-yunguilla'],
];

const MENSAJES: Record<string, string> = {
  credenciales_no_validas: 'Correo o contraseña no válidos, o la cuenta no tiene acceso administrativo.',
  demasiados_intentos: 'Demasiados intentos. Espere unos minutos.',
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'La cuenta no tiene permiso para esta operación.',
  ya_existe: 'Ya existe un registro con ese nombre.',
  entrada_invalida: 'Revise los datos ingresados.',
  precio_invalido: 'El precio debe ser mayor que cero, con máximo dos decimales (use punto).',
  existencias_invalidas: 'Las existencias deben ser un número entero entre 0 y 100000.',
  imagen_invalida: 'La fotografía debe ser un archivo WEBP de máximo 500 KB.',
  categoria_no_valida: 'Seleccione una categoría activa.',
  no_disponible: 'El servicio no está disponible.',
};

class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
  ) {
    super(MENSAJES[codigo] ?? 'No se pudo completar la operación.');
  }
}

@Component({
  selector: 'app-panel',
  imports: [AdminCatalogComponent, AdminOrdersComponent, AdminUsuariosComponent, AdminInventarioComponent, AdminConfiguracionComponent, AdminClientesComponent, AdminDashboardComponent, AdminReportesComponent, AdminPagosComponent, AdminNotificacionesComponent, AdminIvaComponent, AdminVentasComponent, AdminPerdidasComponent, AdminGastosComponent, AdminSoporteComponent, AdminAsistentesConsumoComponent],
  templateUrl: './panel.component.html',
  styleUrls: ['./panel.component.scss', './acceso.scss'],
})
export class PanelComponent {
  // La credencial vive solo en memoria: al recargar la página hay que volver a entrar.
  private token = '';
  private readonly push = inject(PushBeamsAdminService);
  // Revelación inicial: una vez por arranque; se omite con movimiento reducido.
  readonly intro = signal(typeof window !== 'undefined' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  private readonly finIntro = setTimeout(() => this.intro.set(false), 3000);
  readonly autenticado = signal(false);
  readonly seccion = signal<'catalogo' | 'producto' | 'categoria' | 'pedidos' | 'usuarios' | 'inventario' | 'configuracion' | 'clientes' | 'dashboard' | 'reportes' | 'pagos' | 'notificaciones' | 'iva' | 'ventas' | 'perdidas' | 'gastos' | 'soporte' | 'asistentes'>(typeof window !== 'undefined' && window.location.pathname === '/asistentes' ? 'asistentes' : typeof window !== 'undefined' && window.location.pathname === '/soporte' ? 'soporte' : typeof window !== 'undefined' && window.location.pathname === '/ventas' ? 'ventas' : typeof window !== 'undefined' && window.location.pathname === '/perdidas' ? 'perdidas' : typeof window !== 'undefined' && window.location.pathname === '/gastos' ? 'gastos' : typeof window !== 'undefined' && window.location.pathname === '/iva' ? 'iva' : typeof window !== 'undefined' && window.location.pathname === '/dashboard' ? 'dashboard' : typeof window !== 'undefined' && window.location.pathname === '/reportes' ? 'reportes' : typeof window !== 'undefined' && window.location.pathname === '/pagos' ? 'pagos' : typeof window !== 'undefined' && window.location.pathname === '/notificaciones' ? 'notificaciones' : typeof window !== 'undefined' && window.location.pathname === '/usuarios' ? 'usuarios' : typeof window !== 'undefined' && window.location.pathname === '/inventario' ? 'inventario' : typeof window !== 'undefined' && window.location.pathname === '/configuracion' ? 'configuracion' : typeof window !== 'undefined' && window.location.pathname === '/clientes' ? 'clientes' : 'catalogo');
  readonly pedidoOcupado = signal(false);
  readonly noLeidasNotificaciones = signal(0);
  readonly etiquetaNotificaciones = computed(() => this.noLeidasNotificaciones() > 0 ? `Notificaciones (${this.noLeidasNotificaciones()})` : 'Notificaciones');
  readonly vistaPrevia = signal('');
  readonly ocupado = signal(false);
  readonly aviso = signal('');
  readonly error = signal('');
  readonly avisoRecuperacion = signal('');
  readonly errorRecuperacion = signal('');
  readonly restableciendo = signal(false);
  private readonly restablecimiento = new RestablecimientoService();
  readonly categorias = signal<Categoria[]>([]);
  readonly productos = signal<Producto[]>([]);
  private recargaEnCurso: Promise<void> | null = null;
  private tokenRecarga = '';

  readonly vistaProductos = computed<AdminProductView[]>(() =>
    this.productos().map((p) => ({
      id: p.id,
      name: p.nombre,
      categoryId: p.idCategoria,
      categoryName: p.categoria,
      priceUsd: p.precio,
      active: p.activo,
      imageUrl: typeof p.imagen_url === 'string' && /^imagenes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i.test(p.imagen_url)
        ? `${new URL('/api/admin/catalogo', window.location.href).origin}/${p.imagen_url}` : null,
    })),
  );
  readonly productosIva = computed(() => this.productos().map((p) => ({ id: p.id, name: p.nombre })));
  readonly productosVenta = computed(() => this.productos().filter((p) => p.activo).map((p) => ({ id: p.id, name: p.nombre, precio: typeof p.precio === 'number' ? p.precio.toFixed(2) : String(p.precio) })));
  readonly vistaCategorias = computed<AdminCategoryView[]>(() =>
    this.categorias().map((c) => ({
      id: c.id,
      name: c.nombre,
      description: c.descripcion,
      active: c.activo,
      productCount: this.productos().filter((p) => p.idCategoria === c.id).length,
    })),
  );
  readonly vistaInventario = computed<AdminStockView[]>(() =>
    this.productos().map((p) => ({ productId: p.id, productName: p.nombre, available: p.stock, minimum: p.minimo })),
  );

  readonly agotados = computed(() => this.productos().filter((p) => p.stock === 0).length);

  ir(seccion: 'catalogo' | 'producto' | 'categoria' | 'pedidos' | 'usuarios' | 'inventario' | 'configuracion' | 'clientes' | 'dashboard' | 'reportes' | 'pagos' | 'notificaciones' | 'iva' | 'ventas' | 'perdidas' | 'gastos' | 'soporte' | 'asistentes'): void {
    if (this.pedidoOcupado()) return;
    if (typeof window !== 'undefined') window.history.pushState(null, '', seccion === 'asistentes' ? '/asistentes' : seccion === 'soporte' ? '/soporte' : seccion === 'ventas' ? '/ventas' : seccion === 'perdidas' ? '/perdidas' : seccion === 'gastos' ? '/gastos' : seccion === 'iva' ? '/iva' : seccion === 'usuarios' ? '/usuarios' : seccion === 'inventario' ? '/inventario' : seccion === 'configuracion' ? '/configuracion' : seccion === 'clientes' ? '/clientes' : seccion === 'dashboard' ? '/dashboard' : seccion === 'reportes' ? '/reportes' : seccion === 'pagos' ? '/pagos' : seccion === 'notificaciones' ? '/notificaciones' : '/');
    this.seccion.set(seccion);
    this.vistaPrevia.set('');
    this.error.set('');
    this.aviso.set('');
  }

  @HostListener('window:popstate')
  alNavegar(): void {
    if (this.pedidoOcupado()) return;
    this.seccion.set(window.location.pathname === '/asistentes' ? 'asistentes' : window.location.pathname === '/soporte' ? 'soporte' : window.location.pathname === '/ventas' ? 'ventas' : window.location.pathname === '/perdidas' ? 'perdidas' : window.location.pathname === '/gastos' ? 'gastos' : window.location.pathname === '/iva' ? 'iva' : window.location.pathname === '/usuarios' ? 'usuarios' : window.location.pathname === '/inventario' ? 'inventario' : window.location.pathname === '/configuracion' ? 'configuracion' : window.location.pathname === '/clientes' ? 'clientes' : window.location.pathname === '/dashboard' ? 'dashboard' : window.location.pathname === '/reportes' ? 'reportes' : window.location.pathname === '/pagos' ? 'pagos' : window.location.pathname === '/notificaciones' ? 'notificaciones' : 'catalogo');
  }

  previsualizar(evento: Event): void {
    const archivo = (evento.target as HTMLInputElement).files?.[0];
    URL.revokeObjectURL(this.vistaPrevia());
    this.vistaPrevia.set(archivo ? URL.createObjectURL(archivo) : '');
  }

  entrar(evento: Event): void {
    evento.preventDefault();
    const formulario = evento.target as HTMLFormElement;
    const datos = new FormData(formulario);
    void this.ejecutar(async () => {
      const { token } = await this.api<{ token: string }>('POST', 'sesion', {
        correo: String(datos.get('correo')),
        contrasena: String(datos.get('contrasena')),
      });
      this.token = token;
      formulario.reset();
      await this.recargar();
      this.autenticado.set(true);
      void this.cargarNoLeidas();
    });
  }

  salir(): void {
    if (this.pedidoOcupado()) return;
    void this.ejecutar(async () => {
      try { await this.push.desactivar(); } catch {}
      await this.api('DELETE', 'sesion').finally(() => this.descartarSesion());
    });
  }

  @HostListener('window:focus')
  alRecuperarFoco(): void { if (this.autenticado()) void this.push.comprobarPermiso(); }

  cambiarEstado({ id, active }: { id: string; active: boolean }): void {
    void this.ejecutar(async () => {
      await this.api('PATCH', `productos/${id}`, { activo: active });
      await this.recargar();
      this.aviso.set(active ? 'Producto activado.' : 'Producto desactivado.');
    });
  }

  actualizarCatalogo(mensaje: string): void {
    void this.ejecutar(async () => {
      await this.recargar();
      this.aviso.set(mensaje);
    });
  }

  actualizarCatalogoExterno(): void {
    if (!this.autenticado() || !this.token || this.seccion() !== 'catalogo') return;
    void this.recargar().catch(error => {
      if (error instanceof ErrorApi && error.codigo === 'sesion_no_valida') this.descartarSesion();
      else this.error.set('No se pudo actualizar el catálogo. Vuelva a consultar.');
    });
  }

  guardarCategoria(evento: Event): void {
    evento.preventDefault();
    const formulario = evento.target as HTMLFormElement;
    const nombre = String(new FormData(formulario).get('nombre'));
    void this.ejecutar(async () => {
      await this.api('POST', 'categorias', { nombre });
      formulario.reset();
      await this.recargar();
      this.aviso.set('Categoría registrada.');
    });
  }

  guardarProducto(evento: Event): void {
    evento.preventDefault();
    const formulario = evento.target as HTMLFormElement;
    const datos = new FormData(formulario);
    void this.ejecutar(async () => {
      await this.api('POST', 'productos', {
        idCategoria: String(datos.get('idCategoria')),
        nombre: String(datos.get('nombre')),
        presentacion: String(datos.get('presentacion')),
        precio: String(datos.get('precio')).trim(),
        stock: Number(datos.get('stock')),
        imagenBase64: await this.leerImagen(datos.get('imagen') as File),
      });
      formulario.reset();
      await this.recargar();
      this.aviso.set('Producto registrado.');
    });
  }

  cargarDemostracion(evento: Event): void {
    const entrada = evento.target as HTMLInputElement;
    const archivos = new Map(Array.from(entrada.files ?? [], (f) => [f.name.toLowerCase(), f]));
    entrada.value = '';
    void this.ejecutar(async () => {
      const faltan = DEMOSTRACION.filter((p) => !archivos.has(`${p[5]}.webp`)).map((p) => `${p[5]}.webp`);
      if (faltan.length) {
        this.error.set(`Seleccione las diez imágenes a la vez. Faltan: ${faltan.join(', ')}`);
        return;
      }
      await this.recargar();
      let creados = 0;
      for (const [nombre, categoria, presentacion, precio, stock, archivo] of DEMOSTRACION) {
        if (this.productos().some((p) => p.nombre === nombre)) continue;
        let idCategoria = this.categorias().find((c) => c.nombre === categoria)?.id;
        if (!idCategoria) {
          idCategoria = (await this.api<{ id: string }>('POST', 'categorias', { nombre: categoria, datoPrueba: true })).id;
          await this.recargar();
        }
        await this.api('POST', 'productos', {
          idCategoria,
          nombre,
          presentacion,
          precio,
          stock,
          datoPrueba: true,
          imagenBase64: await this.leerImagen(archivos.get(`${archivo}.webp`)!),
        });
        creados += 1;
        this.aviso.set(`Registrando productos de demostración: ${creados}`);
      }
      await this.recargar();
      this.aviso.set(`Demostración: ${creados} productos registrados, ${DEMOSTRACION.length - creados} ya existían.`);
    });
  }

  private async ejecutar(trabajo: () => Promise<void>): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    this.aviso.set('');
    try {
      await trabajo();
    } catch (error) {
      if (error instanceof ErrorApi && error.codigo === 'sesion_no_valida') this.descartarSesion();
      this.error.set(error instanceof ErrorApi ? error.message : 'No se pudo conectar con el servicio.');
    } finally {
      this.ocupado.set(false);
    }
  }

  private descartarSesion(): void {
    void this.push.desactivar().catch(() => undefined);
    this.token = '';
    this.pedidoOcupado.set(false);
    this.autenticado.set(false);
    this.seccion.set('catalogo');
    this.categorias.set([]);
    this.productos.set([]);
    this.noLeidasNotificaciones.set(0);
  }

  private async cargarNoLeidas(): Promise<void> {
    try {
      const datos = await this.api<{ no_leidas: number }>('GET', 'notificaciones?pagina=1&limite=1');
      this.noLeidasNotificaciones.set(datos.no_leidas);
    } catch {
      this.noLeidasNotificaciones.set(0);
    }
  }

  private async recargar(): Promise<void> {
    if (this.recargaEnCurso && this.tokenRecarga === this.token) return this.recargaEnCurso;
    const token = this.token;
    const peticion = (async () => {
      const datos = await this.api<{ categorias: Categoria[]; productos: Producto[] }>('GET', 'catalogo');
      if (token !== this.token) return;
      this.categorias.set(datos.categorias);
      this.productos.set(datos.productos);
    })();
    this.tokenRecarga = token;
    this.recargaEnCurso = peticion;
    try { await peticion; } finally { if (this.recargaEnCurso === peticion) this.recargaEnCurso = null; }
  }

  abrirRecuperacion(dialogo: HTMLDialogElement): void {
    this.errorRecuperacion.set('');
    dialogo.showModal();
  }

  cerrarRecuperacion(dialogo: HTMLDialogElement): void {
    dialogo.querySelector('form')?.reset();
    this.errorRecuperacion.set('');
  }

  async restablecer(evento: Event, dialogo: HTMLDialogElement): Promise<void> {
    evento.preventDefault();
    if (this.restableciendo()) return;
    const formulario = evento.target as HTMLFormElement;
    const datos = new FormData(formulario);
    const correo = String(datos.get('correo') ?? '').trim();
    const codigo = String(datos.get('codigo') ?? '');
    const contrasena_nueva = String(datos.get('contrasena_nueva') ?? '');
    const longitud = Array.from(contrasena_nueva).length;
    (formulario.elements.namedItem('codigo') as HTMLInputElement).value = '';
    (formulario.elements.namedItem('contrasena_nueva') as HTMLInputElement).value = '';
    this.errorRecuperacion.set('');
    this.avisoRecuperacion.set('');
    if (longitud < 8 || longitud > 128) {
      this.errorRecuperacion.set('La nueva contraseña debe contener entre 8 y 128 caracteres.');
      return;
    }
    this.restableciendo.set(true);
    try {
      await this.restablecimiento.canjear({ correo, codigo, contrasena_nueva });
      this.avisoRecuperacion.set('Contraseña restablecida. Inicie sesión con su nueva contraseña.');
      dialogo.close();
      this.cerrarRecuperacion(dialogo);
    } catch (error) {
      this.errorRecuperacion.set(mensajeRestablecimiento(error));
    } finally {
      this.restableciendo.set(false);
    }
  }

  credencialPedidos(): string {
    return this.token;
  }

  sesionPedidosVencida(): void {
    this.descartarSesion();
    this.error.set('La sesión terminó. Inicie sesión nuevamente.');
  }

  sesionUsuariosVencida(): void {
    this.descartarSesion();
    this.error.set('La sesión terminó. Inicie sesión nuevamente.');
  }

  private async api<T>(metodo: string, ruta: string, cuerpo?: object): Promise<T> {
    const respuesta = await fetch(`/api/admin/${ruta}`, {
      method: metodo,
      headers: {
        ...(cuerpo && { 'Content-Type': 'application/json' }),
        ...(this.token && { Authorization: `Bearer ${this.token}` }),
      },
      body: cuerpo && JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(15000),
    });
    const contenido = respuesta.status === 204 ? {} : await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new ErrorApi(respuesta.status, (contenido as { error?: string }).error ?? 'no_disponible');
    return contenido as T;
  }

  private leerImagen(archivo: File): Promise<string> {
    if (!archivo || archivo.size > 500 * 1024) return Promise.reject(new ErrorApi(400, 'imagen_invalida'));
    return new Promise((resolver, rechazar) => {
      const lector = new FileReader();
      lector.onload = () => resolver(String(lector.result).split(',')[1] ?? '');
      lector.onerror = () => rechazar(new ErrorApi(400, 'imagen_invalida'));
      lector.readAsDataURL(archivo);
    });
  }
}
