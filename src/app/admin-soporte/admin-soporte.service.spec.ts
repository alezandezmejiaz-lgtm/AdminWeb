import { describe, expect, it, vi } from 'vitest';
import { AdminSoporteService, ErrorSoporteApi, esMensajeValido, mensajeSoporte } from './admin-soporte.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const fila = { id_solicitud: '4', asunto: 'Asunto de prueba', estado: 'pendiente', fecha: '2026-01-02T15:00:00.000Z', id_pedido: '12' };
const pagina = { datos: [fila], paginacion: { pagina: 1, limite: 20, total: 1 } };
const detalle = { solicitud: { id_solicitud: '4', asunto: 'Asunto de prueba', descripcion: 'Descripción de prueba', estado: 'en_atencion', id_pedido: null, fecha: '2026-01-02T15:00:00.000Z', actualizada_en: '2026-01-02T16:00:00.000Z', asignada_a_mi: true, respuestas: [{ autor: 'Cliente', mensaje: 'Hola', fecha: '2026-01-02T15:30:00.000Z' }, { autor: 'Atención', mensaje: 'Respuesta', fecha: '2026-01-02T16:00:00.000Z' }] } };

describe('AdminSoporteService', () => {
  it('lista con Bearer en cabecera, filtros y sin token en la URL', async () => {
    const solicitar = vi.fn(async () => json(pagina));
    const servicio = new AdminSoporteService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.listar({ estado: 'pendiente', asignadaAMi: true, mes: '2026-01', pagina: 2, limite: 20 });
    expect(resultado.datos[0]).toEqual({ ...fila, id_pedido: '12', asignado: null });
    expect('cliente' in resultado.datos[0]).toBe(false);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/soporte/solicitudes?pagina=2&limite=20&estado=pendiente&asignada=mi&mes=2026-01');
    expect(url).not.toContain('token-ficticio');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' } });
    expect(opciones.body).toBeUndefined();
  });

  it('conserva cliente solo si el servidor lo entrega y rechaza filtros o respuestas inválidas', async () => {
    const conCliente = new AdminSoporteService(() => 't', vi.fn(async () => json({ ...pagina, datos: [{ ...fila, cliente: 'Cliente ficticio' }] })) as typeof fetch);
    expect((await conCliente.listar({ pagina: 1, limite: 20 })).datos[0].cliente).toBe('Cliente ficticio');
    const solicitar = vi.fn();
    const servicio = new AdminSoporteService(() => 't', solicitar as unknown as typeof fetch);
    for (const filtros of [{ estado: 'otro', pagina: 1, limite: 20 }, { mes: '2026-13', pagina: 1, limite: 20 }, { pagina: 0, limite: 20 }, { pagina: 1, limite: 51 }] as never[]) {
      await expect(servicio.listar(filtros)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
    const malo = new AdminSoporteService(() => 't', vi.fn(async () => json({ ...pagina, datos: [{ ...fila, estado: 'cerrada' }] })) as typeof fetch);
    await expect(malo.listar({ pagina: 1, limite: 20 })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('el detalle valida respuestas cronológicas y no acepta otra solicitud', async () => {
    const servicio = new AdminSoporteService(() => 't', vi.fn(async () => json(detalle)) as typeof fetch);
    const d = await servicio.detalle('4');
    expect(d.respuestas.map(r => r.autor)).toEqual(['Cliente', 'Atención']);
    expect(d.asignada_a_mi).toBe(true);
    await expect(servicio.detalle('x')).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    const otra = new AdminSoporteService(() => 't', vi.fn(async () => json({ solicitud: { ...detalle.solicitud, id_solicitud: '9' } })) as typeof fetch);
    await expect(otra.detalle('4')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    const autorInventado = new AdminSoporteService(() => 't', vi.fn(async () => json({ solicitud: { ...detalle.solicitud, respuestas: [{ autor: 'Admin Pérez', mensaje: 'x', fecha: '2026-01-02T16:00:00.000Z' }] } })) as typeof fetch);
    await expect(autorInventado.detalle('4')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('responde con cuerpo cerrado {mensaje} recortado y valida el resultado', async () => {
    const solicitar = vi.fn(async () => json({ id_respuesta: '8', estado: 'en_atencion', fecha: '2026-01-02T16:00:00.000Z' }, 201));
    const servicio = new AdminSoporteService(() => 't', solicitar as typeof fetch);
    expect(await servicio.responder('4', '  Gracias por escribir.\nSaludos  ')).toMatchObject({ id_respuesta: '8', estado: 'en_atencion' });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/soporte/solicitudes/4/respuestas');
    expect(opciones).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' } });
    expect(JSON.parse(opciones.body as string)).toEqual({ mensaje: 'Gracias por escribir.\nSaludos' });
    for (const mensaje of ['', '   ', 'a'.repeat(2001), 'hola\u0007mundo']) {
      await expect(servicio.responder('4', mensaje)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).toHaveBeenCalledTimes(1);
    expect(esMensajeValido('a'.repeat(2000))).toBe(true);
  });

  it('cambia el estado solo a en_atencion o resuelta y acepta idempotente', async () => {
    const solicitar = vi.fn(async () => json({ solicitud: { id_solicitud: '4', estado: 'resuelta' }, idempotente: true }));
    const servicio = new AdminSoporteService(() => 't', solicitar as typeof fetch);
    expect(await servicio.cambiarEstado('4', 'resuelta')).toEqual({ id_solicitud: '4', estado: 'resuelta', idempotente: true });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/soporte/solicitudes/4/estado');
    expect(JSON.parse(opciones.body as string)).toEqual({ estado: 'resuelta' });
    await expect(servicio.cambiarEstado('4', 'pendiente' as never)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    const distinto = new AdminSoporteService(() => 't', vi.fn(async () => json({ solicitud: { id_solicitud: '4', estado: 'en_atencion' }, idempotente: false })) as typeof fetch);
    await expect(distinto.cambiarEstado('4', 'resuelta')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it.each([[401, 'sesion_no_valida', 'sesión'], [403, 'sin_permiso', 'permiso'], [404, 'no_encontrado', 'no existe'], [409, 'solicitud_resuelta', 'ya está resuelta'], [409, 'transicion_no_permitida', 'no está permitido'], [409, 'estado_cambiado', 'cambió'], [503, 'no_disponible', 'no disponible']] as const)('conserva %s %s y lo traduce al español', async (estado, codigo, texto) => {
    const servicio = new AdminSoporteService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    const error = await servicio.cambiarEstado('4', 'resuelta').catch((e: unknown) => e);
    expect(error).toEqual(new ErrorSoporteApi(estado, codigo));
    expect(mensajeSoporte(error)).toContain(texto);
    expect(mensajeSoporte(new Error('red'))).toContain('No se pudo conectar');
  });
});
