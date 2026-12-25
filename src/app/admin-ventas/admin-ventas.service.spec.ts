import { describe, expect, it, vi } from 'vitest';
import { AdminVentasService } from './admin-ventas.service';
import { ErrorAdminApi, centimosATexto, generarClave, mensajeApi, textoACentimos } from './api-comun';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const comprobante = { id_venta: '5', numero_venta: 'VP-20260101-ABCDEF1234', fecha: '2026-01-01T15:00:00.000Z', lineas: [{ id_producto: '7', cantidad: 2, precio_unitario: '3.50', subtotal: '7.00' }], total: '7.00', repetida: false };
const resumen = { id_venta: '5', numero_venta: 'VP-1', fecha: '2026-01-01T15:00:00.000Z', origen: 'presencial', estado: 'registrada', total: '7.00' };

describe('api-comun', () => {
  it('opera en céntimos enteros sin números flotantes', () => {
    expect(textoACentimos('0.10')).toBe(10n);
    expect(textoACentimos('12')).toBe(1200n);
    expect(textoACentimos('12.5')).toBe(1250n);
    expect(textoACentimos('1.234')).toBeNull();
    expect(textoACentimos('-1')).toBeNull();
    expect(centimosATexto(1005n)).toBe('10.05');
    expect(centimosATexto(7n)).toBe('0.07');
    expect(textoACentimos('0.10')! + textoACentimos('0.20')!).toBe(30n);
  });

  it('genera claves de idempotencia con el formato aceptado por el Backend', () => {
    const clave = generarClave();
    expect(clave).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(generarClave()).not.toBe(clave);
  });

  it('traduce códigos del Backend al español', () => {
    expect(mensajeApi(new ErrorAdminApi(409, 'fuera_de_horario'))).toBe('El negocio está fuera de horario.');
    expect(mensajeApi(new ErrorAdminApi(409, 'stock_insuficiente'))).toContain('existencias');
    expect(mensajeApi(new ErrorAdminApi(409, 'producto_no_disponible'))).toContain('no está disponible');
    expect(mensajeApi(new ErrorAdminApi(422, 'edad_no_verificada'))).toContain('mayoría de edad');
    expect(mensajeApi(new Error('red'))).toContain('No se pudo conectar');
  });
});

describe('AdminVentasService', () => {
  it('registra con cuerpo cerrado, Bearer, Idempotency-Key y valida el comprobante', async () => {
    const solicitar = vi.fn(async () => json(comprobante, 201));
    const servicio = new AdminVentasService(() => 'token-ficticio', solicitar as typeof fetch);
    const clave = 'clave-de-prueba-0001';
    const resultado = await servicio.registrar([{ id_producto: '7', cantidad: 2 }], clave);
    expect(resultado).toEqual(comprobante);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/ventas');
    expect(opciones.method).toBe('POST');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Idempotency-Key': clave, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    expect(JSON.parse(opciones.body as string)).toEqual({ lineas: [{ id_producto: '7', cantidad: 2 }], edad_verificada: true, metodo_pago: 'efectivo' });
    expect(url).not.toContain('token-ficticio');
  });

  it('rechaza líneas inválidas, duplicadas y claves mal formadas sin llamar a la red', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminVentasService(() => 't', solicitar as unknown as typeof fetch);
    for (const [lineas, clave] of [[[], undefined], [[{ id_producto: '7', cantidad: 0 }], undefined], [[{ id_producto: '7', cantidad: 1000 }], undefined], [[{ id_producto: '7', cantidad: 1 }, { id_producto: '7', cantidad: 2 }], undefined], [[{ id_producto: 'x', cantidad: 1 }], undefined], [[{ id_producto: '7', cantidad: 1 }], 'corta']] as const) {
      await expect(servicio.registrar(lineas, clave)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('acepta repetida:true y rechaza comprobantes incompletos', async () => {
    const repetida = new AdminVentasService(() => 't', vi.fn(async () => json({ ...comprobante, repetida: true })) as typeof fetch);
    expect((await repetida.registrar([{ id_producto: '7', cantidad: 2 }])).repetida).toBe(true);
    const incompleto = new AdminVentasService(() => 't', vi.fn(async () => json({ id_venta: '5' }, 201)) as typeof fetch);
    await expect(incompleto.registrar([{ id_producto: '7', cantidad: 2 }])).rejects.toEqual(new ErrorAdminApi(503, 'respuesta_invalida'));
  });

  it('conserva estado y código de los errores del Backend', async () => {
    for (const [estado, codigo] of [[401, 'sesion_no_valida'], [403, 'sin_permiso'], [409, 'stock_insuficiente'], [409, 'fuera_de_horario'], [422, 'edad_no_verificada'], [503, 'no_disponible']] as const) {
      const servicio = new AdminVentasService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      await expect(servicio.registrar([{ id_producto: '7', cantidad: 1 }])).rejects.toEqual(new ErrorAdminApi(estado, codigo));
    }
  });

  it('lista ventas del mes con filtros, total_mes y validación estricta', async () => {
    const solicitar = vi.fn(async () => json({ mes: '2026-01', datos: [resumen], paginacion: { pagina: 1, limite: 20, total: 1 }, total_mes: { registros: 1, total: '7.00' } }));
    const servicio = new AdminVentasService(() => 't', solicitar as typeof fetch);
    const pagina = await servicio.listar({ mes: '2026-01', origen: 'presencial', estado: 'registrada', pagina: 1, limite: 20 });
    expect(pagina.total_mes).toEqual({ registros: 1, total: '7.00' });
    expect(pagina.datos[0].numero_venta).toBe('VP-1');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/ventas?mes=2026-01&pagina=1&limite=20&origen=presencial&estado=registrada');
    expect(opciones.method).toBe('GET');
    await expect(servicio.listar({ mes: '2026-13', pagina: 1, limite: 20 })).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    const malo = new AdminVentasService(() => 't', vi.fn(async () => json({ mes: '2026-01', datos: [{ ...resumen, total: 7 }], paginacion: { pagina: 1, limite: 20, total: 1 }, total_mes: { registros: 1, total: '7.00' } })) as typeof fetch);
    await expect(malo.listar({ mes: '2026-01', pagina: 1, limite: 20 })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('el detalle conserva costo_unitario solo si el servidor lo entrega', async () => {
    const linea = { id_producto: '7', cantidad: 2, precio_unitario: '3.50', subtotal: '7.00', iva_monto: '0.91' };
    const venta = { ...resumen, lineas: [linea] };
    const sinCosto = await new AdminVentasService(() => 't', vi.fn(async () => json({ venta })) as typeof fetch).detalle('5');
    expect('costo_unitario' in sinCosto.lineas[0]).toBe(false);
    expect(sinCosto.lineas[0].iva_monto).toBe('0.91');
    const conCosto = await new AdminVentasService(() => 't', vi.fn(async () => json({ venta: { ...venta, lineas: [{ ...linea, costo_unitario: '2.00' }] } })) as typeof fetch).detalle('5');
    expect(conCosto.lineas[0].costo_unitario).toBe('2.00');
    await expect(new AdminVentasService(() => 't', vi.fn(async () => json({ error: 'no_encontrado' }, 404)) as typeof fetch).detalle('5')).rejects.toEqual(new ErrorAdminApi(404, 'no_encontrado'));
    await expect(new AdminVentasService(() => 't', vi.fn(async () => json({ venta: { ...venta, id_venta: '9' } })) as typeof fetch).detalle('5')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });
});
