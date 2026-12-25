import { describe, expect, it, vi } from 'vitest';
import { AdminClientesService, ErrorClientesApi, mensajeVerificacionEdad } from './admin-clientes.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });

describe('AdminClientesService.verificarEdad', () => {
  it('envía POST sin cuerpo a la ruta de cuentas con Bearer solo en cabecera y devuelve el resultado', async () => {
    const solicitar = vi.fn(async () => json({ verificada: true, nueva: true }));
    const servicio = new AdminClientesService(() => 'token-ficticio', solicitar as typeof fetch);
    expect(await servicio.verificarEdad('7')).toEqual({ verificada: true, nueva: true });
    const [ruta, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/admin/cuentas/7/verificacion-edad');
    expect(ruta).not.toContain('token-ficticio');
    expect(opciones.method).toBe('POST');
    expect(opciones.body).toBeUndefined();
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' });
    expect(opciones.headers).not.toHaveProperty('Content-Type');
    expect(opciones.cache).toBe('no-store');
  });

  it('acepta nueva:false (verificación ya registrada)', async () => {
    const servicio = new AdminClientesService(() => 't', vi.fn(async () => json({ verificada: true, nueva: false })) as typeof fetch);
    expect(await servicio.verificarEdad('7')).toEqual({ verificada: true, nueva: false });
  });

  it('no envía datos del documento ni de la persona', async () => {
    const solicitar = vi.fn(async () => json({ verificada: true, nueva: true }));
    await new AdminClientesService(() => 't', solicitar as typeof fetch).verificarEdad('7');
    const [, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.stringify(opciones)).not.toMatch(/documento|nacimiento|cedula|imagen/i);
  });

  it('rechaza identificadores inválidos sin llamar a la red', async () => {
    const solicitar = vi.fn();
    const servicio = new AdminClientesService(() => 't', solicitar as unknown as typeof fetch);
    for (const id of ['', 'x', '0', '1; DROP', '../7']) {
      await expect(servicio.verificarEdad(id)).rejects.toEqual(new ErrorClientesApi(400, 'entrada_invalida'));
    }
    expect(solicitar).not.toHaveBeenCalled();
  });

  it('rechaza respuestas que no confirman la verificación', async () => {
    for (const mala of [{}, { verificada: false, nueva: true }, { verificada: true }, { verificada: true, nueva: 'si' }, { verificada: 'true', nueva: true }]) {
      const servicio = new AdminClientesService(() => 't', vi.fn(async () => json(mala)) as typeof fetch);
      await expect(servicio.verificarEdad('7')).rejects.toEqual(new ErrorClientesApi(503, 'respuesta_invalida'));
    }
  });

  it.each([
    [400, 'entrada_invalida', 'no es válido'],
    [401, 'sesion_no_valida', 'sesión'],
    [403, 'sin_permiso', 'edad.verificar'],
    [404, 'cuenta_no_encontrada', 'no es una cuenta de cliente'],
    [409, 'cuenta_no_activa', 'cuenta activa'],
    [409, 'edad_no_permitida', 'mayor de 18'],
    [503, 'no_disponible', 'No se confirma ninguna verificación'],
  ] as const)('conserva %s %s y lo traduce al español', async (estado, codigo, texto) => {
    const servicio = new AdminClientesService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
    const error = await servicio.verificarEdad('7').catch((e: unknown) => e);
    expect(error).toEqual(new ErrorClientesApi(estado, codigo));
    expect(mensajeVerificacionEdad(error)).toContain(texto);
    expect(mensajeVerificacionEdad(error)).not.toBe('');
  });

  it('un fallo de red y un código desconocido dan mensajes seguros sin afirmar la verificación', () => {
    expect(mensajeVerificacionEdad(new Error('red'))).toContain('No se confirma ninguna verificación');
    expect(mensajeVerificacionEdad(new ErrorClientesApi(500, 'otro'))).toContain('No se pudo registrar la verificación');
  });
});
