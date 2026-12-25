import { describe, expect, it, vi } from 'vitest';
import { ErrorAdminApi } from '../admin-ventas/api-comun';
import { AdminGastosService, esMontoGastoValido } from './admin-gastos.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const gasto = { id_gasto: '4', tipo: 'combustible', periodo_inicio: '2026-01-01', periodo_fin: '2026-01-31', monto: '25.50', descripcion: null, fecha_registro: '2026-01-10T12:00:00.000Z' };

describe('AdminGastosService', () => {
  it('valida montos como texto decimal positivo', () => {
    expect(esMontoGastoValido('25.5')).toBe(true);
    expect(esMontoGastoValido('0.01')).toBe(true);
    for (const malo of ['0', '0.00', '-1', '1.234', 'abc', '']) expect(esMontoGastoValido(malo)).toBe(false);
  });

  it('registra con Bearer y cuerpo cerrado, y devuelve el gasto del servidor', async () => {
    const solicitar = vi.fn(async () => json({ gasto: { ...gasto, mes: '2026-01' } }, 201));
    const servicio = new AdminGastosService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.registrar({ tipo: 'combustible', mes: '2026-01', monto: '25.50', descripcion: ' Semana 1 ' });
    expect(resultado).toEqual(gasto);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/gastos');
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Content-Type': 'application/json' });
    expect((opciones.headers as Record<string, string>)['Idempotency-Key']).toBeUndefined();
    expect(JSON.parse(opciones.body as string)).toEqual({ tipo: 'combustible', mes: '2026-01', monto: '25.50', descripcion: 'Semana 1' });
  });

  it('rechaza entradas inválidas sin llamar a la red', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminGastosService(() => 't', solicitar as unknown as typeof fetch);
    for (const entrada of [{ tipo: 'otro', mes: '2026-01', monto: '1' }, { tipo: 'transporte', mes: '2026-1', monto: '1' }, { tipo: 'transporte', mes: '2026-01', monto: '0' }, { tipo: 'transporte', mes: '2026-01', monto: '1', descripcion: '  ' }] as never[]) {
      await expect(servicio.registrar(entrada)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('conserva los errores del Backend y rechaza éxitos incompletos', async () => {
    for (const [estado, codigo] of [[401, 'sesion_no_valida'], [403, 'sin_permiso'], [409, 'conflicto_concurrencia'], [503, 'no_disponible']] as const) {
      const servicio = new AdminGastosService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      await expect(servicio.registrar({ tipo: 'transporte', mes: '2026-01', monto: '1' })).rejects.toEqual(new ErrorAdminApi(estado, codigo));
    }
    const incompleto = new AdminGastosService(() => 't', vi.fn(async () => json({ gasto: { id_gasto: '1' } }, 201)) as typeof fetch);
    await expect(incompleto.registrar({ tipo: 'transporte', mes: '2026-01', monto: '1' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('lista el mes con totales por tipo y total_mes', async () => {
    const solicitar = vi.fn(async () => json({ mes: '2026-01', periodo_inicio: '2026-01-01', periodo_fin: '2026-01-31', datos: [gasto], paginacion: { pagina: 1, limite: 20, total: 1 }, totales_por_tipo: [{ tipo: 'combustible', registros: 1, monto_total: '25.50' }, { tipo: 'transporte', registros: 0, monto_total: '0.00' }], total_mes: '25.50' }));
    const pagina = await new AdminGastosService(() => 't', solicitar as typeof fetch).listar({ mes: '2026-01', tipo: 'combustible', pagina: 1, limite: 20 });
    expect(pagina.total_mes).toBe('25.50');
    expect(pagina.totales_por_tipo).toHaveLength(2);
    expect((solicitar.mock.calls[0] as unknown as [string])[0]).toBe('/api/admin/gastos?mes=2026-01&pagina=1&limite=20&tipo=combustible');
    const malo = new AdminGastosService(() => 't', vi.fn(async () => json({ mes: '2026-01', datos: [], paginacion: { pagina: 1, limite: 20, total: 0 }, totales_por_tipo: [], total_mes: 25.5 })) as typeof fetch);
    await expect(malo.listar({ mes: '2026-01', pagina: 1, limite: 20 })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });
});
