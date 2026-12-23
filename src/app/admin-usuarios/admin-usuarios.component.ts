import { Component, ElementRef, Injector, OnInit, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminUsuariosService, Cuenta, EstadoCuenta, ErrorUsuariosApi, PaginaCuentas, PermisoRol, RolCuenta, mensajeUsuarios } from './admin-usuarios.service';

type Operacion = { tipo: 'rol'; rol: RolCuenta } | { tipo: 'estado'; estado: 'activo' | 'inactivo' } | { tipo: 'permiso'; codigo: string } | { tipo: 'codigo' } | { tipo: 'edad' };

@Component({
  selector: 'app-admin-usuarios',
  imports: [],
  templateUrl: './admin-usuarios.component.html',
  styleUrl: './admin-usuarios.component.scss',
})
export class AdminUsuariosComponent implements OnInit {
  readonly token = input.required<string>();
  readonly idPropio = computed<string | null>(() => {
    try {
      const segmentos = this.token().split('.');
      if (segmentos.length !== 3) return null;
      const datos: unknown = JSON.parse(atob(segmentos[1].replace(/-/g, '+').replace(/_/g, '/')));
      return datos && typeof datos === 'object' && 'sub' in datos && typeof datos.sub === 'string' && /^[1-9]\d{0,18}$/.test(datos.sub) ? datos.sub : null;
    } catch { return null; }
  });
  readonly sesionVencida = output<void>();
  private readonly injector = inject(Injector);
  readonly tituloDetalle = viewChild<ElementRef<HTMLElement>>('tituloDetalle');
  private readonly servicio = new AdminUsuariosService(() => this.token());
  readonly pagina = signal<PaginaCuentas | null>(null);
  readonly cuenta = signal<Cuenta | null>(null);
  readonly permisosRol = signal<PermisoRol[] | null>(null);
  readonly paginaActual = signal(1);
  readonly rol = signal<RolCuenta | ''>('');
  readonly estado = signal<EstadoCuenta | ''>('');
  readonly q = signal('');
  readonly error = signal('');
  readonly aviso = signal('');
  readonly cargando = signal(false);
  readonly ocupado = signal(false);
  readonly operacion = signal<Operacion | null>(null);
  readonly codigo = signal<{ valor: string; hasta: string; segundos: number } | null>(null);
  readonly ultimaPagina = computed(() => Math.max(1, Math.ceil((this.pagina()?.total ?? 0) / (this.pagina()?.limite || 20))));
  private secuencia = 0;

  ngOnInit(): void { void this.cargar(); }

  limpiarCodigo(): void { this.codigo.set(null); }

  private fallo(error: unknown): void {
    this.limpiarCodigo();
    if (error instanceof ErrorUsuariosApi && error.estado === 401) {
      this.pagina.set(null);
      this.cuenta.set(null);
      this.permisosRol.set(null);
      this.sesionVencida.emit();
      return;
    }
    if (error instanceof ErrorUsuariosApi && error.estado === 403) {
      this.pagina.set(null);
      this.cuenta.set(null);
      this.permisosRol.set(null);
    }
    this.error.set(mensajeUsuarios(error));
  }

  async cargar(): Promise<void> {
    const n = ++this.secuencia;
    this.limpiarCodigo();
    this.cargando.set(true);
    this.pagina.set(null);
    this.cuenta.set(null);
    this.error.set('');
    try {
      const pagina = await this.servicio.listar({ pagina: this.paginaActual(), limite: 20, ...(this.rol() ? { rol: this.rol() as RolCuenta } : {}), ...(this.estado() ? { estado: this.estado() as EstadoCuenta } : {}), ...(this.q() ? { q: this.q() } : {}) });
      if (n === this.secuencia) this.pagina.set(pagina);
    } catch (error) {
      if (n === this.secuencia) this.fallo(error);
    } finally {
      if (n === this.secuencia) this.cargando.set(false);
    }
  }

  filtrar(evento: Event): void {
    const form = evento.target as HTMLFormElement;
    const datos = new FormData(form);
    const q = String(datos.get('q') ?? '').trim();
    if (q.length > 100) { this.error.set('La búsqueda admite como máximo 100 caracteres.'); return; }
    this.q.set(q);
    this.rol.set(String(datos.get('rol')) as RolCuenta | '');
    this.estado.set(String(datos.get('estado')) as EstadoCuenta | '');
    this.paginaActual.set(1);
    void this.cargar();
  }

  cambiarPagina(numero: number): void {
    if (numero < 1 || numero > this.ultimaPagina()) return;
    this.paginaActual.set(numero);
    void this.cargar();
  }

  async abrir(id: string): Promise<void> {
    const n = ++this.secuencia;
    this.limpiarCodigo();
    this.cuenta.set(null);
    this.error.set('');
    this.cargando.set(true);
    try {
      const cuenta = await this.servicio.detalle(id);
      if (n === this.secuencia) {
        this.cuenta.set(cuenta);
        afterNextRender(() => this.tituloDetalle()?.nativeElement.focus(), { injector: this.injector });
      }
    } catch (error) {
      if (n === this.secuencia) this.fallo(error);
    } finally {
      if (n === this.secuencia) this.cargando.set(false);
    }
  }

  volver(): void {
    this.limpiarCodigo();
    this.cuenta.set(null);
    this.error.set('');
    void this.cargar();
  }

  async cargarPermisos(): Promise<void> {
    this.limpiarCodigo();
    this.permisosRol.set(null);
    this.error.set('');
    this.cargando.set(true);
    try { this.permisosRol.set(await this.servicio.permisos()); }
    catch (error) { this.fallo(error); }
    finally { this.cargando.set(false); }
  }

  async crear(evento: Event): Promise<void> {
    evento.preventDefault();
    if (this.ocupado()) return;
    const formulario = evento.target as HTMLFormElement;
    const datos = new FormData(formulario);
    const telefono = String(datos.get('telefono') ?? '').trim();
    this.limpiarCodigo();
    this.ocupado.set(true);
    this.error.set('');
    this.aviso.set('');
    try {
      await this.servicio.crear({ nombre_completo: String(datos.get('nombre_completo')).trim(), correo: String(datos.get('correo')).trim(), ...(telefono ? { telefono } : {}), contrasena_actual: String(datos.get('contrasena_actual')) });
      formulario.reset();
      this.aviso.set('Cuenta administrativa creada. Verifique presencialmente la identidad del titular y emita un código para que establezca su contraseña en el acceso.');
      await this.cargar();
    } catch (error) { this.fallo(error); }
    finally {
      const clave = formulario.elements.namedItem('contrasena_actual') as HTMLInputElement;
      if (clave) clave.value = '';
      this.ocupado.set(false);
    }
  }

  preparar(dialogo: HTMLDialogElement, operacion: Operacion): void {
    if (this.ocupado()) return;
    if (operacion.tipo === 'codigo' && this.cuenta()?.rol === 'Administrador' && (!this.idPropio() || this.cuenta()?.id_usuario === this.idPropio())) return;
    this.limpiarCodigo();
    this.operacion.set(operacion);
    this.error.set('');
    dialogo.showModal();
  }

  cerrar(dialogo: HTMLDialogElement): void {
    this.operacion.set(null);
    const form = dialogo.querySelector('form');
    form?.reset();
    dialogo.close();
  }

  async confirmar(evento: Event, dialogo: HTMLDialogElement): Promise<void> {
    evento.preventDefault();
    const operacion = this.operacion();
    const cuenta = this.cuenta();
    if (!operacion || this.ocupado() || (operacion.tipo !== 'permiso' && !cuenta)) return;
    if (operacion.tipo === 'codigo' && cuenta?.rol === 'Administrador' && (!this.idPropio() || cuenta.id_usuario === this.idPropio())) return;
    const form = evento.target as HTMLFormElement;
    const clave = String(new FormData(form).get('contrasena_actual') ?? '');
    const identidad = (form.elements.namedItem('identidad') as HTMLInputElement | null)?.checked;
    if ((operacion.tipo === 'codigo' || operacion.tipo === 'edad') && !identidad) { this.error.set('Confirme la verificación presencial antes de continuar.'); return; }
    this.ocupado.set(true);
    this.error.set('');
    this.aviso.set('');
    try {
      if (operacion.tipo === 'rol' && cuenta) {
        const resultado = await this.servicio.cambiarRol(cuenta.id_usuario, operacion.rol, clave);
        this.aviso.set(resultado.cambio ? 'Rol actualizado.' : 'El rol ya tenía ese valor.');
        await this.abrir(cuenta.id_usuario);
      } else if (operacion.tipo === 'estado' && cuenta) {
        const resultado = await this.servicio.cambiarEstado(cuenta.id_usuario, operacion.estado, clave || undefined);
        this.aviso.set(resultado.cambio ? 'Estado actualizado.' : 'El estado ya tenía ese valor.');
        await this.abrir(cuenta.id_usuario);
      } else if (operacion.tipo === 'permiso') {
        const resultado = await this.servicio.retirarPermiso(operacion.codigo, clave);
        this.aviso.set(resultado.cambio ? 'Permiso retirado del rol Administrador.' : 'El permiso ya estaba retirado.');
        await this.cargarPermisos();
      } else if (operacion.tipo === 'codigo' && cuenta) {
        const emitido = await this.servicio.emitirCodigo(cuenta.id_usuario, clave);
        this.codigo.set({ valor: emitido.codigo, hasta: emitido.vigente_hasta, segundos: emitido.vigencia_segundos });
      } else if (operacion.tipo === 'edad' && cuenta) {
        const resultado = await this.servicio.verificarEdad(cuenta.id_usuario);
        this.aviso.set(resultado.nueva ? 'Verificación presencial registrada.' : 'La verificación presencial ya estaba registrada.');
      }
      this.cerrar(dialogo);
    } catch (error) { this.fallo(error); }
    finally {
      const campo = form.elements.namedItem('contrasena_actual') as HTMLInputElement | null;
      if (campo) campo.value = '';
      this.ocupado.set(false);
    }
  }
}
