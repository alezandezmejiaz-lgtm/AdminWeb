import { describe, expect, it, vi } from 'vitest';
import { AdminSoporteService, ErrorSoporteApi, mensajeAsignacion } from './admin-soporte.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const fila = { id_solicitud: '4', asunto: 'Asunto de prueba', estado: 'pendiente', fecha: '2026-01-02T15:00:00.000Z', id_pedido: '12', asignado: { id_usuario: '3', nombre_completo: 'Persona de soporte' } };
const pagina = (datos: object[]) => ({ datos, paginacion: { pagina: 1, limite: 20, total: datos.length } });
const solicitud = (extra: object = {}) => ({ solicitud: { id_solicitud: '4', asunto: 'Asunto de prueba', descripcion: 'Descripción', estado: 'en_atencion', id_pedido: null, fecha: '2026-01-02T15:00:00.000Z', actualizada_en: '2026-01-02T16:00:00.000Z', asignada_a_mi: false, asignado: { id_usuario: '3', nombre_completo: 'Persona de soporte' }, respuestas: [], ...extra } });

describe('AdminSoporteService: asignado y asignación', () => {
  it('el listado conserva el asignado {id_usuario, nombre_completo} o null, y trata la ausencia como sin asignar', async () => {
    const servicio = new AdminSoporteService(() => 't', vi.fn(async () => json(pagina([fila, { ...fila, id_solicitud: '5', asignado: null }, { ...fila, id_solicitud: '6', asignado: undefined }, { ...fila, id_solicitud: '7', asignado: { id_usuario: '9', nombre_completo: null } }]))) as typeof fetch);
    const r = await servicio.listar({ pagina: 1, limite: 20 });
    expect(r.datos.map(f => f.asignado)).toEqual([{ id_usuario: '3', nombre_completo: 'Persona de soporte' }, null, null, { id_usuario: '9', nombre_completo: null }]);
  });

  it('el detalle conserva el asignado y rechaza uno malformado', async () => {
    const d = await new AdminSoporteService(() => 't', vi.fn(async () => json(solicitud())) as typeof fetch).detalle('4');
    expect(d.asignado).toEqual({ id_usuario: '3', nombre_completo: 'Persona de soporte' });
    const sin = await new AdminSoporteService(() => 't', vi.fn(async () => json(solicitud({ asignado: null }))) as typeof fetch).detalle('4');
    expect(sin.asignado).toBeNull();
    for (const malo of [{ asignado: { id_usuario: 'x', nombre_completo: 'A' } }, { asignado: 'Persona' }, { asignado: { id_usuario: '3', nombre_completo: 5 } }]) {
      await expect(new AdminSoporteService(() => 't', vi.fn(async () => json(solicitud(malo))) as typeof fetch).detalle('4')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
    await expect(new AdminSoporteService(() => 't', vi.fn(async () => json(pagina([{ ...fila, asignado: { id_usuario: 'x' } }]))) as typeof fetch).listar({ pagina: 1, limite: 20 })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
  });

  it('listarAsignables consulta con Bearer en cabecera y devuelve solo id y nombre', async () => {
    const solicitar = vi.fn(async () => json({ datos: [{ id_usuario: '3', nombre_completo: 'Persona de soporte', correo: 'no-exponer' }, { id_usuario: '8', nombre_completo: null }] }));
    const servicio = new AdminSoporteService(() => 'token-ficticio', solicitar as typeof fetch);
    const r = await servicio.listarAsignables();
    expect(r).toEqual([{ id_usuario: '3', nombre_completo: 'Persona de soporte' }, { id_usuario: '8', nombre_completo: null }]);
    expect(JSON.stringify(r)).not.toContain('no-exponer');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/soporte/asignables');
    expect(url).not.toContain('token-ficticio');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio' } });
  });

  it('listarAsignables rechaza una respuesta malformada', async () => {
    for (const mala of [{}, { datos: 'no' }, { datos: [{ id_usuario: 'x', nombre_completo: 'A' }] }, { datos: [null] }]) {
      await expect(new AdminSoporteService(() => 't', vi.fn(async () => json(mala)) as typeof fetch).listarAsignables()).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
  });

  it('asignar envía POST con cuerpo cerrado {id_asignado} y valida que el servidor confirme a esa persona', async () => {
    const solicitar = vi.fn(async () => json({ solicitud: { id_solicitud: '4', id_asignado: '3' }, idempotente: false }));
    const servicio = new AdminSoporteService(() => 'token-ficticio', solicitar as typeof fetch);
    expect(await servicio.asignar('4', '3')).toEqual({ id_solicitud: '4', id_asignado: '3', idempotente: false });
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/soporte/solicitudes/4/asignacion');
    expect(opciones).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer token-ficticio', 'Content-Type': 'application/json' } });
    expect(JSON.parse(opciones.body as string)).toEqual({ id_asignado: '3' });
  });

  it('asignar acepta idempotente:true y rechaza respuestas de otra solicitud o de otra persona', async () => {
    const idem = new AdminSoporteService(() => 't', vi.fn(async () => json({ solicitud: { id_solicitud: '4', id_asignado: '3' }, idempotente: true })) as typeof fetch);
    expect((await idem.asignar('4', '3')).idempotente).toBe(true);
    for (const mala of [{ solicitud: { id_solicitud: '9', id_asignado: '3' }, idempotente: false }, { solicitud: { id_solicitud: '4', id_asignado: '8' }, idempotente: false }, { solicitud: { id_solicitud: '4', id_asignado: '3' } }, {}]) {
      await expect(new AdminSoporteService(() => 't', vi.fn(async () => json(mala)) as typeof fetch).asignar('4', '3')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    }
  });

  it('asignar rechaza identificadores inválidos sin llamar a la red', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminSoporteService(() => 't', solicitar as unknown as typeof fetch);
    for (const [id, persona] of [['x', '3'], ['4', ''], ['4', 'x'], ['0', '3'], ['4', '3; DROP']] as const) {
      await expect(servicio.asignar(id, persona)).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    }
    expect(solicitar).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'sesion_no_valida', 'sesión'],
    [403, 'sin_permiso', 'No tiene permiso para asignar'],
    [404, 'no_encontrado', 'no existe'],
    [409, 'solicitud_resuelta', 'ya está resuelta'],
    [409, 'estado_cambiado', 'cambió'],
    [422, 'asignado_no_autorizado', 'La persona elegida no puede atender solicitudes'],
    [503, 'no_disponible', 'no disponible'],
  ] as const)('asignar conserva %s %s y lo traduce al español', async (estado, codigo, texto) => {
    const servicio = new AdminSoporteService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    const error = await servicio.asignar('4', '3').catch((e: unknown) => e);
    expect(error).toEqual(new ErrorSoporteApi(estado, codigo));
    expect(mensajeAsignacion(error)).toContain(texto);
  });

  it('un fallo de red da un mensaje seguro', () => {
    expect(mensajeAsignacion(new Error('red'))).toContain('No se pudo conectar');
  });
});
