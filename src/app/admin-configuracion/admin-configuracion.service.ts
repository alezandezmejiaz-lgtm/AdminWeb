export interface DiaHorario { dia: number; abre: string; cierra: string }
export interface Horarios { zona: 'America/Guayaquil'; dias: DiaHorario[] }
export interface Modalidades { retiro: boolean; domicilio?: boolean }
export interface MetodosPago { efectivo: boolean; banca_movil: boolean }

export interface ConfiguracionNegocio {
  nombre_comercial: string;
  direccion: string | null;
  telefono: string | null;
  horarios: Horarios;
  modalidades: Modalidades;
  metodos_pago: MetodosPago;
  stock_minimo_default: number | null;
  datos_bancarios: '[redactado]' | null;
  actualizada_en: string;
}

export type CambioConfiguracion = Partial<Pick<ConfiguracionNegocio,
  'nombre_comercial' | 'direccion' | 'telefono' | 'horarios' | 'modalidades' | 'metodos_pago' | 'stock_minimo_default'>>;
export interface ResultadoConfiguracion { cambio: boolean; configuracion: ConfiguracionNegocio }

export class ErrorConfiguracionApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para consultar o modificar la configuración. El Backend denegó el acceso.',
  no_encontrado: 'La configuración aún no fue cargada por el propietario. No puede crearla desde esta vista.',
  entrada_invalida: 'El servidor rechazó los datos. Revise los horarios y los campos e intente nuevamente.',
  metodo_pago_no_habilitado: 'La banca móvil aún no se puede habilitar. Revise la configuración antes de volver a intentar.',
  conflicto_concurrencia: 'El servidor no pudo completar el cambio por concurrencia. Vuelva a consultar la configuración antes de repetirlo.',
  no_disponible: 'Servicio no disponible. Consulte la configuración antes de repetir la operación: no se confirma ningún cambio.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servidor. Consulte la configuración antes de repetir la operación.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere y consulte la configuración antes de volver a intentar.',
};

export function mensajeConfiguracion(error: unknown): string {
  return error instanceof ErrorConfiguracionApi
    ? MENSAJES[error.codigo] ?? 'No se pudo completar la operación. Consulte la configuración antes de repetirla.'
    : 'No se pudo conectar con el servicio. Consulte la configuración antes de repetir la operación.';
}

const esObjeto = (valor: unknown): valor is Record<string, unknown> => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esHora = (valor: unknown, cierre = false): valor is string => typeof valor === 'string' && (/^([01]\d|2[0-3]):[0-5]\d$/.test(valor) || (cierre && valor === '24:00'));

const esDiaLaborable = (dia: unknown): dia is number => Number.isInteger(dia) && (dia as number) >= 1 && (dia as number) <= 6;

export function esHorarioEnviable(horarios: Horarios | undefined): boolean {
  if (!horarios || horarios.zona !== 'America/Guayaquil' || !Array.isArray(horarios.dias) || horarios.dias.length < 1 || horarios.dias.length > 6) return false;
  const vistos = new Set<number>();
  return horarios.dias.every(d => {
    if (!esObjeto(d) || Object.keys(d).length !== 3 || !esDiaLaborable(d.dia) || vistos.has(d.dia) || !esHora(d.abre) || !esHora(d.cierra, true) || d.abre >= d.cierra) return false;
    vistos.add(d.dia);
    return true;
  });
}

function esConfiguracion(valor: unknown): valor is ConfiguracionNegocio {
  if (!esObjeto(valor) || !esObjeto(valor['horarios']) || !esObjeto(valor['modalidades']) || !esObjeto(valor['metodos_pago'])) return false;
  const horario = valor['horarios'];
  const modalidades = valor['modalidades'];
  const metodos = valor['metodos_pago'];
  const dias = horario['dias'];
  const vistos = new Set<number>();
  return typeof valor['nombre_comercial'] === 'string' && valor['nombre_comercial'].length > 0 &&
    (valor['direccion'] === null || typeof valor['direccion'] === 'string') &&
    (valor['telefono'] === null || typeof valor['telefono'] === 'string') &&
    (valor['stock_minimo_default'] === null || (Number.isSafeInteger(valor['stock_minimo_default']) && (valor['stock_minimo_default'] as number) >= 0 && (valor['stock_minimo_default'] as number) <= 2147483647)) &&
    (valor['datos_bancarios'] === null || valor['datos_bancarios'] === '[redactado]') &&
    typeof valor['actualizada_en'] === 'string' &&
    horario['zona'] === 'America/Guayaquil' && Array.isArray(dias) && dias.length >= 1 && dias.length <= 7 &&
    dias.every((dia: unknown) => {
      if (!esObjeto(dia) || Object.keys(dia).length !== 3 || !Number.isInteger(dia['dia']) || (dia['dia'] as number) < 0 || (dia['dia'] as number) > 6 || vistos.has(dia['dia'] as number) || !esHora(dia['abre']) || !esHora(dia['cierra'], true) || dia['abre'] >= dia['cierra']) return false;
      vistos.add(dia['dia'] as number);
      return true;
    }) && typeof modalidades['retiro'] === 'boolean' && (modalidades['domicilio'] === undefined || typeof modalidades['domicilio'] === 'boolean') &&
    typeof metodos['efectivo'] === 'boolean' && typeof metodos['banca_movil'] === 'boolean';
}

function proyeccion(valor: ConfiguracionNegocio): ConfiguracionNegocio {
  return {
    nombre_comercial: valor.nombre_comercial,
    direccion: valor.direccion,
    telefono: valor.telefono,
    horarios: { zona: 'America/Guayaquil', dias: valor.horarios.dias.filter(d => d.dia >= 1 && d.dia <= 6).map(d => ({ dia: d.dia, abre: d.abre, cierra: d.cierra })) },
    modalidades: { retiro: valor.modalidades.retiro, ...(valor.modalidades.domicilio !== undefined ? { domicilio: valor.modalidades.domicilio } : {}) },
    metodos_pago: { efectivo: valor.metodos_pago.efectivo, banca_movil: valor.metodos_pago.banca_movil },
    stock_minimo_default: valor.stock_minimo_default,
    datos_bancarios: valor.datos_bancarios,
    actualizada_en: valor.actualizada_en,
  };
}

export class AdminConfiguracionService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async api(metodo: 'GET' | 'PATCH', cuerpo?: CambioConfiguracion): Promise<unknown> {
    const respuesta = await this.solicitar('/api/admin/configuracion', {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      cache: 'no-store',
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = esObjeto(contenido) && typeof contenido['error'] === 'string' ? contenido['error'] : 'no_disponible';
      throw new ErrorConfiguracionApi(respuesta.status, codigo);
    }
    return contenido;
  }

  async consultar(): Promise<ConfiguracionNegocio> {
    const configuracion = await this.api('GET');
    if (!esConfiguracion(configuracion)) throw new ErrorConfiguracionApi(503, 'respuesta_invalida');
    return proyeccion(configuracion);
  }

  async guardar(cambios: CambioConfiguracion): Promise<ResultadoConfiguracion> {
    if (!Object.keys(cambios).length || Object.keys(cambios).some(c => !['nombre_comercial', 'direccion', 'telefono', 'horarios', 'modalidades', 'metodos_pago', 'stock_minimo_default'].includes(c)) || cambios.metodos_pago?.banca_movil === true || (cambios.horarios !== undefined && !esHorarioEnviable(cambios.horarios))) throw new ErrorConfiguracionApi(400, 'entrada_invalida');
    const resultado = await this.api('PATCH', cambios);
    if (!esObjeto(resultado) || typeof resultado['cambio'] !== 'boolean' || !esConfiguracion(resultado['configuracion'])) throw new ErrorConfiguracionApi(503, 'respuesta_invalida');
    return { cambio: resultado['cambio'], configuracion: proyeccion(resultado['configuracion']) } as ResultadoConfiguracion;
  }
}
