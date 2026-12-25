import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminClientesComponent } from './admin-clientes.component';

const cliente = { id_usuario: '7', nombre_completo: 'Persona ficticia', estado: 'activo', fecha_registro: '2026-12-20T15:00:00Z', numero_pedidos: 2 };
const pedido = { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'entregado', modalidad_entrega: 'retiro', fecha_pedido: '2026-12-22T15:00:00Z', total: '14.50' };
const detalle = (extra: object = {}) => ({ ...cliente, actualizado_en: '2026-12-23T15:00:00Z', monto_total_pedidos: '14.50', direcciones: [], pedidos_recientes: [pedido], ...extra });
const lista = { clientes: [cliente], pagina: 1, limite: 20, total: 1 };
const historial = { id_usuario: '7', pedidos: [pedido], pagina: 1, limite: 20, total: 1 };
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

function servidor(extra: object, nota: (opciones: RequestInit) => Response) {
  return vi.fn(async (url: string, opciones: RequestInit) => url.endsWith('/nota') ? nota(opciones) : json(url.includes('/pedidos?') ? historial : url.endsWith('/7') ? detalle(extra) : lista));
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
const puts = (s: ReturnType<typeof vi.fn>) => s.mock.calls.filter(c => (c[1] as RequestInit).method === 'PUT');

describe('AdminClientesComponent: nota administrativa y compras', () => {
  it('muestra la nota con el aviso de confidencialidad y el contador N/1000', async () => {
    const { fixture, html, c } = await abrir(servidor({ nota_administrativa: 'Prefiere retiro' }, () => json({})));
    const texto = html.textContent ?? '';
    expect(texto).toContain('Nota administrativa (interna)');
    expect(texto).toContain('Solo la ve el personal autorizado; el cliente nunca la ve');
    expect(html.querySelector('.nota-actual')?.textContent).toBe('Prefiere retiro');
    expect(texto).toContain('15/1000');
    c.nota.set('Prefiere retiro y avisar');
    fixture.detectChanges();
    expect(html.textContent).toContain('24/1000');
    expect(Array.from(html.querySelectorAll('button')).map(b => b.textContent?.trim())).toEqual(expect.arrayContaining(['Guardar nota', 'Borrar nota']));
  });

  it('muestra la nota como texto plano, sin interpretar HTML', async () => {
    const { html } = await abrir(servidor({ nota_administrativa: '<b>negrita</b><script>x</script>' }, () => json({})));
    expect(html.querySelector('.nota-actual')?.textContent).toBe('<b>negrita</b><script>x</script>');
    expect(html.querySelector('.nota-actual b')).toBeNull();
    expect(html.querySelector('.nota-actual script')).toBeNull();
  });

  it('sin permiso de lectura el servidor no entrega la nota y el bloque no aparece', async () => {
    const { html } = await abrir(servidor({}, () => json({})));
    expect(html.textContent).not.toContain('Nota administrativa (interna)');
  });

  it('nota_administrativa_disponible:false muestra «La nota no está disponible todavía» sin error ni editor', async () => {
    const { fixture, html, c } = await abrir(servidor({ nota_administrativa_disponible: false }, () => json({})));
    expect(html.textContent).toContain('La nota no está disponible todavía');
    expect(html.querySelector('textarea')).toBeNull();
    expect(html.querySelector('[role="alert"]')).toBeNull();
    c.prepararNota(dialogoFalso());
    expect(c.notaPendiente()).toBeNull();
    expect(fixture.nativeElement).toBeTruthy();
  });

  it('Guardar nota pide confirmación antes de enviar y muestra el resultado', async () => {
    const solicitar = servidor({ nota_administrativa: 'Anterior' }, () => json({ id_usuario: '7', cambio: true, longitud: 5 }));
    const { fixture, html, c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.nota.set('  Nueva ');
    c.prepararNota(dialogo);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(c.notaPendiente()).toBe('Nueva');
    expect(puts(solicitar)).toHaveLength(0);
    await c.confirmarNota(dialogo);
    const [ruta, opciones] = puts(solicitar)[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/clientes/7/nota');
    expect(JSON.parse(opciones.body as string)).toEqual({ nota: 'Nueva' });
    expect(c.avisoNota()).toContain('Nota guardada según el servidor');
    expect(c.cliente()?.nota_administrativa).toBe('Nueva');
    expect(dialogo.close).toHaveBeenCalledOnce();
    fixture.detectChanges();
    expect(html.querySelector('.nota-actual')?.textContent).toBe('Nueva');
  });

  it('muestra el resultado sin cambios cuando el servidor responde cambio:false', async () => {
    const { c } = await abrir(servidor({ nota_administrativa: 'Anterior' }, () => json({ id_usuario: '7', cambio: false, longitud: 4 })));
    const dialogo = dialogoFalso();
    c.nota.set('Otra');
    c.prepararNota(dialogo);
    await c.confirmarNota(dialogo);
    expect(c.avisoNota()).toContain('no hubo cambios');
  });

  it('no envía nada si la nota no cambió o supera 1000 caracteres', async () => {
    const solicitar = servidor({ nota_administrativa: 'Igual' }, () => json({}));
    const { c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.prepararNota(dialogo);
    expect(c.avisoNota()).toContain('No hay cambios');
    c.nota.set('a'.repeat(1001));
    c.prepararNota(dialogo);
    expect(c.errorNota()).toContain('1000');
    expect(dialogo.showModal).not.toHaveBeenCalled();
    expect(puts(solicitar)).toHaveLength(0);
  });

  it('Borrar nota pide confirmación y envía la nota vacía', async () => {
    const solicitar = servidor({ nota_administrativa: 'Para borrar' }, () => json({ id_usuario: '7', cambio: true, longitud: 0 }));
    const { fixture, html, c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.prepararNota(dialogo, true);
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(c.notaPendiente()).toBe('');
    expect(puts(solicitar)).toHaveLength(0);
    await c.confirmarNota(dialogo);
    expect(JSON.parse((puts(solicitar)[0][1] as RequestInit).body as string)).toEqual({ nota: '' });
    expect(c.avisoNota()).toContain('Nota borrada');
    expect(c.cliente()?.nota_administrativa).toBeNull();
    expect(c.nota()).toBe('');
    fixture.detectChanges();
    expect(html.querySelector('.nota-actual')).toBeNull();
  });

  it('un segundo clic mientras guarda no duplica el envío', async () => {
    let liberar!: (r: Response) => void;
    const solicitar = servidor({ nota_administrativa: 'Anterior' }, () => new Promise<Response>(r => { liberar = r; }) as unknown as Response);
    const { c } = await abrir(solicitar);
    const dialogo = dialogoFalso();
    c.nota.set('Nueva');
    c.prepararNota(dialogo);
    const primera = c.confirmarNota(dialogo);
    const segunda = c.confirmarNota(dialogo);
    await vi.waitFor(() => expect(puts(solicitar)).toHaveLength(1));
    liberar(json({ id_usuario: '7', cambio: true, longitud: 5 }));
    await Promise.all([primera, segunda]);
    expect(puts(solicitar)).toHaveLength(1);
    expect(c.ocupado()).toBe(false);
  });

  it('403 al guardar oculta la nota y muestra el mensaje de permiso', async () => {
    const { fixture, html, c } = await abrir(servidor({ nota_administrativa: 'Secreta' }, () => json({ error: 'sin_permiso' }, 403)));
    const dialogo = dialogoFalso();
    c.nota.set('Otra');
    c.prepararNota(dialogo);
    await c.confirmarNota(dialogo);
    fixture.detectChanges();
    expect(c.notaOculta()).toBe(true);
    expect(c.errorNota()).toContain('permiso');
    expect(html.textContent).not.toContain('Secreta');
    expect(html.querySelector('textarea')).toBeNull();
    expect(c.cliente()).not.toBeNull();
  });

  it.each([[400, 'entrada_invalida', 'nota'], [503, 'no_disponible', 'no se confirma']] as const)('PUT %s %s muestra el error sin afirmar éxito y conserva la nota anterior', async (estado, codigo, texto) => {
    const { c } = await abrir(servidor({ nota_administrativa: 'Anterior' }, () => json({ error: codigo }, estado)));
    const dialogo = dialogoFalso();
    c.nota.set('Nueva');
    c.prepararNota(dialogo);
    await c.confirmarNota(dialogo);
    expect(c.errorNota()).toContain(texto);
    expect(c.avisoNota()).toBe('');
    expect(c.cliente()?.nota_administrativa).toBe('Anterior');
  });

  it('404 al guardar retira el perfil y 401 solicita volver al acceso', async () => {
    const respuestas = { codigo: 'no_encontrado', estado: 404 };
    const solicitar = servidor({ nota_administrativa: 'Anterior' }, () => json({ error: respuestas.codigo }, respuestas.estado));
    const { c } = await abrir(solicitar);
    const vencida = vi.fn();
    c.sesionVencida.subscribe(vencida);
    const dialogo = dialogoFalso();
    c.nota.set('Nueva');
    c.prepararNota(dialogo);
    await c.confirmarNota(dialogo);
    expect(c.cliente()).toBeNull();
    expect(c.error()).toContain('no encontrado');
    const otra = await abrir(servidor({ nota_administrativa: 'Anterior' }, () => json({ error: 'sesion_no_valida' }, 401)));
    const v2 = vi.fn();
    otra.c.sesionVencida.subscribe(v2);
    otra.c.nota.set('Nueva');
    otra.c.prepararNota(dialogo);
    await otra.c.confirmarNota(dialogo);
    expect(v2).toHaveBeenCalledOnce();
    expect(otra.c.cliente()).toBeNull();
    expect(vencida).not.toHaveBeenCalled();
  });

  it('las compras se describen como pedidos entregados y el historial no pide otros estados', async () => {
    const solicitar = servidor({}, () => json({}));
    const { html } = await abrir(solicitar);
    const texto = html.textContent ?? '';
    expect(texto).toContain('Compras (pedidos entregados)');
    expect(texto).toContain('Total de compras (pedidos entregados)');
    expect(texto).toContain('Compras recientes (pedidos entregados)');
    expect(texto).toContain('Historial de compras (pedidos entregados)');
    expect(texto).not.toContain('no cancelados');
    const rutas = solicitar.mock.calls.map(c => String(c[0])).filter(r => r.includes('/pedidos?'));
    expect(rutas.length).toBeGreaterThan(0);
    for (const ruta of rutas) expect(ruta).not.toContain('estado=');
  });

  it('no guarda datos en almacenamiento local', async () => {
    const guardar = vi.spyOn(Storage.prototype, 'setItem');
    const { c } = await abrir(servidor({ nota_administrativa: 'Anterior' }, () => json({ id_usuario: '7', cambio: true, longitud: 5 })));
    const dialogo = dialogoFalso();
    c.nota.set('Nueva');
    c.prepararNota(dialogo);
    await c.confirmarNota(dialogo);
    expect(guardar).not.toHaveBeenCalled();
    guardar.mockRestore();
  });
});
