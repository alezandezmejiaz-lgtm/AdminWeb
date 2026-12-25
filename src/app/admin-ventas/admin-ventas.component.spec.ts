import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminVentasComponent } from './admin-ventas.component';

const productos = [{ id: '7', name: 'Producto de prueba', precio: '3.50' }, { id: '8', name: 'Otro producto', precio: '0.10' }];
const comprobante = { id_venta: '5', numero_venta: 'VP-20260101-ABCDEF1234', fecha: '2026-01-01T15:00:00.000Z', lineas: [{ id_producto: '7', cantidad: 2, precio_unitario: '3.50', subtotal: '7.00' }], total: '7.00', repetida: false };
const resumen = { id_venta: '5', numero_venta: 'VP-1', fecha: '2026-01-01T15:00:00.000Z', origen: 'presencial', estado: 'registrada', total: '7.00' };
const pagina = { mes: '2026-01', datos: [resumen], paginacion: { pagina: 1, limite: 20, total: 1 }, total_mes: { registros: 1, total: '7.00' } };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

function preparar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminVentasComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentRef.setInput('productos', productos);
  fixture.detectChanges();
  return fixture;
}

function evento(): Event { return new Event('submit', { cancelable: true }); }
function dialogoFalso(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.showModal = vi.fn();
  d.close = vi.fn();
  return d;
}
const llamadasPost = (solicitar: ReturnType<typeof vi.fn>) => solicitar.mock.calls.filter(c => (c[1] as RequestInit).method === 'POST');

describe('AdminVentasComponent', () => {
  it('muestra las dos pestañas, la casilla de mayoría de edad y no consulta nada al abrir', () => {
    const solicitar = vi.fn(async () => json(pagina));
    const fixture = preparar(solicitar as typeof fetch);
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Registrar venta presencial');
    expect(texto).toContain('Ventas del mes');
    expect(texto).toContain('Comprobé personalmente la mayoría de edad del comprador');
    expect(texto).toContain('Precio final con IVA incluido');
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('calcula el total en céntimos enteros sin errores de coma flotante', () => {
    const fixture = preparar(vi.fn() as unknown as typeof fetch);
    const c = fixture.componentInstance;
    c.agregar('8', '3');
    c.agregar('7', '1');
    expect(c.totalCentimos()).toBe(380n);
    expect(c.texto(c.totalCentimos()!)).toBe('3.80');
    c.agregar('8', '2');
    expect(c.carrito().find(l => l.id === '8')?.cantidad).toBe(5);
    expect(c.texto(c.totalCentimos()!)).toBe('4.00');
  });

  it('valida producto, cantidad y exige la casilla de edad antes de abrir la confirmación', () => {
    const fixture = preparar(vi.fn() as unknown as typeof fetch);
    const c = fixture.componentInstance;
    const dialogo = dialogoFalso();
    c.agregar('', '1');
    expect(c.errorRegistro()).toContain('Seleccione un producto');
    c.agregar('7', '0');
    expect(c.errorRegistro()).toContain('entre 1 y 999');
    c.agregar('7', '1.5');
    expect(c.errorRegistro()).toContain('entre 1 y 999');
    c.prepararVenta(evento(), dialogo);
    expect(c.errorRegistro()).toContain('al menos un producto');
    c.agregar('7', '2');
    c.prepararVenta(evento(), dialogo);
    expect(c.errorRegistro()).toContain('mayoría de edad');
    expect(dialogo.showModal).not.toHaveBeenCalled();
  });

  it('confirma antes de enviar, usa la misma clave tras un 503 y muestra el resultado con repetida', async () => {
    let intento = 0;
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => {
      intento += 1;
      return intento === 1 ? json({ error: 'no_disponible' }, 503) : json({ ...comprobante, repetida: true });
    });
    const fixture = preparar(solicitar as typeof fetch);
    const c = fixture.componentInstance;
    const dialogo = dialogoFalso();
    c.agregar('7', '2');
    c.edadConfirmada.set(true);
    c.prepararVenta(evento(), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar).not.toHaveBeenCalled();
    await c.confirmarVenta(dialogo);
    expect(c.errorRegistro()).toContain('no disponible');
    expect(c.resultado()).toBeNull();
    expect(c.carrito()).toHaveLength(1);
    c.prepararVenta(evento(), dialogo);
    await c.confirmarVenta(dialogo);
    const posts = llamadasPost(solicitar);
    expect(posts).toHaveLength(2);
    const clave1 = ((posts[0][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key'];
    const clave2 = ((posts[1][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key'];
    expect(clave1).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(clave2).toBe(clave1);
    expect(JSON.parse((posts[1][1] as RequestInit).body as string)).toEqual({ lineas: [{ id_producto: '7', cantidad: 2 }], edad_verificada: true, metodo_pago: 'efectivo' });
    expect(c.resultado()?.repetida).toBe(true);
    expect(c.carrito()).toEqual([]);
    expect(c.edadConfirmada()).toBe(false);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('no se duplicó');
  });

  it('genera una clave nueva cuando el servidor rechaza la venta o cambia el carrito', async () => {
    const solicitar = vi.fn(async () => json({ error: 'stock_insuficiente' }, 409));
    const fixture = preparar(solicitar as typeof fetch);
    const c = fixture.componentInstance;
    const dialogo = dialogoFalso();
    c.agregar('7', '2');
    c.edadConfirmada.set(true);
    c.prepararVenta(evento(), dialogo);
    await c.confirmarVenta(dialogo);
    expect(c.errorRegistro()).toContain('existencias');
    c.prepararVenta(evento(), dialogo);
    await c.confirmarVenta(dialogo);
    const posts = llamadasPost(solicitar);
    const k1 = ((posts[0][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key'];
    const k2 = ((posts[1][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key'];
    expect(k2).not.toBe(k1);
  });

  it.each([[409, 'fuera_de_horario', 'El negocio está fuera de horario'], [409, 'producto_no_disponible', 'no está disponible'], [422, 'edad_no_verificada', 'mayoría de edad'], [403, 'sin_permiso', 'permiso']] as const)('muestra el error %s %s en español', async (estado, codigo, texto) => {
    const fixture = preparar(vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    const c = fixture.componentInstance;
    const dialogo = dialogoFalso();
    c.agregar('7', '1');
    c.edadConfirmada.set(true);
    c.prepararVenta(evento(), dialogo);
    await c.confirmarVenta(dialogo);
    expect(c.errorRegistro()).toContain(texto);
    expect(c.resultado()).toBeNull();
  });

  it('401 al registrar solicita volver al acceso', async () => {
    const fixture = preparar(vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)) as typeof fetch);
    const sesion = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(sesion);
    const dialogo = dialogoFalso();
    fixture.componentInstance.agregar('7', '1');
    fixture.componentInstance.edadConfirmada.set(true);
    fixture.componentInstance.prepararVenta(evento(), dialogo);
    await fixture.componentInstance.confirmarVenta(dialogo);
    expect(sesion).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.carrito()).toEqual([]);
  });

  it('lista las ventas del mes con total_mes y consulta con filtros', async () => {
    const solicitar = vi.fn(async () => json(pagina));
    const fixture = preparar(solicitar as typeof fetch);
    const c = fixture.componentInstance;
    c.elegirPestana('mes');
    await vi.waitFor(() => expect(c.estadoMes()).toBe('listo'));
    fixture.detectChanges();
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('VP-1');
    expect(texto).toContain('Presencial');
    expect(texto).toContain('Registrada');
    expect(texto).toContain('Total del mes: 7.00');
    c.origen.set('presencial');
    c.estadoFiltro.set('registrada');
    await c.consultar();
    expect((solicitar.mock.calls[1] as unknown as [string])[0]).toContain('origen=presencial&estado=registrada');
  });

  it('muestra vacío y errores 403, 503 y 401 en la pestaña del mes', async () => {
    let respuesta: Response = json({ ...pagina, datos: [], paginacion: { pagina: 1, limite: 20, total: 0 }, total_mes: { registros: 0, total: '0.00' } });
    const fixture = preparar(vi.fn(async () => respuesta.clone()) as typeof fetch);
    const c = fixture.componentInstance;
    await c.consultar();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ventas del mes');
    c.elegirPestana('mes');
    await vi.waitFor(() => expect(c.estadoMes()).toBe('listo'));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay ventas registradas');
    respuesta = json({ error: 'sin_permiso' }, 403);
    await c.consultar();
    expect(c.estadoMes()).toBe('sin_permiso');
    respuesta = json({ error: 'no_disponible' }, 503);
    await c.consultar();
    expect(c.estadoMes()).toBe('error');
    const sesion = vi.fn();
    c.sesionVencida.subscribe(sesion);
    respuesta = json({ error: 'sesion_no_valida' }, 401);
    await c.consultar();
    expect(sesion).toHaveBeenCalled();
    expect(c.listado()).toBeNull();
  });

  it('el detalle muestra líneas e IVA, y el costo solo cuando el servidor lo devuelve', async () => {
    const linea = { id_producto: '7', cantidad: 2, precio_unitario: '3.50', subtotal: '7.00', iva_monto: '0.91' };
    let costo = false;
    const solicitar = vi.fn(async (ruta: string) => ruta.includes('/api/admin/ventas/5') ? json({ venta: { ...resumen, lineas: [costo ? { ...linea, costo_unitario: '2.00' } : linea] } }) : json(pagina));
    const fixture = preparar(solicitar as typeof fetch);
    const c = fixture.componentInstance;
    c.elegirPestana('mes');
    await vi.waitFor(() => expect(c.estadoMes()).toBe('listo'));
    await c.verDetalle('5');
    fixture.detectChanges();
    let html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('Producto de prueba');
    expect(html.textContent).toContain('0.91');
    expect(html.textContent).not.toContain('Costo unitario');
    costo = true;
    await c.verDetalle('5');
    fixture.detectChanges();
    html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('Costo unitario');
    expect(html.textContent).toContain('2.00');
  });

  it('no guarda datos en almacenamiento local', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const fixture = preparar(vi.fn(async () => json({ ...comprobante }, 201)) as typeof fetch);
    const dialogo = dialogoFalso();
    fixture.componentInstance.agregar('7', '2');
    fixture.componentInstance.edadConfirmada.set(true);
    fixture.componentInstance.prepararVenta(evento(), dialogo);
    await fixture.componentInstance.confirmarVenta(dialogo);
    expect(guardar).not.toHaveBeenCalled();
    guardar.mockRestore();
  });
});
