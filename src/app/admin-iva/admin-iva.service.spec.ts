import { describe, expect, it, vi } from 'vitest';
import { AdminIvaService, ErrorIvaApi, mensajeIva } from './admin-iva.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const tarifas = [
  { id_tarifa_iva: '1', tarifa: '12.00', vigente_desde: '2020-01-01', descripcion: null },
  { id_tarifa_iva: '2', tarifa: '15.00', vigente_desde: '2024-04-01', descripcion: 'Vigente' },
];

describe('AdminIvaService', () => {
  it('lista tarifas con Bearer en cabecera, sin caché y con vigente_desde descendente', async () => {
    const solicitar = vi.fn(async () => json({ datos: tarifas }));
    const servicio = new AdminIvaService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.listarTarifas();
    expect(resultado.map(t => t.id_tarifa_iva)).toEqual(['2', '1']);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/iva/tarifas');
    expect(opciones.method).toBe('GET');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' });
    expect(opciones.cache).toBe('no-store');
    expect(url).not.toContain('token-ficticio');
  });

  it('rechaza respuestas malformadas de tarifas', async () => {
    const servicio = new AdminIvaService(() => 't', vi.fn(async () => json({ datos: [{ id_tarifa_iva: '1', tarifa: 15 }] })) as typeof fetch);
    await expect(servicio.listarTarifas()).rejects.toEqual(new ErrorIvaApi(503, 'respuesta_invalida'));
  });

  it('crea una tarifa enviando tarifa y fecha como texto, y valida antes de enviar', async () => {
    const solicitar = vi.fn(async () => json({ tarifa: tarifas[1] }, 201));
    const servicio = new AdminIvaService(() => 't', solicitar as typeof fetch);
    const creada = await servicio.crearTarifa({ tarifa: '15', vigente_desde: '2024-04-01', descripcion: ' Vigente ' });
    expect(creada.tarifa).toBe('15.00');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/iva/tarifas');
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(JSON.parse(opciones.body as string)).toEqual({ tarifa: '15', vigente_desde: '2024-04-01', descripcion: 'Vigente' });
    for (const invalida of [{ tarifa: '100.01', vigente_desde: '2024-04-01' }, { tarifa: '1.234', vigente_desde: '2024-04-01' }, { tarifa: '-1', vigente_desde: '2024-04-01' }, { tarifa: '15', vigente_desde: '2024-02-30' }, { tarifa: '15', vigente_desde: '2024-04-01', descripcion: ' ' }]) {
      await expect(servicio.crearTarifa(invalida)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).toHaveBeenCalledTimes(1);
  });

  it('registra costo con PATCH y acepta cambio:false; omite procedencia cuando no se indica', async () => {
    const solicitar = vi.fn(async () => json({ cambio: false, producto: { id_producto: '7', costo_adquisicion: '10.50', procedencia: null } }));
    const servicio = new AdminIvaService(() => 't', solicitar as typeof fetch);
    const resultado = await servicio.actualizarCosto('7', { costo_adquisicion: '10.50' });
    expect(resultado).toEqual({ cambio: false, producto: { id_producto: '7', costo_adquisicion: '10.50', procedencia: null } });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/productos/7/costo');
    expect(opciones.method).toBe('PATCH');
    expect(JSON.parse(opciones.body as string)).toEqual({ costo_adquisicion: '10.50' });
    await servicio.actualizarCosto('7', { costo_adquisicion: '0', procedencia: ' Proveedor ' });
    expect(JSON.parse((solicitar.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({ costo_adquisicion: '0', procedencia: 'Proveedor' });
    for (const [id, cambio] of [['7', { costo_adquisicion: '-1' }], ['7', { costo_adquisicion: '1.999' }], ['abc', { costo_adquisicion: '1' }], ['7', { costo_adquisicion: '1', procedencia: '' }]] as const) {
      await expect(servicio.actualizarCosto(id, cambio)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).toHaveBeenCalledTimes(2);
  });

  it('rechaza un éxito de costo incompleto o de otro producto', async () => {
    const otro = new AdminIvaService(() => 't', vi.fn(async () => json({ cambio: true, producto: { id_producto: '8', costo_adquisicion: '1.00', procedencia: null } })) as typeof fetch);
    await expect(otro.actualizarCosto('7', { costo_adquisicion: '1' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    const incompleto = new AdminIvaService(() => 't', vi.fn(async () => json({ cambio: true })) as typeof fetch);
    await expect(incompleto.actualizarCosto('7', { costo_adquisicion: '1' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('conserva estado y código del Backend y los traduce al español', async () => {
    for (const [estado, codigo, texto] of [[401, 'sesion_no_valida', 'sesión'], [403, 'sin_permiso', 'permiso'], [404, 'no_encontrado', 'producto'], [409, 'tarifa_duplicada', 'Ya existe una tarifa con esa fecha de vigencia'], [503, 'no_disponible', 'no disponible']] as const) {
      const servicio = new AdminIvaService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      await expect(servicio.crearTarifa({ tarifa: '15', vigente_desde: '2024-04-01' })).rejects.toEqual(new ErrorIvaApi(estado, codigo));
      expect(mensajeIva(new ErrorIvaApi(estado, codigo))).toContain(texto);
    }
    expect(mensajeIva(new Error('red'))).toContain('No se pudo conectar');
  });
});
