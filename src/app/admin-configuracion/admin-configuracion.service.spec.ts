import { describe, expect, it, vi } from 'vitest';
import { AdminConfiguracionService, ErrorConfiguracionApi, mensajeConfiguracion } from './admin-configuracion.service';

const configuracion = {
  nombre_comercial: 'Negocio de prueba', direccion: 'Dirección ficticia', telefono: '0990000000',
  horarios: { zona: 'America/Guayaquil', dias: [{ dia: 0, abre: '14:00', cierra: '24:00' }, { dia: 1, abre: '14:00', cierra: '24:00' }] },
  modalidades: { retiro: true, domicilio: false }, metodos_pago: { efectivo: true, banca_movil: false },
  stock_minimo_default: 3, datos_bancarios: '[redactado]', actualizada_en: '2026-12-23T12:00:00.000Z',
};
const json = (datos: object, estado = 200) => new Response(JSON.stringify(datos), { status: estado });

describe('AdminConfiguracionService', () => {
  it('consulta configuración administrativa con Bearer solo en cabecera, sin caché y sin incluir datos bancarios reales', async () => {
    const solicitar = vi.fn(async () => json({ ...configuracion, datos_bancarios_json: 'valor-no-autorizado' }));
    const servicio = new AdminConfiguracionService(() => 'token-ficticio', solicitar as typeof fetch);
    const resultado = await servicio.consultar();
    expect(resultado.horarios.dias[0]).toEqual({ dia: 0, abre: '14:00', cierra: '24:00' });
    expect(resultado.datos_bancarios).toBe('[redactado]');
    expect(JSON.stringify(resultado)).not.toContain('valor-no-autorizado');
    const [url, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/configuracion');
    expect(opciones.method).toBe('GET');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-ficticio', 'Cache-Control': 'no-store' });
    expect(opciones.cache).toBe('no-store');
    expect(opciones.body).toBeUndefined();
    expect(url).not.toContain('token-ficticio');
  });

  it('envía solo campos modificados en PATCH y acepta cambio:false del servidor', async () => {
    const solicitar = vi.fn(async () => json({ cambio: false, configuracion }));
    const servicio = new AdminConfiguracionService(() => 'ficticio', solicitar as typeof fetch);
    expect(await servicio.guardar({ telefono: null })).toMatchObject({ cambio: false, configuracion: { datos_bancarios: '[redactado]' } });
    const [, opciones] = solicitar.mock.calls[0] as unknown as [string, RequestInit];
    expect(opciones.method).toBe('PATCH');
    expect(opciones.headers).toMatchObject({ 'Content-Type': 'application/json', Authorization: 'Bearer ficticio' });
    expect(JSON.parse(opciones.body as string)).toEqual({ telefono: null });
    await expect(servicio.guardar({})).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    await expect(servicio.guardar({ metodos_pago: { efectivo: true, banca_movil: true } })).rejects.toMatchObject({ codigo: 'entrada_invalida' });
    expect(solicitar).toHaveBeenCalledTimes(1);
  });

  it('rechaza respuesta bancaria sin redactar y éxito incompleto, y conserva códigos de error del Backend', async () => {
    const filtracion = new AdminConfiguracionService(() => 'ficticio', vi.fn(async () => json({ ...configuracion, datos_bancarios: { cuenta: 'dato-ficticio' } })) as typeof fetch);
    await expect(filtracion.consultar()).rejects.toEqual(new ErrorConfiguracionApi(503, 'respuesta_invalida'));
    const malformado = new AdminConfiguracionService(() => 'ficticio', vi.fn(async () => json({ cambio: true, configuracion: { nombre_comercial: 'Prueba' } })) as typeof fetch);
    await expect(malformado.guardar({ nombre_comercial: 'Prueba' })).rejects.toMatchObject({ codigo: 'respuesta_invalida' });
    for (const [estado, codigo, texto] of [[401, 'sesion_no_valida', 'sesión'], [403, 'sin_permiso', 'permiso'], [404, 'no_encontrado', 'aún no fue cargada'], [409, 'metodo_pago_no_habilitado', 'banca móvil'], [503, 'no_disponible', 'Consulte la configuración']] as const) {
      const servicio = new AdminConfiguracionService(() => 'ficticio', vi.fn(async () => json({ error: codigo }, estado)) as typeof fetch);
      await expect(servicio.guardar({ direccion: null })).rejects.toEqual(new ErrorConfiguracionApi(estado, codigo));
      expect(mensajeConfiguracion(new ErrorConfiguracionApi(estado, codigo))).toContain(texto);
    }
  });
});
