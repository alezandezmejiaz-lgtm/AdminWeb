import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminPerdidasComponent } from './admin-perdidas.component';

const productos = [{ id: '7', name: 'Producto de prueba' }];
const base = { id_movimiento: '3', id_producto: '7', tipo: 'salida', causa: 'danado', cantidad: 2, cantidad_cambio: -2, stock_anterior: 5, stock_actual: 3, stock_minimo: 1, estado: 'disponible', repetida: false };
const fila = { id_perdida: '1', fecha: '2026-01-02T10:00:00.000Z', producto: 'Producto de prueba', causa: 'caducado', cantidad: 2, costo_unitario: '2.00', valor_perdida: '4.00' };
const lista = { mes: '2026-01', datos: [fila], paginacion: { pagina: 1, limite: 20, total: 1 }, total_mes: { registros: 1, valor_perdida: '4.00' } };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

async function preparar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminPerdidasComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentRef.setInput('productos', productos);
  fixture.detectChanges();
  await vi.waitFor(() => expect(fixture.componentInstance.estadoLista()).not.toBe('cargando'));
  fixture.detectChanges();
  return fixture;
}

function evento(formulario: HTMLFormElement): Event {
  const e = new Event('submit', { cancelable: true });
  Object.defineProperty(e, 'target', { value: formulario });
  return e;
}
function dialogoFalso(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.showModal = vi.fn();
  d.close = vi.fn();
  return d;
}
const completar = (formulario: HTMLFormElement, valores: Record<string, string>) => {
  for (const [nombre, valor] of Object.entries(valores)) (formulario.elements.namedItem(nombre) as HTMLInputElement).value = valor;
};
const posts = (solicitar: ReturnType<typeof vi.fn>) => solicitar.mock.calls.filter(c => (c[1] as RequestInit).method === 'POST');

describe('AdminPerdidasComponent', () => {
  it('muestra la lista mensual con total valorado, causas con tilde y valores sin tilde en el envío', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ ...base, valorada: true, costo_unitario: '2.00', valor_perdida: '4.00' }, 201) : json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('Registrar pérdida');
    expect(html.textContent).toContain('Dañado');
    expect(html.textContent).toContain('Total valorado del mes: 4.00');
    expect(Array.from(html.querySelectorAll<HTMLOptionElement>('select[name="causa"] option')).map(o => o.value)).toEqual(['', 'danado', 'roto', 'caducado']);
    const formulario = html.querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    completar(formulario, { producto: '7', causa: 'danado', cantidad: '2', observacion: 'Se cayó' });
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(posts(solicitar)).toHaveLength(0);
    await fixture.componentInstance.confirmarPerdida(dialogo, formulario);
    const envio = posts(solicitar)[0];
    expect(JSON.parse((envio[1] as RequestInit).body as string)).toEqual({ id_producto: '7', causa: 'danado', cantidad: 2, observacion: 'Se cayó' });
    expect(((envio[1] as RequestInit).headers as Record<string, string>)['Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(fixture.componentInstance.resultado()?.datos.valor_perdida).toBe('4.00');
    fixture.detectChanges();
    expect(html.textContent).not.toContain('Pérdida sin valorar');
  });

  it('muestra el aviso «Pérdida sin valorar» cuando valorada es false', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ ...base, valorada: false }, 201) : json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    completar(formulario, { producto: '7', causa: 'roto', cantidad: '1' });
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    await fixture.componentInstance.confirmarPerdida(dialogo, formulario);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Pérdida sin valorar: el producto no tiene costo registrado');
  });

  it('valida el formulario antes de confirmar', async () => {
    const solicitar = vi.fn(async () => json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    expect(fixture.componentInstance.errorRegistro()).toContain('Seleccione un producto');
    completar(formulario, { producto: '7' });
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    expect(fixture.componentInstance.errorRegistro()).toContain('causa');
    completar(formulario, { causa: 'roto', cantidad: '0' });
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    expect(fixture.componentInstance.errorRegistro()).toContain('cantidad');
    expect(dialogo.showModal).not.toHaveBeenCalled();
  });

  it('reutiliza la clave tras un 503 con el mismo cuerpo y no afirma éxito', async () => {
    let n = 0;
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? (++n === 1 ? json({ error: 'no_disponible' }, 503) : json({ ...base, valorada: false, repetida: true }, 200)) : json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    completar(formulario, { producto: '7', causa: 'danado', cantidad: '2' });
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    await fixture.componentInstance.confirmarPerdida(dialogo, formulario);
    expect(fixture.componentInstance.errorRegistro()).toContain('no disponible');
    expect(fixture.componentInstance.resultado()).toBeNull();
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    await fixture.componentInstance.confirmarPerdida(dialogo, formulario);
    const envios = posts(solicitar);
    expect(((envios[1][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key']).toBe(((envios[0][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key']);
    expect(fixture.componentInstance.resultado()?.datos.repetida).toBe(true);
  });

  it.each([[404, 'no_encontrado', 'no existe'], [409, 'stock_insuficiente', 'existencias'], [403, 'sin_permiso', 'permiso']] as const)('POST %s %s se muestra en español', async (estado, codigo, texto) => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ error: codigo }, estado) : json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    completar(formulario, { producto: '7', causa: 'danado', cantidad: '2' });
    fixture.componentInstance.prepararPerdida(evento(formulario), dialogo);
    await fixture.componentInstance.confirmarPerdida(dialogo, formulario);
    expect(fixture.componentInstance.errorRegistro()).toContain(texto);
    expect(fixture.componentInstance.resultado()).toBeNull();
  });

  it('lista vacía, 403, 503 y 401 en la lista mensual', async () => {
    let respuesta: Response = json({ ...lista, datos: [], paginacion: { pagina: 1, limite: 20, total: 0 }, total_mes: { registros: 0, valor_perdida: '0.00' } });
    const fixture = await preparar(vi.fn(async () => respuesta.clone()) as typeof fetch);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay pérdidas valoradas');
    const c = fixture.componentInstance;
    respuesta = json({ error: 'sin_permiso' }, 403);
    await c.cargarLista();
    expect(c.estadoLista()).toBe('sin_permiso');
    respuesta = json({ error: 'no_disponible' }, 503);
    await c.cargarLista();
    expect(c.estadoLista()).toBe('error');
    const sesion = vi.fn();
    c.sesionVencida.subscribe(sesion);
    respuesta = json({ error: 'sesion_no_valida' }, 401);
    await c.cargarLista();
    expect(sesion).toHaveBeenCalled();
    expect(c.lista()).toBeNull();
  });
});
