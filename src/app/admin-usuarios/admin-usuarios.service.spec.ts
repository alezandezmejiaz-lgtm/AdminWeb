import { describe, expect, it, vi } from 'vitest';
import { AdminUsuariosService, ErrorUsuariosApi, mensajeUsuarios } from './admin-usuarios.service';

const json = (datos: object, status = 200) => new Response(JSON.stringify(datos), { status });

describe('AdminUsuariosService', () => {
  it('envía filtros y token solo en cabecera; no expone datos personales faltantes', async () => {
    const solicitar = vi.fn(async () => json({ cuentas: [{ id_usuario: '1', rol: 'Usuario', estado: 'activo' }], pagina: 1, limite: 20, total: 1 }));
    const servicio = new AdminUsuariosService(() => 'token-ficticio', solicitar as typeof fetch);
    const pagina = await servicio.listar({ pagina: 1, limite: 20, q: 'Ana', rol: 'Usuario' });
    expect(pagina.cuentas[0].nombre_completo).toBeUndefined();
    const [ruta, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(ruta).toContain('q=Ana');
    expect(ruta).not.toContain('token-ficticio');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio' });
    expect(opciones.cache).toBe('no-store');
  });

  it('envía retirada sin alta, reautenticación y confirmación presencial con forma exacta', async () => {
    const solicitar = vi.fn(async (ruta: string) => json(ruta.includes('codigo-restablecimiento') ? { codigo: 'unico-ficticio', vigencia_segundos: 900, vigente_hasta: '2026-12-22T15:15:00.000Z' } : { cambio: true }));
    const servicio = new AdminUsuariosService(() => 'ficticio', solicitar as typeof fetch);
    await servicio.retirarPermiso('pedidos.consultar', 'clave-ficticia');
    await servicio.cambiarEstado('3', 'activo');
    await servicio.emitirCodigo('3', 'clave-ficticia');
    expect(JSON.parse((solicitar.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ asignado: false, contrasena_actual: 'clave-ficticia' });
    expect(JSON.parse((solicitar.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({ estado: 'activo' });
    expect(JSON.parse((solicitar.mock.calls[2] as unknown as [string, RequestInit])[1].body as string)).toEqual({ identidad_verificada: true, contrasena_actual: 'clave-ficticia' });
  });

  it('rechaza respuestas inválidas y traduce códigos sin registrar secretos', async () => {
    const mal = new AdminUsuariosService(() => 'ficticio', vi.fn(async () => json({ codigo: 'x' })) as typeof fetch);
    await expect(mal.emitirCodigo('1', 'ficticia')).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    const denegado = new AdminUsuariosService(() => 'ficticio', vi.fn(async () => json({ error: 'sin_permiso' }, 403)) as typeof fetch);
    await expect(denegado.detalle('1')).rejects.toEqual(new ErrorUsuariosApi(403, 'sin_permiso'));
    expect(mensajeUsuarios(new ErrorUsuariosApi(403, 'reautenticacion_invalida'))).toContain('contraseña');
  });
});
