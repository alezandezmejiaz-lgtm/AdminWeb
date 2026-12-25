import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminIvaComponent } from './admin-iva.component';

const tarifas = [
  { id_tarifa_iva: '1', tarifa: '12.00', vigente_desde: '2020-01-01', descripcion: null },
  { id_tarifa_iva: '2', tarifa: '15.00', vigente_desde: '2024-04-01', descripcion: 'Vigente' },
];
const productos = [{ id: '7', name: 'Producto de prueba' }];
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

async function preparar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminIvaComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentRef.setInput('productos', productos);
  fixture.detectChanges();
  await fixture.componentInstance.cargar();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

function evento(formulario: HTMLFormElement): Event {
  const e = new Event('submit', { cancelable: true });
  Object.defineProperty(e, 'target', { value: formulario });
  return e;
}

const completar = (formulario: HTMLFormElement, valores: Record<string, string>) => {
  for (const [nombre, valor] of Object.entries(valores)) (formulario.elements.namedItem(nombre) as HTMLInputElement).value = valor;
};

describe('AdminIvaComponent', () => {
  it('muestra tarifas con vigente_desde descendente, la nota de no edición y la aclaración de IVA incluido', async () => {
    const fixture = await preparar(vi.fn(async () => json({ datos: tarifas })) as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    const filas = Array.from(html.querySelectorAll('tbody tr')).map(f => f.textContent ?? '');
    expect(filas).toHaveLength(2);
    expect(filas[0]).toContain('15.00 %');
    expect(filas[1]).toContain('12.00 %');
    expect(html.textContent).toContain('Nueva tarifa de IVA');
    expect(html.textContent).toContain('Las tarifas vigentes no se editan ni se borran: una corrección se registra como nueva tarifa con otra fecha');
    expect(html.textContent).toContain('Precio final con IVA incluido; el costo se registra sin IVA');
    expect(html.textContent).toContain('Costo de adquisición por producto');
  });

  it('muestra estado vacío cuando no hay tarifas', async () => {
    const fixture = await preparar(vi.fn(async () => json({ datos: [] })) as typeof fetch);
    expect(fixture.nativeElement.textContent).toContain('No hay tarifas de IVA registradas.');
  });

  it('confirma antes de enviar la tarifa y no envía datos inválidos', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ tarifa: tarifas[1] }, 201) : json({ datos: [tarifas[0]] }));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    const formulario = html.querySelector<HTMLFormElement>('form')!;
    const dialogo = html.querySelector<HTMLDialogElement>('dialog')!;
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    completar(formulario, { tarifa: '101', vigente_desde: '2024-04-01' });
    fixture.componentInstance.prepararTarifa(evento(formulario), dialogo);
    expect(fixture.componentInstance.errorTarifas()).toContain('entre 0 y 100');
    expect(dialogo.showModal).not.toHaveBeenCalled();
    completar(formulario, { tarifa: '15', vigente_desde: '2024-04-01', descripcion: 'Vigente' });
    fixture.componentInstance.prepararTarifa(evento(formulario), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar).toHaveBeenCalledTimes(2);
    await fixture.componentInstance.guardarTarifa(dialogo, formulario);
    expect(solicitar).toHaveBeenCalledTimes(3);
    expect(JSON.parse((solicitar.mock.calls[2] as unknown as [string, RequestInit])[1].body as string)).toEqual({ tarifa: '15', vigente_desde: '2024-04-01', descripcion: 'Vigente' });
    expect(fixture.componentInstance.tarifas().map(t => t.id_tarifa_iva)).toEqual(['2', '1']);
    expect(fixture.componentInstance.avisoTarifas()).toContain('Tarifa de IVA registrada');
    expect(dialogo.close).toHaveBeenCalledOnce();
  });

  it('409 muestra que ya existe una tarifa con esa fecha y no afirma éxito', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'POST' ? json({ error: 'tarifa_duplicada' }, 409) : json({ datos: [tarifas[0]] }));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    const formulario = html.querySelector<HTMLFormElement>('form')!;
    const dialogo = html.querySelector<HTMLDialogElement>('dialog')!;
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    completar(formulario, { tarifa: '15', vigente_desde: '2020-01-01' });
    fixture.componentInstance.prepararTarifa(evento(formulario), dialogo);
    await fixture.componentInstance.guardarTarifa(dialogo, formulario);
    expect(fixture.componentInstance.errorTarifas()).toContain('Ya existe una tarifa con esa fecha de vigencia');
    expect(fixture.componentInstance.avisoTarifas()).toBe('');
    expect(fixture.componentInstance.tarifas()).toHaveLength(1);
  });

  it.each([[403, 'sin_permiso', 'sin_permiso'], [503, 'no_disponible', 'error']] as const)('GET %s muestra estado %s y retira la tabla', async (estado, codigo, esperado) => {
    const fixture = await preparar(vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    expect(fixture.componentInstance.estado()).toBe(esperado);
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    expect(fixture.componentInstance.errorTarifas()).not.toBe('');
  });

  it('GET 401 solicita volver al acceso', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)));
    const fixture = TestBed.createComponent(AdminIvaComponent);
    fixture.componentRef.setInput('token', 'ficticio');
    const sesion = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(sesion);
    fixture.detectChanges();
    await fixture.componentInstance.cargar();
    expect(sesion).toHaveBeenCalled();
    expect(fixture.componentInstance.tarifas()).toEqual([]);
  });

  it('registra el costo con confirmación y muestra el resultado del servidor, incluido cambio:false', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'PATCH' ? json({ cambio: false, producto: { id_producto: '7', costo_adquisicion: '10.50', procedencia: 'Proveedor' } }) : json({ datos: [] }));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    const formulario = html.querySelectorAll<HTMLFormElement>('form')[1];
    const dialogo = html.querySelectorAll<HTMLDialogElement>('dialog')[1];
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    completar(formulario, { producto: '', costo_adquisicion: '10.50' });
    fixture.componentInstance.prepararCosto(evento(formulario), dialogo);
    expect(fixture.componentInstance.errorCosto()).toContain('Seleccione un producto');
    completar(formulario, { producto: '7', costo_adquisicion: '-5' });
    fixture.componentInstance.prepararCosto(evento(formulario), dialogo);
    expect(fixture.componentInstance.errorCosto()).toContain('sin IVA');
    expect(dialogo.showModal).not.toHaveBeenCalled();
    completar(formulario, { producto: '7', costo_adquisicion: '10.50', procedencia: 'Proveedor' });
    fixture.componentInstance.prepararCosto(evento(formulario), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar).toHaveBeenCalledTimes(2);
    await fixture.componentInstance.guardarCosto(dialogo, formulario);
    const [url, opciones] = solicitar.mock.calls[2] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7/costo');
    expect(JSON.parse(opciones.body as string)).toEqual({ costo_adquisicion: '10.50', procedencia: 'Proveedor' });
    expect(fixture.componentInstance.avisoCosto()).toContain('no hubo cambios');
    expect(fixture.componentInstance.resultadoCosto()?.producto.costo_adquisicion).toBe('10.50');
    fixture.detectChanges();
    expect(html.textContent).toContain('Producto de prueba');
  });

  it.each([[404, 'no_encontrado', 'no existe'], [403, 'sin_permiso', 'permiso'], [503, 'no_disponible', 'no disponible']] as const)('PATCH costo %s muestra el error sin afirmar éxito', async (estado, codigo, texto) => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => opciones.method === 'PATCH' ? json({ error: codigo }, estado) : json({ datos: [] }));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    const formulario = html.querySelectorAll<HTMLFormElement>('form')[1];
    const dialogo = html.querySelectorAll<HTMLDialogElement>('dialog')[1];
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    completar(formulario, { producto: '7', costo_adquisicion: '3' });
    fixture.componentInstance.prepararCosto(evento(formulario), dialogo);
    await fixture.componentInstance.guardarCosto(dialogo, formulario);
    expect(fixture.componentInstance.errorCosto()).toContain(texto);
    expect(fixture.componentInstance.avisoCosto()).toBe('');
    expect(fixture.componentInstance.resultadoCosto()).toBeNull();
  });

  it('no guarda datos en almacenamiento local', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const fixture = await preparar(vi.fn(async () => json({ datos: tarifas })) as typeof fetch);
    expect(fixture.nativeElement).toBeTruthy();
    expect(guardar).not.toHaveBeenCalled();
    guardar.mockRestore();
  });
});
