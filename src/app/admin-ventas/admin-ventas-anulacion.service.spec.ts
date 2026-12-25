import { describe, expect, it, vi } from 'vitest';
import { AdminVentasService, esMotivoValido } from './admin-ventas.service';
import { ErrorAdminApi, mensajeApi } from './api-comun';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const resultado = { id_venta: '5', numero_venta: 'VP-20260101-ABCDEF1234', estado: 'anulada', origen: 'presencial', stock_devuelto: true, idempotente: false };

describe('AdminVentasService.anular', () => {
  it('envía POST con Bearer, cuerpo cerrado {motivo} recortado e Idempotency-Key, y valida la respuesta', async () => {
    const solicitar = vi.fn(async () => json(resultado));
    const servicio = new AdminVentasService(() => 'token-ficticio', solicitar as typeof fetch);
    const r = await servicio.anular('5', '  Error de digitación  ', 'clave-de-prueba-0001');
    expect(r).toEqual(resultado);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/ventas/5/anulacion');
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Idempotency-Key': 'clave-de-prueba-0001', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    expect(JSON.parse(opciones.body as string)).toEqual({ motivo: 'Error de digitación' });
    expect(url).not.toContain('token-ficticio');
  });

  it('acepta idempotente:true y stock_devuelto:false para ventas de pedido', async () => {
    const servicio = new AdminVentasService(() => 't', vi.fn(async () => json({ ...resultado, origen: 'pedido', stock_devuelto: false, idempotente: true })) as typeof fetch);
    expect(await servicio.anular('5', 'Motivo')).toMatchObject({ origen: 'pedido', stock_devuelto: false, idempotente: true });
  });

  it('rechaza motivo, identificador y clave inválidos antes de la red', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminVentasService(() => 't', solicitar as unknown as typeof fetch);
    for (const [id, motivo, clave] of [['x', 'Motivo', undefined], ['5', '', undefined], ['5', '   ', undefined], ['5', 'a'.repeat(256), undefined], ['5', 'con\u0007control', undefined], ['5', 'Motivo', 'corta']] as const) {
      await expect(servicio.anular(id, motivo, clave)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
    expect(esMotivoValido('a'.repeat(255))).toBe(true);
    expect(esMotivoValido('a'.repeat(256))).toBe(false);
  });

  it('rechaza respuestas que no confirman la anulación de la misma venta', async () => {
    for (const mala of [{ ...resultado, id_venta: '9' }, { ...resultado, estado: 'registrada' }, { ...resultado, origen: 'otro' }, { ...resultado, stock_devuelto: 'si' }, { id_venta: '5' }]) {
      const servicio = new AdminVentasService(() => 't', vi.fn(async () => json(mala)) as typeof fetch);
      await expect(servicio.anular('5', 'Motivo')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
  });

  it.each([[401, 'sesion_no_valida', 'sesión'], [403, 'sin_permiso', 'permiso'], [404, 'no_encontrado', 'no existe'], [409, 'estado_cambiado', 'cambió'], [409, 'venta_no_anulable', 'no se puede anular'], [409, 'stock_maximo_excedido', 'máximo'], [409, 'clave_idempotencia_reutilizada', 'otros datos'], [503, 'no_disponible', 'no disponible']] as const)('conserva %s %s y lo traduce al español', async (estado, codigo, texto) => {
    const servicio = new AdminVentasService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    const error = await servicio.anular('5', 'Motivo').catch((e: unknown) => e);
    expect(error).toEqual(new ErrorAdminApi(estado, codigo));
    expect(mensajeApi(error)).toContain(texto);
  });
});
