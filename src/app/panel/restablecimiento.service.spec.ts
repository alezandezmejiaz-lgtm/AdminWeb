import { describe, expect, it, vi } from 'vitest';
import { ErrorRestablecimiento, RestablecimientoService, mensajeRestablecimiento } from './restablecimiento.service';

const json = (datos: object, status = 200) => new Response(JSON.stringify(datos), { status });

describe('RestablecimientoService', () => {
  it('canjea sin sesión ni credencial y acepta solo confirmación explícita', async () => {
    const solicitar = vi.fn(async () => json({ restablecido: true }));
    const servicio = new RestablecimientoService(solicitar as typeof fetch);
    await servicio.canjear({ correo: 'ficticio@example.invalid', codigo: 'codigo-ficticio', contrasena_nueva: 'clave-ficticia' });
    const [ruta, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(ruta).toBe('/api/usuarios/restablecimiento');
    expect(opciones.method).toBe('POST');
    expect(opciones.cache).toBe('no-store');
    expect(opciones.headers).not.toHaveProperty('Authorization');
    expect(JSON.parse(opciones.body as string)).toEqual({ correo: 'ficticio@example.invalid', codigo: 'codigo-ficticio', contrasena_nueva: 'clave-ficticia' });
    expect(ruta).not.toContain('codigo-ficticio');
  });

  it('no considera éxito una respuesta malformada y presenta errores uniformes', async () => {
    const invalido = new RestablecimientoService(vi.fn(async () => json({})) as typeof fetch);
    await expect(invalido.canjear({ correo: 'a', codigo: 'b', contrasena_nueva: 'ficticia1' })).rejects.toMatchObject({ codigo: 'no_disponible' });
    for (const [codigo, status, texto] of [
      ['codigo_no_valido', 400, 'Código no válido o vencido'],
      ['contrasena_debil', 400, '8 y 128'],
      ['demasiados_intentos', 429, 'Demasiados intentos'],
      ['no_disponible', 503, 'no está disponible'],
    ] as const) {
      const servicio = new RestablecimientoService(vi.fn(async () => json({ error: codigo }, status)) as typeof fetch);
      await expect(servicio.canjear({ correo: 'a', codigo: 'b', contrasena_nueva: 'ficticia1' })).rejects.toEqual(new ErrorRestablecimiento(status, codigo));
      expect(mensajeRestablecimiento(new ErrorRestablecimiento(status, codigo))).toContain(texto);
    }
  });
});
