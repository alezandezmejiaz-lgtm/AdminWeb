import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminAsistentesConsumoComponent } from './admin-asistentes-consumo.component';

const consumo = (extra: object = {}) => ({
  mes: '2026-12',
  consumido_usd: '1.250000',
  reservado_usd: '0.500000',
  limite_alerta_usd: '4.00',
  limite_bloqueo_usd: '5.00',
  estado: 'normal',
  consultas_por_asistente: [{ asistente: 'aac-001', consultas: 3 }, { asistente: 'aac-002', consultas: 0 }, { asistente: 'aac-003', consultas: 7 }],
  ...extra,
});
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
afterEach(() => vi.unstubAllGlobals());

async function preparar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(AdminAsistentesConsumoComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  const vencida = vi.fn();
  fixture.componentInstance.sesionVencida.subscribe(vencida);
  fixture.detectChanges();
  await vi.waitFor(() => expect(fixture.componentInstance.estadoVista()).not.toBe('cargando'));
  fixture.detectChanges();
  return { fixture, html: fixture.nativeElement as HTMLElement, vencida };
}

describe('AdminAsistentesConsumoComponent', () => {
  it('muestra tarjetas, restante en micro-dólares, estado con texto y tabla por asistente', async () => {
    const { html } = await preparar(vi.fn(async () => json(consumo())) as typeof fetch);
    const texto = html.textContent ?? '';
    expect(texto).toContain('diciembre de 2026');
    expect(texto).toContain('USD 1.250000');
    expect(texto).toContain('USD 0.500000');
    expect(texto).toContain('USD 3.250000');
    expect(texto).toContain('Estado: Normal');
    expect(html.querySelector('table caption')?.textContent).toContain('Consultas por asistente');
    expect(html.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(html.querySelector('tbody tr:nth-child(3)')?.textContent).toContain('7');
  });

  it('la barra de progreso es accesible y expone el valor en texto', async () => {
    const { html } = await preparar(vi.fn(async () => json(consumo())) as typeof fetch);
    const barra = html.querySelector('[role="progressbar"]') as HTMLElement;
    expect(barra.getAttribute('aria-valuemin')).toBe('0');
    expect(barra.getAttribute('aria-valuemax')).toBe('100');
    expect(barra.getAttribute('aria-valuenow')).toBe('35');
    expect(barra.getAttribute('aria-valuetext')).toContain('USD 1.750000 de USD 5.00');
    expect(html.querySelector('.ayuda')?.textContent).toContain('USD 1.750000 de USD 5.00');
  });

  it('etiqueta Alerta y Bloqueado con texto, no solo color, y restante en cero', async () => {
    const alerta = await preparar(vi.fn(async () => json(consumo({ consumido_usd: '3.000000', reservado_usd: '1.000000', estado: 'alerta' }))) as typeof fetch);
    expect(alerta.html.textContent).toContain('Estado: Alerta desde USD 4.00');
    expect(alerta.html.textContent).toContain('USD 1.000000');
    const bloqueado = await preparar(vi.fn(async () => json(consumo({ consumido_usd: '5.000000', reservado_usd: '0.250000', estado: 'bloqueado' }))) as typeof fetch);
    expect(bloqueado.html.textContent).toContain('Estado: Bloqueado desde USD 5.00');
    expect(bloqueado.html.textContent).toContain('USD 0.000000');
    expect((bloqueado.html.querySelector('[role="progressbar"]') as HTMLElement).getAttribute('aria-valuenow')).toBe('100');
  });

  it('Actualizar vuelve a consultar y se desactiva mientras carga', async () => {
    const solicitar = vi.fn(async () => json(consumo()));
    const { fixture, html } = await preparar(solicitar as unknown as typeof fetch);
    const boton = Array.from(html.querySelectorAll('button')).find(b => b.textContent?.includes('Actualizar')) as HTMLButtonElement;
    boton.click();
    fixture.detectChanges();
    expect(boton.disabled).toBe(true);
    expect(html.querySelector('[role="status"]')?.textContent).toContain('Cargando');
    await vi.waitFor(() => expect(fixture.componentInstance.estadoVista()).toBe('listo'));
    expect(solicitar).toHaveBeenCalledTimes(2);
  });

  it('401 avisa sesión vencida y retira los datos', async () => {
    const { html, vencida, fixture } = await preparar(vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)) as typeof fetch);
    expect(vencida).toHaveBeenCalledTimes(1);
    expect(html.querySelector('[role="alert"]')?.textContent).toContain('sesión terminó');
    expect(fixture.componentInstance.consumo()).toBeNull();
    expect(html.querySelector('table')).toBeNull();
  });

  it('403 y 503 muestran mensajes en español sin cerrar la sesión', async () => {
    const prohibido = await preparar(vi.fn(async () => json({ error: 'sin_permiso' }, 403)) as typeof fetch);
    expect(prohibido.vencida).not.toHaveBeenCalled();
    expect(prohibido.html.querySelector('[role="alert"]')?.textContent).toContain('No tiene permiso');
    expect(prohibido.fixture.componentInstance.estadoVista()).toBe('sin_permiso');
    const caido = await preparar(vi.fn(async () => json({ error: 'no_disponible' }, 503)) as typeof fetch);
    expect(caido.vencida).not.toHaveBeenCalled();
    expect(caido.html.querySelector('[role="alert"]')?.textContent).toContain('no disponible');
    expect(caido.html.querySelector('table')).toBeNull();
  });

  it('no usa almacenamiento local ni escribe el token en el DOM', async () => {
    const lectura = vi.spyOn(Storage.prototype, 'setItem');
    const { html } = await preparar(vi.fn(async () => json(consumo())) as typeof fetch);
    expect(lectura).not.toHaveBeenCalled();
    expect(html.innerHTML).not.toContain('ficticio');
    lectura.mockRestore();
  });
});
