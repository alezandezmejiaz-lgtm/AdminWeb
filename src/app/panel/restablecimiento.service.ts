export class ErrorRestablecimiento extends Error {
  constructor(readonly estado: number, readonly codigo: string) { super(codigo); }
}

export function mensajeRestablecimiento(error: unknown): string {
  if (!(error instanceof ErrorRestablecimiento)) return 'No se pudo conectar con el servicio. Intente más tarde.';
  switch (error.codigo) {
    case 'entrada_invalida': return 'Revise los datos introducidos.';
    case 'contrasena_debil': return 'La nueva contraseña debe contener entre 8 y 128 caracteres.';
    case 'codigo_no_valido': return 'Código no válido o vencido. Solicite un código nuevo.';
    case 'demasiados_intentos': return 'Demasiados intentos. Espere antes de volver a intentar.';
    case 'no_disponible': return 'El servicio no está disponible. Intente más tarde.';
    default: return 'No se pudo restablecer el acceso. Intente más tarde.';
  }
}

export class RestablecimientoService {
  constructor(private readonly solicitar: typeof fetch = fetch.bind(globalThis)) {}

  async canjear(entrada: { correo: string; codigo: string; contrasena_nueva: string }): Promise<void> {
    const respuesta = await this.solicitar('/api/usuarios/restablecimiento', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      cache: 'no-store',
      body: JSON.stringify(entrada),
      signal: AbortSignal.timeout(15000),
    });
    const contenido: unknown = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      const codigo = contenido && typeof contenido === 'object' && 'error' in contenido && typeof contenido.error === 'string' ? contenido.error : 'no_disponible';
      throw new ErrorRestablecimiento(respuesta.status, codigo);
    }
    if (!contenido || typeof contenido !== 'object' || !('restablecido' in contenido) || contenido.restablecido !== true) throw new ErrorRestablecimiento(503, 'no_disponible');
  }
}
