import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPagosComponent } from './admin-pagos.component';

const resumen = { id_pago: '5', id_pedido: '12', codigo: 'PED-FICTICIO', fecha_pedido: '2026-12-17T15:00:00.000Z', referencia: 'REF-001', monto: '17.50', fecha_registro_pago: '2026-12-18T10:00:00.000Z', nombre_cliente: 'Persona ficticia' };
const cuenta = { banco: 'Banco Ficticio', titular: 'Licorería Junín Currinchero', tipo_cuenta: 'ahorros', numero_cuenta: '0123456789' };
const pedidoMinimo = { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'pendiente', modalidad_entrega: 'retiro', total: '17.50', fecha_pedido: '2026-12-17T15:00:00.000Z', nombre_cliente: 'Persona ficticia' };
const detalle = { id_pago: '5', metodo: 'banca_movil', estado: 'en_verificacion', monto: '17.50', referencia: 'REF-001', fecha_pago: null, fecha_registro_pago: '2026-12-18T10:00:00.000Z', posible_duplicado: false, pedido: pedidoMinimo, comprobante: { tipo_archivo: 'image/png', fecha_carga: '2026-12-17T16:00:00.000Z' }, cuenta_receptora: cuenta };
const decididoAprobado = { id_pago: '5', metodo: 'banca_movil', estado: 'confirmado', monto: '17.50', pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'pendiente' } };
const decididoRechazado = { ...decididoAprobado, estado: 'rechazado' };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const binario = (tipo: string, estado = 200) => new Response('contenido-ficticio', { status: estado, headers: estado === 200 ? { 'Content-Type': tipo } : {} });

async function preparar(fixture: ComponentFixture<AdminPagosComponent>): Promise<void> {
  fixture.componentRef.setInput('token', 'token-ficticio');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:comprobante-ficticio');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('AdminPagosComponent (dobles HTTP declarados)', () => {
  it('muestra la bandeja con los pagos en verificación y su paginación', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ datos: [resumen], paginacion: { pagina: 1, limite: 20, total: 1 } })));
    const fixture = TestBed.createComponent(AdminPagosComponent);
    await preparar(fixture);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estadoLista()).toBe('listo'); });
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('PED-FICTICIO');
    expect(texto).toContain('Persona ficticia');
    expect(texto).toContain('17.50');
  });

  it('abre el detalle, carga el comprobante como imagen y muestra la cuenta receptora del Backend', async () => {
    const solicitar = vi.fn(async (url: string) => url.endsWith('/comprobante') ? binario('image/png') : url.endsWith('/5') ? json(detalle) : json({ datos: [resumen], paginacion: { pagina: 1, limite: 20, total: 1 } }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminPagosComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('5');
    await fixture.whenStable();
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.comprobanteEstado()).toBe('listo'); });
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('.miniatura img')).not.toBeNull();
    expect(html.textContent).toContain('Banco Ficticio');
    expect(html.textContent).toContain('0123456789');
    expect(html.textContent).not.toContain('REF-001REF-001');
  });

  it('muestra aviso de posible duplicado y nota cuando no hay cuenta receptora', async () => {
    const detalleDuplicado = { ...detalle, posible_duplicado: true, cuenta_receptora: null };
    const solicitar = vi.fn(async (url: string) => url.endsWith('/comprobante') ? binario('image/png') : url.endsWith('/5') ? json(detalleDuplicado) : json({ datos: [resumen], paginacion: { pagina: 1, limite: 20, total: 1 } }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminPagosComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('5');
    await fixture.whenStable();
    fixture.detectChanges();
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Posible duplicado');
    expect(texto).toContain('no pudo entregar la cuenta receptora');
  });

  it('deshabilita «Aprobar pago» hasta marcar las cuatro casillas y aprueba solo tras confirmar en el diálogo', async () => {
    const solicitar = vi.fn(async (url: string) => {
      if (url.endsWith('/aprobacion')) return json({ pago: decididoAprobado, idempotente: false });
      if (url.endsWith('/comprobante')) return binario('image/png');
      if (url.endsWith('/5')) return json(detalle);
      return json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 } });
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminPagosComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('5');
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    const botonAprobar = Array.from(html.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Aprobar pago') as HTMLButtonElement;
    expect(botonAprobar.disabled).toBe(true);
    for (const clave of fixture.componentInstance.claves) fixture.componentInstance.marcar(clave, true);
    fixture.detectChanges();
    expect(botonAprobar.disabled).toBe(false);
    const dialogoAprobar: HTMLDialogElement = html.querySelector('#titulo-aprobar')!.closest('dialog')!;
    dialogoAprobar.showModal = vi.fn();
    dialogoAprobar.close = vi.fn();
    botonAprobar.click();
    expect(dialogoAprobar.showModal).toHaveBeenCalledOnce();
    expect(solicitar.mock.calls.some(([url]) => (url as string).endsWith('/aprobacion'))).toBe(false);
    await fixture.componentInstance.aprobar(dialogoAprobar);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(solicitar.mock.calls.some(([url]) => (url as string).endsWith('/aprobacion'))).toBe(true);
    expect(fixture.componentInstance.aviso()).toContain('aprobado');
    expect(fixture.componentInstance.detalle()).toBeNull();
  });

  it('rechaza solo con un motivo válido y regresa a la bandeja con el aviso del servidor', async () => {
    const solicitar = vi.fn(async (url: string) => {
      if (url.endsWith('/rechazo')) return json({ pago: decididoRechazado, idempotente: false });
      if (url.endsWith('/comprobante')) return binario('image/png');
      if (url.endsWith('/5')) return json(detalle);
      return json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 } });
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminPagosComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('5');
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    const dialogoRechazar: HTMLDialogElement = html.querySelector('#titulo-rechazar')!.closest('dialog')!;
    dialogoRechazar.showModal = vi.fn();
    dialogoRechazar.close = vi.fn();
    const botonRechazar = Array.from(html.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Rechazar pago' && !b.closest('dialog')) as HTMLButtonElement;
    botonRechazar.click();
    const form = dialogoRechazar.querySelector('form') as HTMLFormElement;
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: form });
    await fixture.componentInstance.rechazar(evento, dialogoRechazar);
    expect(fixture.componentInstance.errorDecision()).toContain('motivo');
    expect(solicitar.mock.calls.some(([url]) => (url as string).endsWith('/rechazo'))).toBe(false);
    (form.elements.namedItem('motivo') as HTMLInputElement).value = 'Comprobante ilegible';
    await fixture.componentInstance.rechazar(evento, dialogoRechazar);
    await fixture.whenStable();
    expect(solicitar.mock.calls.some(([url]) => (url as string).endsWith('/rechazo'))).toBe(true);
    expect(fixture.componentInstance.aviso()).toContain('rechazado');
  });

  it('emite sesión vencida en 401 y retira los datos sin aviso previo con 403', async () => {
    let estado: 401 | 403 = 403;
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: estado === 403 ? 'sin_permiso' : 'sesion_no_valida' }, estado)));
    const fixture = TestBed.createComponent(AdminPagosComponent);
    await preparar(fixture);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estadoLista()).toBe('sin_permiso'); });
    expect(fixture.componentInstance.pagina()).toBeNull();
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    estado = 401;
    await fixture.componentInstance.cargarLista();
    expect(vencida).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.pagina()).toBeNull();
  });
});
