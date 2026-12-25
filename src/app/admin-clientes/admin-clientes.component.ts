import { Component, ElementRef, Injector, OnInit, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminClientesService, CambioCliente, ClienteDetalle, ErrorClientesApi, EstadoCliente, MAXIMO_NOTA, PaginaClientes, PaginaPedidosCliente, ResultadoVerificacionEdad, esNotaValida, mensajeClientes, mensajeVerificacionEdad } from './admin-clientes.service';

const CONTROL = /[\u0000-\u001f\u007f]/u;

@Component({
  selector: 'app-admin-clientes',
  imports: [],
  templateUrl: './admin-clientes.component.html',
  styleUrl: './admin-clientes.component.scss',
})
export class AdminClientesComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminClientesService(() => this.token());
  private readonly injector = inject(Injector);
  readonly tituloLista = viewChild<ElementRef<HTMLElement>>('tituloLista');
  readonly tituloDetalle = viewChild<ElementRef<HTMLElement>>('tituloDetalle');
  readonly pagina = signal<PaginaClientes | null>(null);
  readonly cliente = signal<ClienteDetalle | null>(null);
  readonly historial = signal<PaginaPedidosCliente | null>(null);
  readonly estadoLista = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly cargandoDetalle = signal(false);
  readonly cargandoHistorial = signal(false);
  readonly ocupado = signal(false);
  readonly paginaActual = signal(1);
  readonly paginaHistorial = signal(1);
  readonly filtroEstado = signal<EstadoCliente | ''>('');
  readonly q = signal('');
  readonly error = signal('');
  readonly aviso = signal('');
  readonly pendientes = signal<CambioCliente | null>(null);
  readonly ultimaPagina = computed(() => Math.max(1, Math.ceil((this.pagina()?.total ?? 0) / (this.pagina()?.limite || 20))));
  readonly ultimaPaginaHistorial = computed(() => Math.max(1, Math.ceil((this.historial()?.total ?? 0) / (this.historial()?.limite || 20))));
  readonly maximoNota = MAXIMO_NOTA;
  readonly nota = signal('');
  readonly longitudNota = computed(() => Array.from(this.nota()).length);
  readonly notaOculta = signal(false);
  readonly errorNota = signal('');
  readonly avisoNota = signal('');
  readonly notaPendiente = signal<string | null>(null);
  readonly confirmacionesEdad = signal<readonly [boolean, boolean, boolean]>([false, false, false]);
  readonly confirmacionesEdadCompletas = computed(() => this.confirmacionesEdad().every(Boolean));
  readonly errorEdad = signal('');
  readonly resultadoEdad = signal<ResultadoVerificacionEdad | null>(null);
  private secuenciaLista = 0;
  private secuenciaDetalle = 0;
  private secuenciaHistorial = 0;

  ngOnInit(): void { void this.cargarLista(); }

  abrirVerificacionEdad(dialogo: HTMLDialogElement): void {
    const actual = this.cliente();
    if (!actual || actual.estado !== 'activo' || this.ocupado()) return;
    this.confirmacionesEdad.set([false, false, false]);
    this.errorEdad.set('');
    this.resultadoEdad.set(null);
    dialogo.showModal();
  }

  cambiarConfirmacionEdad(indice: 0 | 1 | 2, evento: Event): void {
    const marcada = (evento.target as HTMLInputElement).checked;
    this.confirmacionesEdad.update(actual => actual.map((valor, i) => i === indice ? marcada : valor) as unknown as readonly [boolean, boolean, boolean]);
  }

  cancelarVerificacionEdad(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
  }

  async confirmarVerificacionEdad(dialogo: HTMLDialogElement): Promise<void> {
    const actual = this.cliente();
    if (!actual || this.ocupado()) return;
    if (!this.confirmacionesEdadCompletas()) {
      this.errorEdad.set('Marque las tres confirmaciones para registrar la verificación presencial.');
      return;
    }
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorEdad.set('');
    this.resultadoEdad.set(null);
    try {
      const resultado = await this.servicio.verificarEdad(actual.id_usuario);
      this.resultadoEdad.set(resultado);
      this.confirmacionesEdad.set([false, false, false]);
      dialogo.close();
    } catch (error) {
      dialogo.close();
      if (error instanceof ErrorClientesApi && error.estado === 401) this.fallo(error);
      else this.errorEdad.set(mensajeVerificacionEdad(error));
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  hayBloqueNota(actual: ClienteDetalle): boolean {
    return !this.notaOculta() && (actual.nota_administrativa !== undefined || actual.nota_administrativa_disponible === false);
  }

  cambiarNota(evento: Event): void { this.nota.set((evento.target as HTMLTextAreaElement).value); }

  prepararNota(dialogo: HTMLDialogElement, borrar = false): void {
    const actual = this.cliente();
    if (!actual || this.ocupado() || actual.nota_administrativa_disponible === false) return;
    this.errorNota.set('');
    this.avisoNota.set('');
    const texto = borrar ? '' : this.nota().trim();
    if (!esNotaValida(texto)) {
      this.errorNota.set(`La nota admite hasta ${MAXIMO_NOTA} caracteres y no puede contener caracteres de control.`);
      return;
    }
    if (texto === (actual.nota_administrativa ?? '')) {
      this.avisoNota.set(borrar ? 'No hay una nota que borrar.' : 'No hay cambios para guardar.');
      return;
    }
    this.notaPendiente.set(texto);
    dialogo.showModal();
  }

  cancelarNota(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    this.notaPendiente.set(null);
    dialogo.close();
  }

  async confirmarNota(dialogo: HTMLDialogElement): Promise<void> {
    const actual = this.cliente();
    const texto = this.notaPendiente();
    if (!actual || texto === null || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorNota.set('');
    this.avisoNota.set('');
    try {
      const resultado = await this.servicio.guardarNota(actual.id_usuario, texto);
      this.cliente.update(c => c && c.id_usuario === actual.id_usuario ? { ...c, nota_administrativa: texto === '' ? null : texto } : c);
      this.nota.set(texto);
      this.avisoNota.set(!resultado.cambio ? 'El servidor confirmó que la nota ya tenía ese contenido; no hubo cambios.' : texto === '' ? 'Nota borrada según el servidor.' : 'Nota guardada según el servidor.');
      this.notaPendiente.set(null);
      dialogo.close();
    } catch (error) {
      this.notaPendiente.set(null);
      dialogo.close();
      if (error instanceof ErrorClientesApi && error.estado === 403) {
        this.notaOculta.set(true);
        this.nota.set('');
        this.cliente.update(c => c ? { ...c, nota_administrativa: undefined } : c);
        this.errorNota.set(mensajeClientes(error));
      } else if (error instanceof ErrorClientesApi && (error.estado === 401 || error.estado === 404)) {
        this.fallo(error);
      } else {
        this.errorNota.set(mensajeClientes(error));
      }
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  fecha(fecha: string | null): string {
    if (!fecha) return 'Fecha no disponible';
    const instante = new Date(fecha);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'medium', timeStyle: 'short' }).format(instante);
  }

  private fallo(error: unknown): void {
    if (error instanceof ErrorClientesApi && error.estado === 401) {
      ++this.secuenciaLista;
      ++this.secuenciaDetalle;
      ++this.secuenciaHistorial;
      this.pagina.set(null);
      this.cliente.set(null);
      this.historial.set(null);
      this.pendientes.set(null);
      this.sesionVencida.emit();
      return;
    }
    if (error instanceof ErrorClientesApi && error.estado === 403) {
      ++this.secuenciaLista;
      ++this.secuenciaDetalle;
      ++this.secuenciaHistorial;
      this.pagina.set(null);
      this.cliente.set(null);
      this.historial.set(null);
      this.pendientes.set(null);
      this.estadoLista.set('sin_permiso');
    }
    if (error instanceof ErrorClientesApi && error.estado === 404) {
      this.cliente.set(null);
      this.historial.set(null);
      this.pendientes.set(null);
    }
    this.error.set(mensajeClientes(error));
  }

  async cargarLista(): Promise<void> {
    if (this.ocupado()) return;
    const n = ++this.secuenciaLista;
    ++this.secuenciaDetalle;
    ++this.secuenciaHistorial;
    this.pagina.set(null);
    this.cliente.set(null);
    this.historial.set(null);
    this.pendientes.set(null);
    this.estadoLista.set('cargando');
    this.error.set('');
    this.aviso.set('');
    try {
      const pagina = await this.servicio.listar({ pagina: this.paginaActual(), limite: 20, ...(this.filtroEstado() ? { estado: this.filtroEstado() as EstadoCliente } : {}), ...(this.q() ? { q: this.q() } : {}) });
      if (n !== this.secuenciaLista) return;
      this.pagina.set(pagina);
      this.estadoLista.set('listo');
    } catch (error) {
      if (n !== this.secuenciaLista) return;
      this.estadoLista.set('error');
      this.fallo(error);
    }
  }

  filtrar(evento: Event): void {
    evento.preventDefault();
    if (this.ocupado()) return;
    const datos = new FormData(evento.target as HTMLFormElement);
    const q = String(datos.get('q') ?? '').trim();
    if (Array.from(q).length > 100 || CONTROL.test(q)) {
      this.error.set('La búsqueda admite como máximo 100 caracteres sin controles.');
      return;
    }
    const estado = String(datos.get('estado') ?? '');
    if (estado && !['activo', 'inactivo', 'bloqueado'].includes(estado)) return;
    this.q.set(q);
    this.filtroEstado.set(estado as EstadoCliente | '');
    this.paginaActual.set(1);
    void this.cargarLista();
  }

  cambiarPagina(numero: number): void {
    if (this.ocupado() || numero < 1 || numero > this.ultimaPagina()) return;
    this.paginaActual.set(numero);
    void this.cargarLista();
  }

  async abrir(id: string): Promise<void> {
    if (this.ocupado() || !/^[1-9]\d{0,18}$/.test(id)) return;
    this.aviso.set('');
    await this.cargarDetalle(id);
  }

  private async cargarDetalle(id: string, conservarAviso = false): Promise<void> {
    const n = ++this.secuenciaDetalle;
    ++this.secuenciaHistorial;
    this.cliente.set(null);
    this.historial.set(null);
    this.pendientes.set(null);
    this.cargandoDetalle.set(true);
    this.error.set('');
    if (!conservarAviso) this.aviso.set('');
    try {
      const detalle = await this.servicio.detalle(id);
      if (n !== this.secuenciaDetalle) return;
      this.cliente.set(detalle);
      this.nota.set(detalle.nota_administrativa ?? '');
      this.notaOculta.set(false);
      this.notaPendiente.set(null);
      this.errorNota.set('');
      this.avisoNota.set('');
      this.errorEdad.set('');
      this.resultadoEdad.set(null);
      this.confirmacionesEdad.set([false, false, false]);
      this.paginaHistorial.set(1);
      afterNextRender(() => this.tituloDetalle()?.nativeElement.focus(), { injector: this.injector });
      await this.cargarHistorial();
    } catch (error) {
      if (n === this.secuenciaDetalle) this.fallo(error);
    } finally {
      if (n === this.secuenciaDetalle) this.cargandoDetalle.set(false);
    }
  }

  volver(): void {
    if (this.ocupado()) return;
    void this.cargarLista();
    afterNextRender(() => this.tituloLista()?.nativeElement.focus(), { injector: this.injector });
  }

  async cargarHistorial(): Promise<void> {
    const actual = this.cliente();
    if (!actual) return;
    const n = ++this.secuenciaHistorial;
    this.historial.set(null);
    this.cargandoHistorial.set(true);
    this.error.set('');
    try {
      const historial = await this.servicio.pedidos(actual.id_usuario, this.paginaHistorial());
      if (n === this.secuenciaHistorial && this.cliente()?.id_usuario === actual.id_usuario) this.historial.set(historial);
    } catch (error) {
      if (n === this.secuenciaHistorial) this.fallo(error);
    } finally {
      if (n === this.secuenciaHistorial) this.cargandoHistorial.set(false);
    }
  }

  cambiarPaginaHistorial(numero: number): void {
    if (this.ocupado() || numero < 1 || numero > this.ultimaPaginaHistorial()) return;
    this.paginaHistorial.set(numero);
    void this.cargarHistorial();
  }

  preparar(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    const cliente = this.cliente();
    if (!cliente || this.ocupado()) return;
    const datos = new FormData(evento.target as HTMLFormElement);
    const nombre = String(datos.get('nombre_completo') ?? '').trim();
    const telefono = String(datos.get('telefono') ?? '').trim();
    this.error.set('');
    this.aviso.set('');
    if (!nombre || Array.from(nombre).length > 150 || CONTROL.test(nombre) || (telefono && (Array.from(telefono).length > 20 || CONTROL.test(telefono)))) {
      this.error.set('Ingrese un nombre de 1 a 150 caracteres y, si modifica el teléfono, entre 1 y 20 caracteres sin controles.');
      return;
    }
    if (cliente.telefono !== undefined && cliente.telefono !== null && !telefono) {
      this.error.set('El teléfono registrado no puede eliminarse desde esta vista. Escriba un teléfono o conserve el actual.');
      return;
    }
    const cambios: CambioCliente = {};
    if (nombre !== cliente.nombre_completo) cambios.nombre_completo = nombre;
    if (telefono && telefono !== cliente.telefono) cambios.telefono = telefono;
    if (!Object.keys(cambios).length) {
      this.aviso.set('No hay cambios para guardar.');
      return;
    }
    this.pendientes.set(cambios);
    dialogo.showModal();
  }

  cancelar(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    this.pendientes.set(null);
    dialogo.close();
  }

  async guardar(dialogo: HTMLDialogElement): Promise<void> {
    const actual = this.cliente();
    const cambios = this.pendientes();
    if (!actual || !cambios || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    try {
      const resultado = await this.servicio.actualizar(actual.id_usuario, cambios);
      this.pendientes.set(null);
      dialogo.close();
      this.pagina.set(null);
      this.aviso.set(resultado.cambio ? 'Datos del cliente actualizados según el servidor.' : 'El servidor confirmó que no hubo cambios en los datos del cliente.');
      await this.cargarDetalle(actual.id_usuario, true);
    } catch (error) {
      this.fallo(error);
      this.pendientes.set(null);
      dialogo.close();
      if (!(error instanceof ErrorClientesApi) || [401, 403, 404, 409, 503].includes(error.estado)) {
        if (this.cliente()) {
          this.cliente.set(null);
          this.historial.set(null);
        }
        if (!(error instanceof ErrorClientesApi) || [404, 409, 503].includes(error.estado)) {
          this.pagina.set(null);
          this.estadoLista.set('error');
        }
      }
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }
}
