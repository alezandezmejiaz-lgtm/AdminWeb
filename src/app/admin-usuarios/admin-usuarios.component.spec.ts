import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminUsuariosComponent } from './admin-usuarios.component';

const lista = { cuentas: [{ id_usuario: '3', rol: 'Usuario', estado: 'activo' }], pagina: 1, limite: 20, total: 1 };
const json = (datos: object, status = 200) => new Response(JSON.stringify(datos), { status });
afterEach(() => vi.unstubAllGlobals());

describe('AdminUsuariosComponent', () => {
  it('bloquea emisión a la cuenta propia y permite a otro Administrador tras confirmación presencial', async () => {
    const token = `e30.${btoa(JSON.stringify({ sub: '7' }))}.firma`;
    const solicitar = vi.fn(async (ruta: string) => json(ruta.endsWith('/7') ? { id_usuario: '7', rol: 'Administrador', estado: 'activo' } : ruta.endsWith('/8') ? { id_usuario: '8', rol: 'Administrador', estado: 'activo' } : ruta.includes('codigo-restablecimiento') ? { codigo: 'solo-ficticio', vigencia_segundos: 900, vigente_hasta: '2026-12-22T15:15:00Z' } : lista));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminUsuariosComponent);
    fixture.componentRef.setInput('token', token);
    fixture.detectChanges();
    await fixture.componentInstance.abrir('7');
    await fixture.whenStable();
    const botonPropio: HTMLButtonElement = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.includes('Emitir código'))!;
    expect(botonPropio.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('su propia cuenta administrativa');
    await fixture.componentInstance.abrir('8');
    await fixture.whenStable();
    const botonAjeno: HTMLButtonElement = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.includes('Emitir código'))!;
    expect(botonAjeno.disabled).toBe(false);
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    botonAjeno.click();
    await fixture.whenStable();
    expect(solicitar.mock.calls.some(([ruta]) => ruta.includes('codigo-restablecimiento'))).toBe(false);
    const formulario: HTMLFormElement = dialogo.querySelector('form')!;
    (formulario.elements.namedItem('identidad') as HTMLInputElement).checked = true;
    (formulario.elements.namedItem('contrasena_actual') as HTMLInputElement).value = 'clave-ficticia';
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: formulario });
    await fixture.componentInstance.confirmar(evento, dialogo);
    expect(solicitar.mock.calls.some(([ruta]) => ruta.includes('codigo-restablecimiento'))).toBe(true);
    expect(fixture.componentInstance.codigo()?.valor).toBe('solo-ficticio');
    fixture.componentInstance.volver();
    expect(fixture.componentInstance.codigo()).toBeNull();
  });

  it('lista datos minimizados, consulta detalle y pide confirmación antes de verificar edad', async () => {
    const solicitar = vi.fn(async (ruta: string) => json(ruta.endsWith('/3') ? { ...lista.cuentas[0] } : lista));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminUsuariosComponent);
    fixture.componentRef.setInput('token', 'ficticio');
    fixture.detectChanges();
    await fixture.componentInstance.cargar();
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Datos personales restringidos');
    await fixture.componentInstance.abrir('3');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Cuenta 3');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    fixture.componentInstance.preparar(dialogo, { tipo: 'edad' });
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar.mock.calls.some(([ruta]) => ruta.includes('verificacion-edad'))).toBe(false);
  });

  it('403 retira datos anteriores; 401 emite vencimiento y borra el código mostrado', async () => {
    let estado = 200;
    const solicitar = vi.fn(async () => json(estado === 200 ? lista : { error: estado === 401 ? 'sesion_no_valida' : 'sin_permiso' }, estado));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminUsuariosComponent);
    fixture.componentRef.setInput('token', 'ficticio');
    fixture.detectChanges();
    await fixture.componentInstance.cargar();
    fixture.componentInstance.codigo.set({ valor: 'solo-una-vez', hasta: '2026-12-22T15:15:00Z', segundos: 900 });
    estado = 403;
    await fixture.componentInstance.cargar();
    expect(fixture.componentInstance.pagina()).toBeNull();
    expect(fixture.componentInstance.codigo()).toBeNull();
    expect(fixture.componentInstance.error()).toContain('permiso');
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    estado = 401;
    await fixture.componentInstance.cargar();
    expect(vencida).toHaveBeenCalledOnce();
  });
});
