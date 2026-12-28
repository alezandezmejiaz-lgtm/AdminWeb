import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelComponent } from './panel.component';

// Dobles HTTP declarados: no se abre sesión real ni se consulta la base de datos.
const TOKEN_FICTICIO = 'credencial-ficticia-de-prueba';
const resumen = {
  id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'pendiente', modalidad_entrega: 'retiro',
  fecha_pedido: '2026-12-17T15:00:00.000Z', total: '17.50',
  usuario: { id_usuario: '7', nombre_completo: 'Persona ficticia' },
  pago: { metodo: 'efectivo', estado: 'pendiente' },
};
const pedido = {
  ...resumen, subtotal: '17.50', costo_entrega: '0.00', observaciones: null,
  usuario: { ...resumen.usuario, telefono: '0990000000' },
  detalles: [{ id_producto: '2', nombre: 'Producto ficticio', cantidad: 1, precio_unitario: '17.50', subtotal: '17.50' }],
  pago: { ...resumen.pago, monto: '17.50' }, historial: [],
};
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });

afterEach(() => vi.unstubAllGlobals());

describe('PanelComponent: imagen real del catálogo administrativo', () => {
  it('usa el origen de la API y recarga la miniatura tras actualizar la fotografía', async () => {
    const anterior = 'imagenes/11111111-1111-4111-8111-111111111111.webp';
    const nueva = 'imagenes/22222222-2222-4222-8222-222222222222.webp';
    let imagen = anterior;
    let consultas = 0;
    const solicitar = vi.fn(async (ruta: string, opciones?: RequestInit) => {
      if (ruta === '/api/admin/sesion') return json({ token: TOKEN_FICTICIO });
      if (ruta === '/api/admin/catalogo') {
        consultas++;
        return json({ categorias: [{ id: '1', nombre: 'Categoría', descripcion: '', activo: true }], productos: [{ id: '7', idCategoria: '1', categoria: 'Categoría', nombre: 'Botella de prueba', precio: 15.5, activo: true, stock: 3, minimo: 1, imagen_url: imagen }] });
      }
      if (ruta === '/api/admin/productos-destacados') return json({ ids: [] });
      if (ruta === '/api/admin/notificaciones?pagina=1&limite=1') return json({ no_leidas: 0 });
      if (ruta === '/api/admin/productos/7' && opciones?.method === 'PUT') {
        expect(JSON.parse(opciones.body as string).imagenBase64).toBeTruthy();
        imagen = nueva;
        return json({ id: '7', cambio: true, campos: ['imagen'], producto: { id: '7', idCategoria: '1', nombre: 'Botella de prueba', precio: '15.50', activo: true } });
      }
      throw new Error('Ruta inesperada en el doble HTTP.');
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const acceso = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (acceso.elements.namedItem('correo') as HTMLInputElement).value = 'admin-ficticio@example.invalid';
    (acceso.elements.namedItem('contrasena') as HTMLInputElement).value = 'clave-ficticia';
    acceso.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const miniatura = () => fixture.nativeElement.querySelector('app-admin-catalog tbody img') as HTMLImageElement | null;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(miniatura()?.src).toBe(`${new URL('/api/admin/catalogo', window.location.href).origin}/${anterior}`);
    });
    (fixture.nativeElement.querySelector('app-admin-catalog .accion-editar') as HTMLButtonElement).click();
    fixture.detectChanges();
    const edicion = fixture.nativeElement.querySelector('app-admin-producto-acciones form') as HTMLFormElement;
    const archivo = edicion.elements.namedItem('imagen') as HTMLInputElement;
    Object.defineProperty(archivo, 'files', { value: [new File(['imagen de prueba'], 'foto.webp', { type: 'image/webp' })] });
    edicion.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(miniatura()?.src).toBe(`${new URL('/api/admin/catalogo', window.location.href).origin}/${nueva}`);
    });
    expect(consultas).toBe(2);
    expect(solicitar.mock.calls.some(([ruta, opciones]) => ruta === '/api/admin/productos/7' && opciones?.method === 'PUT')).toBe(true);
  });
});

describe('PanelComponent + AdminOrdersComponent: 401 con dobles HTTP', () => {
  it.each(['E6', 'E7', 'E8'] as const)('descarta sesión en el padre y oculta pedidos ante 401 de %s', async (etapa) => {
    const rutas = { E6: '/api/admin/pedidos?', E7: '/api/admin/pedidos/12', E8: '/api/admin/pedidos/12/confirmacion' };
    const solicitar = vi.fn(async (url: string) => {
      if (url === '/api/admin/sesion') return json({ token: TOKEN_FICTICIO });
      if (url === '/api/admin/catalogo') return json({ categorias: [], productos: [] });
      if (url.startsWith('/api/admin/pedidos')) {
        if ((etapa === 'E6' && url.startsWith(rutas.E6)) || url === rutas[etapa]) {
          return json({ error: 'sesion_no_valida' }, 401);
        }
        if (url === rutas.E7) return json({ pedido });
        return json({ datos: [resumen], paginacion: { pagina: 1, limite: 20, total: 1 } });
      }
      throw new Error('Ruta inesperada en el doble HTTP.');
    });
    vi.stubGlobal('fetch', solicitar);

    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario: HTMLFormElement = fixture.nativeElement.querySelector('.formulario-acceso form');
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin-ficticio@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'clave-ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.componentInstance.autenticado()).toBe(true);
    });
    expect(fixture.componentInstance.credencialPedidos()).toBe(TOKEN_FICTICIO);

    fixture.componentInstance.ir('pedidos');
    fixture.detectChanges();
    if (etapa !== 'E6') {
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.pedidos tbody button')).not.toBeNull();
      });
      (fixture.nativeElement.querySelector('.pedidos tbody button') as HTMLButtonElement).click();
      if (etapa === 'E8') {
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(fixture.nativeElement.textContent).toContain('0990000000');
        });
        const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('app-admin-orders dialog');
        dialogo.showModal = vi.fn();
        dialogo.close = vi.fn();
        (fixture.nativeElement.querySelector('.pedidos .boton.confirmar') as HTMLButtonElement).click();
        (dialogo.querySelector('.boton.confirmar') as HTMLButtonElement).click();
      }
    }

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.componentInstance.autenticado()).toBe(false);
      expect(fixture.componentInstance.credencialPedidos()).toBe('');
      expect(fixture.nativeElement.querySelector('main.acceso')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('app-admin-orders')).toBeNull();
    });
    expect(solicitar.mock.calls.some(([ruta]) => ruta.startsWith(rutas[etapa]))).toBe(true);
    expect(fixture.componentInstance.error()).toContain('Inicie sesión nuevamente');
    expect(fixture.nativeElement.textContent).not.toContain('PED-FICTICIO');
    expect(fixture.nativeElement.textContent).not.toContain('Persona ficticia');
    expect(fixture.nativeElement.textContent).not.toContain('0990000000');
  });
});

describe('PanelComponent: restablecimiento público con dobles HTTP', () => {
  it('canjea el código sin sesión, limpia entradas y regresa al acceso con aviso', async () => {
    const solicitar = vi.fn(async (ruta: string) => {
      if (ruta === '/api/usuarios/restablecimiento') return json({ restablecido: true });
      throw new Error('Ruta inesperada en el doble HTTP.');
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('.dialogo-recuperacion');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    (fixture.nativeElement.querySelector('.recuperacion') as HTMLButtonElement).click();
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    const formulario: HTMLFormElement = dialogo.querySelector('.formulario-recuperacion')!;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'ficticio@example.invalid';
    (formulario.elements.namedItem('codigo') as HTMLInputElement).value = 'codigo-ficticio';
    (formulario.elements.namedItem('contrasena_nueva') as HTMLInputElement).value = 'clave-ficticia';
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: formulario });
    await fixture.componentInstance.restablecer(evento, dialogo);
    fixture.detectChanges();
    expect(solicitar).toHaveBeenCalledOnce();
    expect(dialogo.close).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.textContent).toContain('Contraseña restablecida');
    expect(fixture.componentInstance.autenticado()).toBe(false);
    expect((formulario.elements.namedItem('codigo') as HTMLInputElement).value).toBe('');
    expect((formulario.elements.namedItem('contrasena_nueva') as HTMLInputElement).value).toBe('');
  });

  it.each([
    ['codigo_no_valido', 400, 'Código no válido o vencido'],
    ['contrasena_debil', 400, '8 y 128'],
    ['demasiados_intentos', 429, 'Demasiados intentos'],
    ['no_disponible', 503, 'no está disponible'],
  ] as const)('muestra %s sin filtrar el código ni iniciar sesión', async (codigoError, estado, mensaje) => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: codigoError }, estado)));
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('.dialogo-recuperacion');
    const formulario: HTMLFormElement = dialogo.querySelector('.formulario-recuperacion')!;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'ficticio@example.invalid';
    (formulario.elements.namedItem('codigo') as HTMLInputElement).value = 'codigo-ficticio';
    (formulario.elements.namedItem('contrasena_nueva') as HTMLInputElement).value = 'clave-ficticia';
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: formulario });
    await fixture.componentInstance.restablecer(evento, dialogo);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.dialogo-recuperacion [role="alert"]')?.textContent).toContain(mensaje);
    expect(fixture.nativeElement.textContent).not.toContain('codigo-ficticio');
    expect(fixture.componentInstance.autenticado()).toBe(false);
  });
});
