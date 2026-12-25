import { describe, expect, it, vi } from 'vitest';
import { AdminAsistentesConsumoService, ErrorConsumoApi, estadoDeConsumo, mensajeConsumo, microATexto, porcentajeUsado, restanteMicro, textoAMicro } from './admin-asistentes-consumo.service';

const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });
const consumo = {
  mes: '2026-12',
  consumido_usd: '1.250000',
  reservado_usd: '0.500000',
  limite_alerta_usd: '4.00',
  limite_bloqueo_usd: '5.00',
  estado: 'normal',
  consultas_por_asistente: [{ asistente: 'aac-001', consultas: 3 }, { asistente: 'aac-002', consultas: 0 }, { asistente: 'aac-003', consultas: 7 }],
};

describe('AdminAsistentesConsumoService', () => {
  it('consulta con Bearer en cabecera, sin parámetros y sin token en la URL', async () => {
    const solicitar = vi.fn(async () => json(consumo));
    const servicio = new AdminAsistentesConsumoService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.consultar();
    expect(resultado).toEqual(consumo);
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/asistentes/consumo');
    expect(opciones).toMatchObject({ method: 'GET', cache: 'no-store', headers: { Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' } });
    expect(opciones.body).toBeUndefined();
  });

  it('rechaza respuestas que no cumplen el contrato', async () => {
    for (const malo of [{ ...consumo, estado: 'otro' }, { ...consumo, mes: '2026-13' }, { ...consumo, consumido_usd: 1.25 }, { ...consumo, reservado_usd: '1,50' }, { ...consumo, consultas_por_asistente: [{ asistente: 'aac-001', consultas: -1 }] }, { ...consumo, consultas_por_asistente: 'x' }]) {
      const servicio = new AdminAsistentesConsumoService(() => 't', vi.fn(async () => json(malo)) as typeof fetch);
      await expect(servicio.consultar()).rejects.toMatchObject({ estado: 503, codigo: 'respuesta_invalida' });
    }
  });

  it('propaga 400, 401, 403 y 503 con mensajes en español', async () => {
    for (const [estado, codigo, texto] of [[400, 'entrada_invalida', 'rechazó la consulta'], [401, 'sesion_no_valida', 'sesión terminó'], [403, 'sin_permiso', 'No tiene permiso'], [503, 'no_disponible', 'no disponible']] as const) {
      const servicio = new AdminAsistentesConsumoService(() => 't', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      const error = await servicio.consultar().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ErrorConsumoApi);
      expect(error).toMatchObject({ estado, codigo });
      expect(mensajeConsumo(error)).toContain(texto);
    }
    expect(mensajeConsumo(new TypeError('red'))).toContain('No se pudo conectar');
  });

  it('un cuerpo no JSON en error se trata como no disponible', async () => {
    const servicio = new AdminAsistentesConsumoService(() => 't', vi.fn(async () => new Response('x', { status: 503 })) as typeof fetch);
    await expect(servicio.consultar()).rejects.toMatchObject({ estado: 503, codigo: 'no_disponible' });
  });

  it('calcula en micro-dólares con bigint sin errores de flotantes', () => {
    expect(textoAMicro('0.100000') + textoAMicro('0.200000')).toBe(300000n);
    expect(microATexto(textoAMicro('4.999999'))).toBe('4.999999');
    expect(microATexto(restanteMicro(textoAMicro('1.250000'), textoAMicro('0.500000')))).toBe('3.250000');
    expect(microATexto(restanteMicro(textoAMicro('5.000000'), textoAMicro('0.000001')))).toBe('0.000000');
    expect(porcentajeUsado(textoAMicro('2.500000'), 0n)).toBe(50);
    expect(porcentajeUsado(textoAMicro('9.000000'), 0n)).toBe(100);
    expect(porcentajeUsado(0n, 0n)).toBe(0);
    expect(estadoDeConsumo(textoAMicro('3.999999'), 0n)).toBe('normal');
    expect(estadoDeConsumo(textoAMicro('3.000000'), textoAMicro('1.000000'))).toBe('alerta');
    expect(estadoDeConsumo(textoAMicro('4.000000'), textoAMicro('1.000000'))).toBe('bloqueado');
    expect(() => textoAMicro('abc')).toThrow();
  });
});
