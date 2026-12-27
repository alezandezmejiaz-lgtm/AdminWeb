import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { AdminNotificacionesService, ErrorNotificacionesApi, PaginaNotificaciones, mensajeNotificaciones } from './admin-notificaciones.service';
import { PushBeamsAdminService } from './push-beams-admin.service';

type EstadoCarga = 'cargando' | 'listo' | 'error' | 'sin_permiso';
type Filtro = 'todas' | 'no_leidas';

@Component({
  selector: 'app-admin-notificaciones',
  imports: [],
  templateUrl: './admin-notificaciones.component.html',
  styleUrl: './admin-notificaciones.component.scss',
})
export class AdminNotificacionesComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  readonly noLeidasCambio = output<number>();
  private readonly servicio = new AdminNotificacionesService(() => this.token());
  readonly push = inject(PushBeamsAdminService);
  readonly mensajePush = computed(() => {
    const mensajes = {
      no_configurado: 'Los avisos de este navegador aún no están configurados. La bandeja permanece disponible.',
      no_disponible: 'Este navegador no admite avisos push seguros. Consulte la bandeja interna.',
      inactivo: 'Los avisos de este navegador están desactivados. La bandeja interna sigue disponible.',
      activando: 'Activando avisos en este navegador…',
      activo: 'Los avisos están activos en este navegador.',
      bloqueado: 'El navegador bloqueó las notificaciones. Revise sus permisos; la bandeja interna sigue disponible.',
      pendiente_servidor: 'El servicio de avisos aún no está configurado en el servidor. Consulte la bandeja interna.',
      error: this.push.error() === 'sin_permiso' ? 'Su cuenta no tiene permiso para activar avisos.' :
        this.push.error() === 'sesion_no_valida' ? 'La sesión terminó. Inicie sesión nuevamente.' :
        this.push.error() || 'No se pudieron activar los avisos. Consulte la bandeja interna y vuelva a intentar.',
    };
    return mensajes[this.push.estado()];
  });

  readonly estadoLista = signal<EstadoCarga>('cargando');
  readonly pagina = signal<PaginaNotificaciones | null>(null);
  readonly filtro = signal<Filtro>('todas');
  readonly numeroPagina = signal(1);
  readonly error = signal('');
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  readonly ultimaPagina = computed(() => Math.max(1, Math.ceil((this.pagina()?.paginacion.total ?? 0) / (this.pagina()?.paginacion.limite || 20))));
  private secuencia = 0;

  fecha(valor: string): string {
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'medium', timeStyle: 'short' }).format(instante);
  }

  ngOnInit(): void { void this.cargarLista(); }

  async activarPush(): Promise<void> {
    const credencial = this.token();
    await this.push.activar(credencial, () => !!credencial && this.token() === credencial);
    if (this.push.error() === 'sesion_no_valida') this.sesionVencida.emit();
  }

  async desactivarPush(): Promise<void> { await this.push.desactivar(); }

  private fallo(error: unknown): void {
    if (error instanceof ErrorNotificacionesApi && error.estado === 401) {
      this.pagina.set(null);
      this.sesionVencida.emit();
      return;
    }
    if (error instanceof ErrorNotificacionesApi && error.estado === 403) {
      this.pagina.set(null);
      this.estadoLista.set('sin_permiso');
    }
    this.error.set(mensajeNotificaciones(error));
  }

  async cargarLista(conservarAviso = false): Promise<void> {
    const n = ++this.secuencia;
    this.pagina.set(null);
    this.estadoLista.set('cargando');
    this.error.set('');
    if (!conservarAviso) this.aviso.set('');
    try {
      const resultado = await this.servicio.listar(this.numeroPagina(), 20, this.filtro() === 'no_leidas' ? false : undefined);
      if (n !== this.secuencia) return;
      this.pagina.set(resultado);
      this.estadoLista.set('listo');
      this.noLeidasCambio.emit(resultado.no_leidas);
    } catch (error) {
      if (n !== this.secuencia) return;
      this.estadoLista.set('error');
      this.fallo(error);
    }
  }

  filtrar(valor: Filtro): void {
    if (this.ocupado() || valor === this.filtro()) return;
    this.filtro.set(valor);
    this.numeroPagina.set(1);
    void this.cargarLista();
  }

  cambiarPagina(numero: number): void {
    if (this.ocupado() || numero < 1 || numero > this.ultimaPagina()) return;
    this.numeroPagina.set(numero);
    void this.cargarLista();
  }

  async marcarLeida(id: string): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    try {
      const resultado = await this.servicio.marcarLeida(id);
      this.aviso.set(resultado.idempotente ? 'El Backend indicó que esta notificación ya estaba leída.' : 'Notificación marcada como leída por el Backend.');
      await this.cargarLista(true);
    } catch (error) {
      this.fallo(error);
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  async marcarTodas(): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    try {
      const resultado = await this.servicio.marcarTodas();
      this.aviso.set(resultado.actualizadas > 0 ? `Marcadas ${resultado.actualizadas} notificaciones como leídas por el Backend.` : 'El Backend indicó que no había notificaciones pendientes de marcar.');
      await this.cargarLista(true);
    } catch (error) {
      this.fallo(error);
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }
}
