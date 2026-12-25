import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminConfiguracionComponent } from './admin-configuracion.component';

const configuracion = {
  nombre_comercial: 'Negocio de prueba', direccion: 'Dirección ficticia', telefono: '0990000000',
  horarios: { zona: 'America/Guayaquil', dias: [{ dia: 1, abre: '00:00', cierra: '24:00' }, { dia: 2, abre: '00:00', cierra: '24:00' }] },
  modalidades: { retiro: true, domicilio: false }, metodos_pago: { efectivo: true, banca_movil: false },
  stock_minimo_default: 3, datos_bancarios: '[redactado]', actualizada_en: '2026-12-23T12:00:00.000Z',
};
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

async function preparar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminConfiguracionComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.detectChanges();
  await fixture.componentInstance.cargar();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

function eventoFormulario(formulario: HTMLFormElement): Event {
  const evento = new Event('submit', { cancelable: true });
  Object.defineProperty(evento, 'target', { value: formulario });
  return evento;
}

describe('AdminConfiguracionComponent', () => {
  it('muestra lunes a sábado con 00:00 a 24:00, el domingo cerrado y no editable, banca móvil bloqueada y solo estado bancario redactado; sin cambios no envía PATCH', async () => {
    const solicitar = vi.fn(async () => json(configuracion));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('Domingo: cerrado');
    expect(html.textContent).toContain('Lunes abierto');
    expect(html.textContent).toContain('Sábado abierto');
    expect(html.textContent).not.toContain('Domingo abierto');
    expect(html.querySelector('input[name="dia-0"]')).toBeNull();
    expect(html.querySelector('input[name="abre-0"]')).toBeNull();
    expect(html.querySelector('input[name="cierra-0"]')).toBeNull();
    expect(html.querySelectorAll('.fila-dia input[type="checkbox"]')).toHaveLength(6);
    expect(html.textContent).toContain('lunes a sábado de 00:00 a 24:00');
    expect(html.textContent).toContain('Datos bancarios: configurado');
    expect(html.querySelector<HTMLInputElement>('input[name="dia-1"]')?.checked).toBe(true);
    expect(html.querySelector<HTMLInputElement>('input[name="dia-3"]')?.checked).toBe(false);
    expect(html.querySelector<HTMLInputElement>('input[name="abre-1"]')?.value).toBe('00:00');
    expect(html.querySelector<HTMLInputElement>('input[name="cierra-1"]')?.value).toBe('24:00');
    expect((Array.from(html.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(c => c.parentElement?.textContent?.includes('Banca móvil')))?.disabled).toBe(true);
    const dialogo = html.querySelector('dialog')!;
    dialogo.showModal = vi.fn();
    fixture.componentInstance.preparar(eventoFormulario(html.querySelector('.formulario')!), dialogo);
    expect(dialogo.showModal).not.toHaveBeenCalled();
    expect(fixture.componentInstance.aviso()).toContain('No hay cambios');
    expect(solicitar).toHaveBeenCalledTimes(2);
  });

  it('confirma antes de enviar solo los campos alterados y muestra cambio:false del servidor', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => json(opciones.method === 'PATCH' ? { cambio: false, configuracion } : configuracion));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    const form = html.querySelector<HTMLFormElement>('.formulario')!;
    form.querySelector<HTMLInputElement>('[name="telefono"]')!.value = '0990000001';
    const dialogo = html.querySelector('dialog')!;
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    fixture.componentInstance.preparar(eventoFormulario(form), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.pendientes()).toEqual({ telefono: '0990000001' });
    expect(solicitar).toHaveBeenCalledTimes(2);
    await fixture.componentInstance.guardar(dialogo);
    expect(solicitar).toHaveBeenCalledTimes(3);
    expect(JSON.parse(solicitar.mock.calls[2][1].body as string)).toEqual({ telefono: '0990000001' });
    expect(fixture.componentInstance.aviso()).toContain('no hubo cambios');
    expect(dialogo.close).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.configuracion()?.telefono).toBe('0990000000');
  });

  it('valida horarios y stock antes de mostrar confirmación; nunca habilita banca móvil', async () => {
    const solicitar = vi.fn(async () => json(configuracion));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    const form = html.querySelector<HTMLFormElement>('.formulario')!;
    const dialogo = html.querySelector('dialog')!;
    dialogo.showModal = vi.fn();
    form.querySelector<HTMLInputElement>('[name="stock_minimo_default"]')!.value = '2.5';
    fixture.componentInstance.preparar(eventoFormulario(form), dialogo);
    expect(fixture.componentInstance.error()).toContain('stock mínimo');
    form.querySelector<HTMLInputElement>('[name="stock_minimo_default"]')!.value = '3';
    form.querySelector<HTMLInputElement>('[name="abre-1"]')!.value = '20:00';
    form.querySelector<HTMLInputElement>('[name="cierra-1"]')!.value = '14:00';
    fixture.componentInstance.preparar(eventoFormulario(form), dialogo);
    expect(fixture.componentInstance.error()).toContain('horario');
    expect(dialogo.showModal).not.toHaveBeenCalled();
    expect(solicitar).toHaveBeenCalledTimes(2);
  });

  it('al estrechar un día envía solo los días 1 a 6, nunca el domingo, con horas entre 00:00 y 24:00', async () => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => json(opciones.method === 'PATCH' ? { cambio: true, configuracion } : configuracion));
    const fixture = await preparar(solicitar as typeof fetch);
    const form = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('.formulario')!;
    form.querySelector<HTMLInputElement>('[name="abre-1"]')!.value = '08:00';
    form.querySelector<HTMLInputElement>('[name="cierra-1"]')!.value = '20:00';
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    fixture.componentInstance.preparar(eventoFormulario(form), dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    await fixture.componentInstance.guardar(dialogo);
    const envio = solicitar.mock.calls.find(c => c[1].method === 'PATCH')!;
    const cuerpo = JSON.parse(envio[1].body as string);
    expect(cuerpo).toEqual({ horarios: { zona: 'America/Guayaquil', dias: [{ dia: 1, abre: '08:00', cierra: '20:00' }, { dia: 2, abre: '00:00', cierra: '24:00' }] } });
    expect(cuerpo.horarios.dias.some((d: { dia: number }) => d.dia === 0)).toBe(false);
    expect(cuerpo.horarios.dias.every((d: { abre: string; cierra: string }) => d.abre >= '00:00' && d.cierra <= '24:00' && d.abre < d.cierra)).toBe(true);
  });

  it('rechaza horas fuera de 00:00 a 24:00 y no abre la confirmación', async () => {
    const solicitar = vi.fn(async () => json(configuracion));
    const fixture = await preparar(solicitar as typeof fetch);
    const form = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('.formulario')!;
    const dialogo = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    dialogo.showModal = vi.fn();
    for (const [abre, cierra] of [['00:00', '24:30'], ['24:00', '24:00'], ['25:00', '26:00'], ['12:00', '12:00']]) {
      form.querySelector<HTMLInputElement>('[name="abre-1"]')!.value = abre;
      form.querySelector<HTMLInputElement>('[name="cierra-1"]')!.value = cierra;
      fixture.componentInstance.preparar(eventoFormulario(form), dialogo);
      expect(fixture.componentInstance.error()).toContain('00:00 y 24:00');
    }
    expect(dialogo.showModal).not.toHaveBeenCalled();
  });

  it('ignora un día 0 devuelto por el servidor: no se muestra y su presencia no cuenta como cambio', async () => {
    const conDomingo = { ...configuracion, horarios: { zona: 'America/Guayaquil', dias: [{ dia: 0, abre: '00:00', cierra: '24:00' }, ...configuracion.horarios.dias] } };
    const solicitar = vi.fn(async () => json(conDomingo));
    const fixture = await preparar(solicitar as typeof fetch);
    const html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('Domingo: cerrado');
    expect(html.querySelector('input[name="dia-0"]')).toBeNull();
    expect(fixture.componentInstance.configuracion()?.horarios.dias.map(d => d.dia)).toEqual([1, 2]);
    const dialogo = html.querySelector('dialog')!;
    dialogo.showModal = vi.fn();
    fixture.componentInstance.preparar(eventoFormulario(html.querySelector('.formulario')!), dialogo);
    expect(dialogo.showModal).not.toHaveBeenCalled();
    expect(fixture.componentInstance.aviso()).toContain('No hay cambios');
    expect(solicitar).toHaveBeenCalledTimes(2);
  });

  it.each([[403, 'sin_permiso', 'sin_permiso'], [404, 'no_encontrado', 'sin_fila'], [503, 'no_disponible', 'error']] as const)('GET %s %s retira formulario y muestra estado %s', async (estado, codigo, esperado) => {
    let respuesta = 200;
    const solicitar = vi.fn(async () => json(respuesta === 200 ? configuracion : { error: codigo }, respuesta));
    const fixture = await preparar(solicitar as typeof fetch);
    respuesta = estado;
    await fixture.componentInstance.cargar();
    fixture.detectChanges();
    expect(fixture.componentInstance.estado()).toBe(esperado);
    expect(fixture.componentInstance.configuracion()).toBeNull();
    expect(fixture.nativeElement.querySelector('.formulario')).toBeNull();
    expect(fixture.componentInstance.error()).not.toBe('');
  });

  it('GET 401 solicita retorno al acceso y elimina la configuración', async () => {
    let respuesta = 200;
    const solicitar = vi.fn(async () => json(respuesta === 200 ? configuracion : { error: 'sesion_no_valida' }, respuesta));
    const fixture = await preparar(solicitar as typeof fetch);
    const sesion = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(sesion);
    respuesta = 401;
    await fixture.componentInstance.cargar();
    expect(sesion).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.configuracion()).toBeNull();
  });

  it.each([[409, 'metodo_pago_no_habilitado'], [503, 'no_disponible']] as const)('PATCH %s %s no afirma éxito y exige recargar antes de reintentar', async (estado, codigo) => {
    const solicitar = vi.fn(async (_: string, opciones: RequestInit) => json(opciones.method === 'PATCH' ? { error: codigo } : configuracion, opciones.method === 'PATCH' ? estado : 200));
    const fixture = await preparar(solicitar as typeof fetch);
    const form = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('.formulario')!;
    form.querySelector<HTMLInputElement>('[name="nombre_comercial"]')!.value = 'Nombre nuevo';
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    fixture.componentInstance.preparar(eventoFormulario(form), dialogo);
    await fixture.componentInstance.guardar(dialogo);
    expect(fixture.componentInstance.configuracion()).toBeNull();
    expect(fixture.componentInstance.estado()).toBe('error');
    expect(fixture.componentInstance.aviso()).toBe('');
    expect(fixture.componentInstance.error()).not.toBe('');
  });
});
