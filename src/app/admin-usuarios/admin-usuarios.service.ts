export type RolCuenta = 'Administrador' | 'Usuario';
export type EstadoCuenta = 'activo' | 'inactivo' | 'bloqueado';

export interface Cuenta {
  id_usuario: string;
  rol: RolCuenta;
  estado: EstadoCuenta;
  nombre_completo?: string;
  correo?: string;
  telefono?: string | null;
  fecha_nacimiento?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PaginaCuentas { cuentas: Cuenta[]; pagina: number; limite: number; total: number }
export interface PermisoRol { codigo: string; descripcion: string; asignado: boolean }
export interface ResultadoCambio { id_usuario: string; cambio: boolean }
export interface CodigoEmitido { codigo: string; vigencia_segundos: number; vigente_hasta: string }

export class ErrorUsuariosApi extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

const MENSAJES: Record<string, string> = {
  sesion_no_valida: 'La sesión terminó. Inicie sesión nuevamente.',
  sin_permiso: 'No tiene permiso para esta operación. Si buscó por nombre o correo, quite la búsqueda.',
  operacion_sobre_si_mismo: 'No puede realizar esta operación sobre su propia cuenta.',
  reautenticacion_invalida: 'La contraseña actual no es válida o es obligatoria para esta operación.',
  no_encontrado: 'La cuenta, el rol o el permiso ya no está disponible.',
  cuenta_no_encontrada: 'La cuenta no está disponible para esta verificación.',
  entrada_invalida: 'Revise los datos introducidos.',
  ultimo_administrador: 'Debe permanecer al menos un Administrador activo.',
  permiso_protegido: 'Este permiso no puede retirarse.',
  permiso_reservado: 'Este permiso está reservado y no puede retirarse.',
  operacion_cerrada: 'El alta de permisos no está habilitada.',
  rol_no_configurable: 'Este rol no puede configurarse.',
  transicion_no_permitida: 'El estado actual no permite esta operación.',
  correo_duplicado: 'No se pudo crear la cuenta: el correo ya está registrado.',
  cuenta_no_apta: 'La cuenta no está activa o no admite restablecimiento.',
  edad_no_permitida: 'La cuenta no cumple la edad mínima requerida.',
  cuenta_no_activa: 'La cuenta debe estar activa.',
  demasiadas_solicitudes: 'Demasiadas solicitudes. Espere antes de intentar nuevamente.',
  demasiados_intentos: 'Demasiados intentos. Espere antes de intentar nuevamente.',
  no_disponible: 'El servicio no está disponible. Consulte el estado antes de repetir la operación.',
  respuesta_invalida: 'No se pudo verificar la respuesta del servicio. Consulte el estado antes de repetir la operación.',
};

export function mensajeUsuarios(error: unknown): string {
  return error instanceof ErrorUsuariosApi ? MENSAJES[error.codigo] ?? 'No se pudo completar la operación.' : 'No se pudo conectar con el servicio.';
}

export class AdminUsuariosService {
  constructor(private readonly token: () => string, private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  private async api<T>(ruta: string, metodo: 'GET' | 'POST' | 'PATCH' | 'PUT' = 'GET', cuerpo?: object): Promise<T> {
    const respuesta = await this.solicitar(`/api/admin/${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.token()}`, 'Cache-Control': 'no-store', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
      cache: 'no-store',
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = contenido && typeof contenido === 'object' && 'error' in contenido && typeof contenido.error === 'string' ? contenido.error : 'no_disponible';
      throw new ErrorUsuariosApi(respuesta.status, codigo);
    }
    return contenido as T;
  }

  async listar(filtros: { pagina: number; limite: number; rol?: RolCuenta; estado?: EstadoCuenta; q?: string }): Promise<PaginaCuentas> {
    const params = new URLSearchParams({ pagina: String(filtros.pagina), limite: String(filtros.limite) });
    if (filtros.rol) params.set('rol', filtros.rol);
    if (filtros.estado) params.set('estado', filtros.estado);
    if (filtros.q) params.set('q', filtros.q);
    const resultado = await this.api<PaginaCuentas>(`cuentas?${params}`);
    if (!Array.isArray(resultado?.cuentas) || !Number.isSafeInteger(resultado.pagina) || !Number.isSafeInteger(resultado.limite) || !Number.isSafeInteger(resultado.total) || resultado.total < 0 ||
      !resultado.cuentas.every(c => typeof c?.id_usuario === 'string' && ['Administrador', 'Usuario'].includes(c.rol) && ['activo', 'inactivo', 'bloqueado'].includes(c.estado))) throw new ErrorUsuariosApi(503, 'respuesta_invalida');
    return resultado;
  }

  async detalle(id: string): Promise<Cuenta> {
    const cuenta = await this.api<Cuenta>(`cuentas/${encodeURIComponent(id)}`);
    if (cuenta?.id_usuario !== id || !['Administrador', 'Usuario'].includes(cuenta.rol) || !['activo', 'inactivo', 'bloqueado'].includes(cuenta.estado)) throw new ErrorUsuariosApi(503, 'respuesta_invalida');
    return cuenta;
  }

  crear(entrada: { nombre_completo: string; correo: string; telefono?: string; contrasena_actual: string }): Promise<{ id_usuario: string; rol: RolCuenta; estado: EstadoCuenta }> {
    return this.api('cuentas', 'POST', entrada);
  }

  cambiarRol(id: string, rol: RolCuenta, contrasena_actual: string): Promise<ResultadoCambio & { rol: RolCuenta }> {
    return this.api(`cuentas/${encodeURIComponent(id)}/rol`, 'PATCH', { rol, contrasena_actual });
  }

  cambiarEstado(id: string, estado: 'activo' | 'inactivo', contrasena_actual?: string): Promise<ResultadoCambio & { estado: EstadoCuenta }> {
    return this.api(`cuentas/${encodeURIComponent(id)}/estado`, 'PATCH', { estado, ...(contrasena_actual ? { contrasena_actual } : {}) });
  }

  async permisos(): Promise<PermisoRol[]> {
    const resultado = await this.api<{ rol: RolCuenta; permisos: PermisoRol[] }>('roles/Administrador/permisos');
    if (resultado?.rol !== 'Administrador' || !Array.isArray(resultado.permisos) || !resultado.permisos.every(p => typeof p?.codigo === 'string' && typeof p.descripcion === 'string' && typeof p.asignado === 'boolean')) throw new ErrorUsuariosApi(503, 'respuesta_invalida');
    return resultado.permisos;
  }

  retirarPermiso(codigo: string, contrasena_actual: string): Promise<{ rol: RolCuenta; codigo: string; asignado: false; cambio: boolean }> {
    return this.api(`roles/Administrador/permisos/${encodeURIComponent(codigo)}`, 'PUT', { asignado: false, contrasena_actual });
  }

  async emitirCodigo(id: string, contrasena_actual: string): Promise<CodigoEmitido> {
    const resultado = await this.api<CodigoEmitido>(`cuentas/${encodeURIComponent(id)}/codigo-restablecimiento`, 'POST', { identidad_verificada: true, contrasena_actual });
    if (typeof resultado?.codigo !== 'string' || !resultado.codigo || !Number.isSafeInteger(resultado.vigencia_segundos) || resultado.vigencia_segundos <= 0 || !Number.isFinite(Date.parse(resultado.vigente_hasta))) throw new ErrorUsuariosApi(503, 'respuesta_invalida');
    return resultado;
  }

  async verificarEdad(id: string): Promise<{ verificada: boolean; nueva: boolean }> {
    const resultado = await this.api<{ verificada: boolean; nueva: boolean }>(`cuentas/${encodeURIComponent(id)}/verificacion-edad`, 'POST');
    if (resultado?.verificada !== true || typeof resultado.nueva !== 'boolean') throw new ErrorUsuariosApi(503, 'respuesta_invalida');
    return resultado;
  }
}
