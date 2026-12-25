import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminGastosComponent } from './admin-gastos.component';

const gasto = { id_gasto: '4', tipo: 'combustible', periodo_inicio: '2026-01-01', periodo_fin: '2026-01-31', monto: '25.50', descripcion: 'Semana 1', fecha_registro: '2026-01-10T12:00:00.000Z' };
const lista = { mes: '2026-01', periodo_inicio: '2026-01-01', periodo_fin: '2026-01-31', datos: [gasto], paginacion: { pagina: 1, limite: 20, total: 1 }, totales_por_tipo: [{ tipo: 'combustible', registros: 1, monto_total: '25.50' }, { tipo: 'transporte', registros: 0, monto_total: '0.00' }], total_mes: '25.50' };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

async function preparar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminGastosComponent);
  fixture.componentRef.setInput('token', 'ficticio');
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

describe('AdminGastosComponent', () => {
  it('muestra la nota de no edición, el formulario y la lista con totales por tipo', async () => {
    const fixture = await preparar(vi.fn(async () => json(lista)) as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('Registrar gasto del mes');
    expect(html.textContent).toContain('No se editan ni se borran: una corrección se registra como nueva entrada');
    expect(html.textContent).toContain('Combustible: 25.50 (1 registros)');
    expect(html.textContent).toContain('Transporte: 0.00 (0 registros)');
    expect(html.textContent).toContain('Total del mes: 25.50');
    expect(html.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('confirma antes de enviar y registra el gasto con monto como texto', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ gasto: { ...gasto, mes: '2026-01' } }, 201) : json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    completar(formulario, { tipo: 'combustible', mes: '2026-01', monto: '25.50', descripcion: 'Semana 1' });
    fixture.componentInstance.prepararGasto(evento(formulario), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(posts(solicitar)).toHaveLength(0);
    await fixture.componentInstance.confirmarGasto(dialogo, formulario);
    expect(JSON.parse((posts(solicitar)[0][1] as RequestInit).body as string)).toEqual({ tipo: 'combustible', mes: '2026-01', monto: '25.50', descripcion: 'Semana 1' });
    expect(fixture.componentInstance.resultado()?.monto).toBe('25.50');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Gasto registrado por el servidor');
    await vi.waitFor(() => expect(solicitar.mock.calls.filter(c => (c[1] as RequestInit).method === 'GET').length).toBe(2));
  });

  it('valida tipo, mes, monto y descripción antes de confirmar', async () => {
    const fixture = await preparar(vi.fn(async () => json(lista)) as typeof fetch);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    const c = fixture.componentInstance;
    c.prepararGasto(evento(formulario), dialogo);
    expect(c.errorRegistro()).toContain('tipo de gasto');
    completar(formulario, { tipo: 'transporte', mes: '', monto: '5' });
    c.prepararGasto(evento(formulario), dialogo);
    expect(c.errorRegistro()).toContain('mes válido');
    completar(formulario, { mes: '2026-01', monto: '0' });
    c.prepararGasto(evento(formulario), dialogo);
    expect(c.errorRegistro()).toContain('mayor que 0');
    completar(formulario, { monto: '1.999' });
    c.prepararGasto(evento(formulario), dialogo);
    expect(c.errorRegistro()).toContain('dos decimales');
    expect(dialogo.showModal).not.toHaveBeenCalled();
  });

  it.each([[403, 'sin_permiso', 'permiso'], [503, 'no_disponible', 'no disponible'], [409, 'conflicto_concurrencia', 'concurrencia']] as const)('POST %s %s no afirma éxito', async (estado, codigo, texto) => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ error: codigo }, estado) : json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    completar(formulario, { tipo: 'transporte', mes: '2026-01', monto: '5' });
    fixture.componentInstance.prepararGasto(evento(formulario), dialogo);
    await fixture.componentInstance.confirmarGasto(dialogo, formulario);
    expect(fixture.componentInstance.errorRegistro()).toContain(texto);
    expect(fixture.componentInstance.resultado()).toBeNull();
  });

  it('401 al registrar solicita volver al acceso', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ error: 'sesion_no_valida' }, 401) : json(lista));
    const fixture = await preparar(solicitar as typeof fetch);
    const sesion = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(sesion);
    const formulario = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    const dialogo = dialogoFalso();
    completar(formulario, { tipo: 'transporte', mes: '2026-01', monto: '5' });
    fixture.componentInstance.prepararGasto(evento(formulario), dialogo);
    await fixture.componentInstance.confirmarGasto(dialogo, formulario);
    expect(sesion).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.lista()).toBeNull();
  });

  it('lista vacía, 403, 503 y 401 en la consulta mensual', async () => {
    let respuesta: Response = json({ ...lista, datos: [], paginacion: { pagina: 1, limite: 20, total: 0 }, totales_por_tipo: [], total_mes: '0.00' });
    const fixture = await preparar(vi.fn(async () => respuesta.clone()) as typeof fetch);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay gastos registrados');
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
  });

  it('no guarda datos en almacenamiento local', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    await preparar(vi.fn(async () => json(lista)) as typeof fetch);
    expect(guardar).not.toHaveBeenCalled();
    guardar.mockRestore();
  });
});
