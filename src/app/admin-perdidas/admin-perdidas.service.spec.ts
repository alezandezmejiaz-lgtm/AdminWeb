import { describe, expect, it, vi } from 'vitest';
import { ErrorAdminApi } from '../admin-ventas/api-comun';
import { AdminPerdidasService } from './admin-perdidas.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const base = { id_movimiento: '3', id_producto: '7', tipo: 'salida', causa: 'danado', cantidad: 2, cantidad_cambio: -2, stock_anterior: 5, stock_actual: 3, stock_minimo: 1, estado: 'disponible', repetida: false };

describe('AdminPerdidasService', () => {
  it('registra con causa sin tilde, Idempotency-Key y resultado valorado', async () => {
    const solicitar = vi.fn(async () => json({ ...base, valorada: true, costo_unitario: '2.00', valor_perdida: '4.00' }, 201));
    const servicio = new AdminPerdidasService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.registrar({ id_producto: '7', causa: 'danado', cantidad: 2, observacion: ' Se cayó ' }, 'clave-de-prueba-0001');
    expect(resultado).toMatchObject({ valorada: true, costo_unitario: '2.00', valor_perdida: '4.00', stock_actual: 3, repetida: false });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/inventario/perdidas');
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Idempotency-Key': 'clave-de-prueba-0001' });
    expect(JSON.parse(opciones.body as string)).toEqual({ id_producto: '7', causa: 'danado', cantidad: 2, observacion: 'Se cayó' });
  });

  it('acepta una pérdida sin valorar y exige costo y valor cuando valorada es true', async () => {
    const sin = await new AdminPerdidasService(() => 't', vi.fn(async () => json({ ...base, valorada: false }, 201)) as typeof fetch).registrar({ id_producto: '7', causa: 'roto', cantidad: 2 });
    expect(sin.valorada).toBe(false);
    expect(sin.costo_unitario).toBeUndefined();
    const incoherente = new AdminPerdidasService(() => 't', vi.fn(async () => json({ ...base, valorada: true }, 201)) as typeof fetch);
    await expect(incoherente.registrar({ id_producto: '7', causa: 'roto', cantidad: 2 })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('valida la entrada antes de enviar', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminPerdidasService(() => 't', solicitar as unknown as typeof fetch);
    for (const entrada of [{ id_producto: 'x', causa: 'roto', cantidad: 1 }, { id_producto: '7', causa: 'dañado', cantidad: 1 }, { id_producto: '7', causa: 'roto', cantidad: 0 }, { id_producto: '7', causa: 'roto', cantidad: 1.5 }, { id_producto: '7', causa: 'roto', cantidad: 1, observacion: ' ' }] as never[]) {
      await expect(servicio.registrar(entrada)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('conserva los errores del Backend', async () => {
    for (const [estado, codigo] of [[401, 'sesion_no_valida'], [403, 'sin_permiso'], [404, 'no_encontrado'], [409, 'stock_insuficiente'], [503, 'no_disponible']] as const) {
      const servicio = new AdminPerdidasService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      await expect(servicio.registrar({ id_producto: '7', causa: 'roto', cantidad: 1 })).rejects.toEqual(new ErrorAdminApi(estado, codigo));
    }
  });

  it('lista el mes con total valorado y valida filas', async () => {
    const fila = { id_perdida: '1', fecha: '2026-01-02T10:00:00.000Z', producto: 'Producto de prueba', causa: 'caducado', cantidad: 2, costo_unitario: '2.00', valor_perdida: '4.00' };
    const solicitar = vi.fn(async () => json({ mes: '2026-01', datos: [fila], paginacion: { pagina: 1, limite: 20, total: 1 }, total_mes: { registros: 1, valor_perdida: '4.00' } }));
    const pagina = await new AdminPerdidasService(() => 't', solicitar as typeof fetch).listar({ mes: '2026-01', producto: '7', pagina: 1, limite: 20 });
    expect(pagina.total_mes).toEqual({ registros: 1, valor_perdida: '4.00' });
    expect((solicitar.mock.calls[0] as unknown as [string])[0]).toBe('/api/admin/inventario/perdidas?mes=2026-01&pagina=1&limite=20&producto=7');
    const malo = new AdminPerdidasService(() => 't', vi.fn(async () => json({ mes: '2026-01', datos: [{ ...fila, valor_perdida: 4 }], paginacion: { pagina: 1, limite: 20, total: 1 }, total_mes: { registros: 1, valor_perdida: '4.00' } })) as typeof fetch);
    await expect(malo.listar({ mes: '2026-01', pagina: 1, limite: 20 })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });
});
