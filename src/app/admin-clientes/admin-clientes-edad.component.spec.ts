import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminClientesComponent } from './admin-clientes.component';

const cliente = (estado = 'activo') => ({ id_usuario: '7', nombre_completo: 'Persona ficticia', estado, fecha_registro: '2026-12-20T15:00:00Z', numero_pedidos: 2 });
const pedido = { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'entregado', modalidad_entrega: 'retiro', fecha_pedido: '2026-12-22T15:00:00Z', total: '14.50' };
const detalle = (estado = 'activo') => ({ ...cliente(estado), actualizado_en: '2026-12-23T15:00:00Z', monto_total_pedidos: '14.50', direcciones: [], pedidos_recientes: [pedido] });
const lista = { clientes: [cliente()], pagina: 1, limite: 20, total: 1 };
const historial = { id_usuario: '7', pedidos: [pedido], pagina: 1, limite: 20, total: 1 };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

function servidor(verificacion: (opciones: RequestInit) => Response | Promise<Response>, estadoCuenta = 'activo') {
  return vi.fn(async (url: string, opciones: RequestInit) => url.includes('/verificacion-edad') ? verificacion(opciones) : json(url.includes('/pedidos?') ? historial : url.endsWith('/7') ? detalle(estadoCuenta) : lista));
}

async function abrir(solicitar: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminClientesComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.detectChanges();
  await fixture.componentInstance.cargarLista();
  await fixture.componentInstance.abrir('7');
  fixture.detectChanges();
  return { fixture, html: fixture.nativeElement as HTMLElement, c: fixture.componentInstance };
}

function dialogoFalso(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.showModal = vi.fn();
  d.close = vi.fn();
  return d;
}
const marcarTodas = (c: AdminClientesComponent) => c.confirmacionesEdad.set([true, true, true]);
const posts = (s: ReturnType<typeof vi.fn>) => s.mock.calls.filter(c => String(c[0]).includes('/verificacion-edad'));

describe('AdminClientesComponent: verificación presencial de mayoría de edad', () => {
  it('muestra la acción para una cuenta activa y el diálogo con las tres casillas y el aviso de privacidad', async () => {
    const { fixture, html, c } = await abrir(servidor(() => json({ verificada: true, nueva: true })));
    const botones = Array.from(html.querySelectorAll('button')).map(b => b.textContent?.trim());
    expect(botones).toContain('Registrar verificación presencial de mayoría de edad');
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    fixture.detectChanges();
    const cuadro = html.querySelector('dialog[aria-labelledby="titulo-confirmacion-edad"]')!;
    const textoDialogo = cuadro.textContent ?? '';
    expect(textoDialogo).toContain('Comprobé el documento de identidad vigente de la persona');
    expect(textoDialogo).toContain('La persona es mayor de 18 años');
    expect(textoDialogo).toContain('La identidad coincide con la cuenta');
    expect(textoDialogo).toContain('No se guardan copias ni datos del documento; solo queda constancia de la verificación en la auditoría');
    expect(cuadro.querySelectorAll('input[type="checkbox"]')).toHaveLength(3);
    expect(Array.from(cuadro.querySelectorAll('input[type="checkbox"]')).every(i => !(i as HTMLInputElement).checked)).toBe(true);
    expect(cuadro.querySelector('input[type="text"], input:not([type="checkbox"])')).toBeNull();
  });

  it('exige las tres casillas: con alguna sin marcar no envía nada y el botón queda deshabilitado', async () => {
    const solicitar = servidor(() => json({ verificada: true, nueva: true }));
    const { fixture, html, c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    fixture.detectChanges();
    const confirmar = () => Array.from(html.querySelectorAll('dialog[aria-labelledby="titulo-confirmacion-edad"] button')).find(b => b.textContent?.includes('Registrar verificación')) as HTMLButtonElement;
    expect(confirmar().disabled).toBe(true);
    c.confirmacionesEdad.set([true, true, false]);
    fixture.detectChanges();
    expect(confirmar().disabled).toBe(true);
    await c.confirmarVerificacionEdad(dialogo);
    expect(c.errorEdad()).toContain('tres confirmaciones');
    expect(posts(solicitar)).toHaveLength(0);
    const casillas = html.querySelectorAll<HTMLInputElement>('dialog[aria-labelledby="titulo-confirmacion-edad"] input[type="checkbox"]');
    casillas[2].checked = true;
    casillas[2].dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(c.confirmacionesEdad()).toEqual([true, true, true]);
    expect(confirmar().disabled).toBe(false);
  });

  it('registra la verificación una sola vez, muestra el resultado y cierra el diálogo', async () => {
    const solicitar = servidor(() => json({ verificada: true, nueva: true }));
    const { fixture, html, c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    marcarTodas(c);
    await c.confirmarVerificacionEdad(dialogo);
    expect(posts(solicitar)).toHaveLength(1);
    const [ruta, opciones] = posts(solicitar)[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/cuentas/7/verificacion-edad');
    expect(opciones.method).toBe('POST');
    expect(opciones.body).toBeUndefined();
    expect(c.resultadoEdad()).toEqual({ verificada: true, nueva: true });
    expect(dialogo.close).toHaveBeenCalledOnce();
    expect(c.confirmacionesEdad()).toEqual([false, false, false]);
    fixture.detectChanges();
    expect(html.textContent).toContain('Verificación presencial registrada según el servidor');
  });

  it('muestra que la verificación ya estaba registrada cuando nueva es false', async () => {
    const { fixture, html, c } = await abrir(servidor(() => json({ verificada: true, nueva: false })));
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    marcarTodas(c);
    await c.confirmarVerificacionEdad(dialogo);
    fixture.detectChanges();
    expect(html.textContent).toContain('ya estaba registrada');
    expect(html.textContent).not.toContain('registrada según el servidor');
  });

  it('un segundo clic mientras envía no duplica la solicitud', async () => {
    let liberar!: (r: Response) => void;
    const solicitar = servidor(() => new Promise<Response>(r => { liberar = r; }));
    const { c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    marcarTodas(c);
    const primera = c.confirmarVerificacionEdad(dialogo);
    const segunda = c.confirmarVerificacionEdad(dialogo);
    expect(c.ocupado()).toBe(true);
    await vi.waitFor(() => expect(posts(solicitar)).toHaveLength(1));
    liberar(json({ verificada: true, nueva: true }));
    await Promise.all([primera, segunda]);
    expect(posts(solicitar)).toHaveLength(1);
    expect(c.ocupado()).toBe(false);
  });

  it.each([
    [400, 'entrada_invalida', 'no es válido'],
    [403, 'sin_permiso', 'edad.verificar'],
    [404, 'cuenta_no_encontrada', 'no es una cuenta de cliente'],
    [409, 'cuenta_no_activa', 'cuenta activa'],
    [409, 'edad_no_permitida', 'mayor de 18'],
    [503, 'no_disponible', 'No se confirma ninguna verificación'],
  ] as const)('error %s %s se muestra en español sin afirmar la verificación', async (estado, codigo, texto) => {
    const { fixture, html, c } = await abrir(servidor(() => json({ error: codigo }, estado)));
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    marcarTodas(c);
    await c.confirmarVerificacionEdad(dialogo);
    fixture.detectChanges();
    expect(c.errorEdad()).toContain(texto);
    expect(c.resultadoEdad()).toBeNull();
    expect(html.textContent).not.toContain('Verificación presencial registrada');
    expect(dialogo.close).toHaveBeenCalledOnce();
    expect(c.ocupado()).toBe(false);
    expect(c.cliente()).not.toBeNull();
  });

  it('401 solicita volver al acceso y retira los datos', async () => {
    const { c } = await abrir(servidor(() => json({ error: 'sesion_no_valida' }, 401)));
    const vencida = vi.fn();
    c.sesionVencida.subscribe(vencida);
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    marcarTodas(c);
    await c.confirmarVerificacionEdad(dialogo);
    expect(vencida).toHaveBeenCalledOnce();
    expect(c.cliente()).toBeNull();
    expect(c.resultadoEdad()).toBeNull();
  });

  it('una cuenta no activa no permite verificar: botón deshabilitado, aviso y sin envío', async () => {
    const solicitar = servidor(() => json({ verificada: true, nueva: true }), 'bloqueado');
    const { html, c } = await abrir(solicitar);
    const boton = Array.from(html.querySelectorAll('button')).find(b => b.textContent?.includes('Registrar verificación presencial')) as HTMLButtonElement;
    expect(boton.disabled).toBe(true);
    expect(html.textContent).toContain('Solo se puede verificar una cuenta activa');
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    expect(dialogo.showModal).not.toHaveBeenCalled();
    expect(posts(solicitar)).toHaveLength(0);
  });

  it('no pide ni guarda documento, fecha de nacimiento ni almacenamiento local', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const solicitar = servidor(() => json({ verificada: true, nueva: true }));
    const { html, c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    marcarTodas(c);
    await c.confirmarVerificacionEdad(dialogo);
    expect(guardar).not.toHaveBeenCalled();
    expect(html.querySelector('dialog[aria-labelledby="titulo-confirmacion-edad"] input[type="text"], dialog[aria-labelledby="titulo-confirmacion-edad"] input[type="date"], dialog[aria-labelledby="titulo-confirmacion-edad"] textarea')).toBeNull();
    expect(JSON.stringify(posts(solicitar)[0])).not.toMatch(/documento|nacimiento|cedula|imagen/i);
    guardar.mockRestore();
  });

  it('al abrir otro cliente se reinician el resultado y las casillas', async () => {
    const { c } = await abrir(servidor(() => json({ verificada: true, nueva: true })));
    const dialogo = dialogoFalso();
    c.abrirVerificacionEdad(dialogo);
    marcarTodas(c);
    await c.confirmarVerificacionEdad(dialogo);
    expect(c.resultadoEdad()).not.toBeNull();
    await c.abrir('7');
    expect(c.resultadoEdad()).toBeNull();
    expect(c.confirmacionesEdad()).toEqual([false, false, false]);
  });
});
