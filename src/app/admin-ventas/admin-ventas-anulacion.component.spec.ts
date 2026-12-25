import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminVentasComponent } from './admin-ventas.component';

const productos = [{ id: '7', name: 'Producto de prueba', precio: '3.50' }];
const resumen = (extra: object = {}) => ({ id_venta: '5', numero_venta: 'VP-1', fecha: '2026-01-01T15:00:00.000Z', origen: 'presencial', estado: 'registrada', total: '7.00', ...extra });
const pagina = (venta: object) => ({ mes: '2026-01', datos: [venta], paginacion: { pagina: 1, limite: 20, total: 1 }, total_mes: { registros: 1, total: '7.00' } });
const detalle = (venta: object) => ({ venta: { ...venta, lineas: [{ id_producto: '7', cantidad: 2, precio_unitario: '3.50', subtotal: '7.00', iva_monto: '0.91' }] } });
const anulada = (extra: object = {}) => ({ id_venta: '5', numero_venta: 'VP-1', estado: 'anulada', origen: 'presencial', stock_devuelto: true, idempotente: false, ...extra });
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

function dialogoFalso(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.showModal = vi.fn();
  d.close = vi.fn();
  return d;
}
const posts = (s: ReturnType<typeof vi.fn>) => s.mock.calls.filter(c => (c[1] as RequestInit).method === 'POST');
const clave = (llamada: unknown[]) => ((llamada[1] as RequestInit).headers as Record<string, string>)['Idempotency-Key'];

async function abrirDetalle(manejar: (url: string, opciones: RequestInit) => Response | Promise<Response>) {
  const solicitar = vi.fn(async (url: string, opciones: RequestInit) => manejar(url, opciones));
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminVentasComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentRef.setInput('productos', productos);
  fixture.detectChanges();
  fixture.componentInstance.elegirPestana('mes');
  await vi.waitFor(() => expect(fixture.componentInstance.estadoMes()).toBe('listo'));
  await fixture.componentInstance.verDetalle('5');
  fixture.detectChanges();
  return { fixture, solicitar, html: fixture.nativeElement as HTMLElement, c: fixture.componentInstance };
}

function servidor(estadoVenta: { actual: string; origen?: string }, anulacion: (opciones: RequestInit) => Response) {
  return (url: string, opciones: RequestInit) => {
    const venta = resumen({ estado: estadoVenta.actual, origen: estadoVenta.origen ?? 'presencial' });
    if (url.endsWith('/anulacion')) return anulacion(opciones);
    return url.includes('/api/admin/ventas/5') ? json(detalle(venta)) : json(pagina(venta));
  };
}

describe('AdminVentasComponent: anulación de ventas', () => {
  it('muestra «Anular venta» solo si la venta está registrada', async () => {
    const registrada = await abrirDetalle(servidor({ actual: 'registrada' }, () => json(anulada())));
    expect(Array.from(registrada.html.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Anular venta')).toBe(true);
    const yaAnulada = await abrirDetalle(servidor({ actual: 'anulada' }, () => json(anulada())));
    expect(Array.from(yaAnulada.html.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Anular venta')).toBe(false);
    expect(yaAnulada.html.textContent).toContain('Anulada');
  });

  it('el diálogo exige el motivo, muestra el contador de 255 y las advertencias de una venta presencial', async () => {
    const { fixture, html, c, solicitar } = await abrirDetalle(servidor({ actual: 'registrada' }, () => json(anulada())));
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    fixture.detectChanges();
    const texto = html.querySelector('dialog[aria-labelledby="titulo-confirmar-anulacion"]')?.textContent ?? '';
    expect(texto).toContain('La anulación no es reversible');
    expect(texto).toContain('No devuelve dinero: el reembolso, si corresponde, se hace manualmente fuera del sistema');
    expect(texto).toContain('Se devolverá el stock de los productos');
    expect(texto).not.toContain('El stock no se devuelve');
    expect(texto).toContain('0 / 255 caracteres');
    c.motivo.set('Error de digitación');
    fixture.detectChanges();
    expect(html.querySelector('dialog[aria-labelledby="titulo-confirmar-anulacion"]')?.textContent).toContain('19 / 255 caracteres');
    c.motivo.set('   ');
    await c.confirmarAnulacion(dialogo);
    expect(c.errorMotivo()).toContain('obligatorio');
    c.motivo.set('a'.repeat(256));
    await c.confirmarAnulacion(dialogo);
    expect(c.errorMotivo()).toContain('255');
    expect(posts(solicitar)).toHaveLength(0);
    expect(dialogo.close).not.toHaveBeenCalled();
  });

  it('en una venta de pedido advierte que el stock no se devuelve', async () => {
    const { fixture, html, c } = await abrirDetalle(servidor({ actual: 'registrada', origen: 'pedido' }, () => json(anulada({ origen: 'pedido', stock_devuelto: false }))));
    c.abrirAnulacion(dialogoFalso());
    fixture.detectChanges();
    const texto = html.querySelector('dialog[aria-labelledby="titulo-confirmar-anulacion"]')?.textContent ?? '';
    expect(texto).toContain('El stock no se devuelve porque el pedido ya fue entregado');
    expect(texto).not.toContain('Se devolverá el stock');
  });

  it('anula con Idempotency-Key, muestra stock_devuelto e idempotente y actualiza detalle y lista a Anulada', async () => {
    const estado = { actual: 'registrada' };
    const { fixture, html, c, solicitar } = await abrirDetalle(servidor(estado, opciones => (estado.actual = 'anulada', json(anulada()))));
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    c.motivo.set('  Error de digitación  ');
    await c.confirmarAnulacion(dialogo);
    const envio = posts(solicitar);
    expect(envio).toHaveLength(1);
    expect(envio[0][0]).toBe('/api/admin/ventas/5/anulacion');
    expect(clave(envio[0])).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(JSON.parse((envio[0][1] as RequestInit).body as string)).toEqual({ motivo: 'Error de digitación' });
    expect(dialogo.close).toHaveBeenCalledOnce();
    expect(c.resultadoAnulacion()).toMatchObject({ stock_devuelto: true, idempotente: false });
    expect(c.detalle()?.estado).toBe('anulada');
    expect(c.listado()?.datos[0].estado).toBe('anulada');
    fixture.detectChanges();
    const texto = html.textContent ?? '';
    expect(texto).toContain('Venta anulada por el servidor');
    expect(texto).toContain('Stock devuelto: sí');
    expect(Array.from(html.querySelectorAll('tbody tr')).some(f => f.textContent?.includes('Anulada'))).toBe(true);
    expect(Array.from(html.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Anular venta')).toBe(false);
  });

  it('muestra el resultado idempotente sin afirmar una anulación nueva', async () => {
    const { c, fixture, html } = await abrirDetalle(servidor({ actual: 'registrada' }, () => json(anulada({ idempotente: true }))));
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    c.motivo.set('Motivo');
    await c.confirmarAnulacion(dialogo);
    fixture.detectChanges();
    expect(html.textContent).toContain('ya estaba anulada');
    expect(html.textContent).not.toContain('Venta anulada por el servidor');
  });

  it('un segundo clic mientras anula no duplica la solicitud', async () => {
    let liberar!: (r: Response) => void;
    const { c, solicitar } = await abrirDetalle((url, opciones) => url.endsWith('/anulacion') ? new Promise<Response>(r => { liberar = r; }) as unknown as Response : servidor({ actual: 'registrada' }, () => json(anulada()))(url, opciones));
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    c.motivo.set('Motivo');
    const primera = c.confirmarAnulacion(dialogo);
    const segunda = c.confirmarAnulacion(dialogo);
    await vi.waitFor(() => expect(posts(solicitar)).toHaveLength(1));
    liberar(json(anulada()));
    await Promise.all([primera, segunda]);
    expect(posts(solicitar)).toHaveLength(1);
    expect(c.ocupado()).toBe(false);
  });

  it('conserva la clave tras un 503 con el mismo motivo y la renueva si el servidor rechaza o cambia el motivo', async () => {
    let intento = 0;
    const respuestas = [() => json({ error: 'no_disponible' }, 503), () => json({ error: 'venta_no_anulable' }, 409), () => json(anulada())];
    const { c, solicitar } = await abrirDetalle(servidor({ actual: 'registrada' }, () => respuestas[Math.min(intento++, 2)]()));
    const dialogo = dialogoFalso();
    for (let i = 0; i < 3; i += 1) {
      c.abrirAnulacion(dialogo);
      c.motivo.set('Motivo');
      await c.confirmarAnulacion(dialogo);
    }
    const envios = posts(solicitar);
    expect(envios).toHaveLength(3);
    expect(clave(envios[1])).toBe(clave(envios[0]));
    expect(clave(envios[2])).not.toBe(clave(envios[1]));
  });

  it.each([[403, 'sin_permiso', 'permiso'], [404, 'no_encontrado', 'no existe'], [409, 'estado_cambiado', 'cambió'], [409, 'venta_no_anulable', 'no se puede anular'], [409, 'stock_maximo_excedido', 'máximo'], [409, 'clave_idempotencia_reutilizada', 'otros datos'], [503, 'no_disponible', 'no disponible']] as const)('error %s %s se muestra en español sin afirmar la anulación', async (estadoHttp, codigo, texto) => {
    const { c, fixture, html } = await abrirDetalle(servidor({ actual: 'registrada' }, () => json({ error: codigo }, estadoHttp)));
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    c.motivo.set('Motivo');
    await c.confirmarAnulacion(dialogo);
    fixture.detectChanges();
    expect(c.errorAnulacion()).toContain(texto);
    expect(c.resultadoAnulacion()).toBeNull();
    expect(c.detalle()?.estado).toBe('registrada');
    expect(html.textContent).not.toContain('Venta anulada por el servidor');
    expect(dialogo.close).toHaveBeenCalledOnce();
    expect(c.ocupado()).toBe(false);
  });

  it('409 estado_cambiado recarga el detalle y refleja el estado real en la lista', async () => {
    const estado = { actual: 'registrada' };
    const { c } = await abrirDetalle(servidor(estado, () => (estado.actual = 'anulada', json({ error: 'estado_cambiado' }, 409))));
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    c.motivo.set('Motivo');
    await c.confirmarAnulacion(dialogo);
    expect(c.errorAnulacion()).toContain('cambió');
    expect(c.detalle()?.estado).toBe('anulada');
    expect(c.listado()?.datos[0].estado).toBe('anulada');
  });

  it('401 al anular solicita volver al acceso y retira los datos', async () => {
    const { c } = await abrirDetalle(servidor({ actual: 'registrada' }, () => json({ error: 'sesion_no_valida' }, 401)));
    const vencida = vi.fn();
    c.sesionVencida.subscribe(vencida);
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    c.motivo.set('Motivo');
    await c.confirmarAnulacion(dialogo);
    expect(vencida).toHaveBeenCalledOnce();
    expect(c.detalle()).toBeNull();
    expect(c.listado()).toBeNull();
  });

  it('no guarda datos en almacenamiento local', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const { c } = await abrirDetalle(servidor({ actual: 'registrada' }, () => json(anulada())));
    const dialogo = dialogoFalso();
    c.abrirAnulacion(dialogo);
    c.motivo.set('Motivo');
    await c.confirmarAnulacion(dialogo);
    expect(guardar).not.toHaveBeenCalled();
    guardar.mockRestore();
  });
});
