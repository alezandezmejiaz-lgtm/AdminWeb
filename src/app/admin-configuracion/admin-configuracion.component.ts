import { Component, ElementRef, Injector, OnDestroy, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminConfiguracionService, CambioConfiguracion, ConfiguracionNegocio, DiaHorario, ErrorConfiguracionApi, Horarios, mensajeConfiguracion } from './admin-configuracion.service';
import { EventosCatalogoService } from '../panel/eventos-catalogo.service';

export const DIAS_SEMANA = [
  { dia: 1, nombre: 'Lunes' }, { dia: 2, nombre: 'Martes' }, { dia: 3, nombre: 'Miércoles' },
  { dia: 4, nombre: 'Jueves' }, { dia: 5, nombre: 'Viernes' }, { dia: 6, nombre: 'Sábado' },
] as const;

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const TELEFONO = /^\+?[0-9][0-9 ()-]*$/;
const CONTROL = /[\u0000-\u001f\u007f]/u;

@Component({
  selector: 'app-admin-configuracion',
  imports: [],
  templateUrl: './admin-configuracion.component.html',
  styleUrl: './admin-configuracion.component.scss',
})
export class AdminConfiguracionComponent implements OnInit, OnDestroy {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminConfiguracionService(() => this.token());
  private readonly injector = inject(Injector);
  private readonly eventos = inject(EventosCatalogoService);
  private cancelarEventos?: () => void;
  readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly configuracion = signal<ConfiguracionNegocio | null>(null);
  readonly estado = signal<'cargando' | 'listo' | 'error' | 'sin_fila' | 'sin_permiso'>('cargando');
  readonly dias = DIAS_SEMANA;
  readonly abiertos = signal<ReadonlySet<number>>(new Set());
  readonly error = signal('');
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  readonly pendientes = signal<CambioConfiguracion | null>(null);
  readonly sucio = signal(false);
  readonly nuevos = signal(false);
  private secuencia = 0;

  ngOnInit(): void {
    void this.cargar();
    this.cancelarEventos = this.eventos.escuchar('negocio', () => {
      if (this.sucio() || this.ocupado() || this.pendientes()) this.nuevos.set(true);
      else void this.cargar(true);
    });
  }

  ngOnDestroy(): void { this.cancelarEventos?.(); }

  fecha(fecha: string): string {
    const instante = new Date(fecha);
    return Number.isNaN(instante.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' }).format(instante);
  }

  horario(dia: number): DiaHorario | undefined { return this.diasLaborables(this.configuracion()?.horarios.dias ?? []).find(item => item.dia === dia); }

  private diasLaborables(dias: readonly DiaHorario[]): DiaHorario[] { return dias.filter(item => item.dia >= 1 && item.dia <= 6); }

  camposCambiados(cambios: CambioConfiguracion): string {
    const nombres: Record<keyof CambioConfiguracion, string> = {
      nombre_comercial: 'nombre comercial', direccion: 'dirección', telefono: 'teléfono', horarios: 'horarios',
      modalidades: 'modalidades', metodos_pago: 'métodos de pago', stock_minimo_default: 'stock mínimo predeterminado',
    };
    return (Object.keys(cambios) as (keyof CambioConfiguracion)[]).map(campo => nombres[campo]).join(', ');
  }

  cambiarDia(dia: number, evento: Event): void {
    this.sucio.set(true);
    const siguientes = new Set(this.abiertos());
    if ((evento.target as HTMLInputElement).checked) siguientes.add(dia);
    else siguientes.delete(dia);
    this.abiertos.set(siguientes);
  }

  private fallo(error: unknown): void {
    this.error.set(mensajeConfiguracion(error));
    if (!(error instanceof ErrorConfiguracionApi)) return;
    if (error.estado === 401) {
      this.configuracion.set(null);
      this.pendientes.set(null);
      this.sesionVencida.emit();
    } else if (error.estado === 403) {
      this.configuracion.set(null);
      this.pendientes.set(null);
      this.estado.set('sin_permiso');
    } else if (error.estado === 404) {
      this.configuracion.set(null);
      this.pendientes.set(null);
      this.estado.set('sin_fila');
    }
  }

  async cargar(silencioso = false): Promise<void> {
    if (this.ocupado() || (silencioso && (this.sucio() || this.pendientes()))) return;
    const n = ++this.secuencia;
    if (!silencioso) {
      this.estado.set('cargando');
      this.configuracion.set(null);
      this.pendientes.set(null);
      this.sucio.set(false);
      this.nuevos.set(false);
    }
    this.error.set('');
    if (!silencioso) this.aviso.set('');
    try {
      const resultado = await this.servicio.consultar();
      if (n !== this.secuencia) return;
      if (silencioso && (this.sucio() || this.pendientes())) { this.nuevos.set(true); return; }
      this.configuracion.set(resultado);
      this.abiertos.set(new Set(this.diasLaborables(resultado.horarios.dias).map(item => item.dia)));
      this.estado.set('listo');
      this.nuevos.set(false);
    } catch (error) {
      if (n !== this.secuencia) return;
      if (!silencioso) this.estado.set('error');
      this.fallo(error);
    }
  }

  preparar(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    const actual = this.configuracion();
    if (this.estado() !== 'listo' || !actual || this.ocupado()) return;
    this.error.set('');
    this.aviso.set('');
    const datos = new FormData(evento.target as HTMLFormElement);
    const nombre = String(datos.get('nombre_comercial') ?? '').trim();
    const direccion = String(datos.get('direccion') ?? '').trim() || null;
    const telefono = String(datos.get('telefono') ?? '').trim() || null;
    const stockTexto = String(datos.get('stock_minimo_default') ?? '').trim();
    const stock = stockTexto === '' ? null : Number(stockTexto);
    if (!nombre || Array.from(nombre).length > 150 || CONTROL.test(nombre) ||
        (direccion !== null && (Array.from(direccion).length > 255 || CONTROL.test(direccion))) ||
        (telefono !== null && (telefono.length > 20 || !TELEFONO.test(telefono) || (telefono.match(/\d/g)?.length ?? 0) < 7 || (telefono.match(/\d/g)?.length ?? 0) > 15)) ||
        (stock !== null && (!/^(0|[1-9]\d*)$/.test(stockTexto) || !Number.isSafeInteger(stock) || stock > 2147483647))) {
      this.error.set('Revise nombre, dirección, teléfono y stock mínimo. Los datos deben respetar los límites indicados.');
      return;
    }
    const dias: DiaHorario[] = [];
    for (const { dia } of this.dias) {
      if (!this.abiertos().has(dia)) continue;
      const abre = String(datos.get(`abre-${dia}`) ?? '');
      const cierra = String(datos.get(`cierra-${dia}`) ?? '');
      if (!HORA.test(abre) || !(HORA.test(cierra) || cierra === '24:00') || abre >= cierra) {
        this.error.set('Revise el horario: apertura y cierre deben estar en HH:MM entre 00:00 y 24:00, con apertura anterior al cierre. Se admite 24:00 solo como cierre.');
        return;
      }
      dias.push({ dia, abre, cierra });
    }
    if (!dias.length) {
      this.error.set('Configure al menos un día abierto de lunes a sábado. Los días sin horario se consideran cerrados.');
      return;
    }
    dias.sort((a, b) => a.dia - b.dia);
    const horarios: Horarios = { zona: 'America/Guayaquil', dias };
    const retiro = datos.has('retiro');
    const domicilio = datos.has('domicilio');
    const efectivo = actual.metodos_pago.banca_movil ? actual.metodos_pago.efectivo : datos.has('efectivo');
    const cambios: CambioConfiguracion = {};
    if (nombre !== actual.nombre_comercial) cambios.nombre_comercial = nombre;
    if (direccion !== actual.direccion) cambios.direccion = direccion;
    if (telefono !== actual.telefono) cambios.telefono = telefono;
    if (JSON.stringify(horarios.dias) !== JSON.stringify(this.diasLaborables(actual.horarios.dias).sort((a, b) => a.dia - b.dia))) cambios.horarios = horarios;
    if (retiro !== actual.modalidades.retiro || domicilio !== (actual.modalidades.domicilio !== false)) cambios.modalidades = { retiro, domicilio };
    if (efectivo !== actual.metodos_pago.efectivo) {
      if (actual.metodos_pago.banca_movil) {
        this.error.set('Los métodos de pago almacenados incluyen banca móvil. No pueden modificarse desde esta vista; solicite revisión administrativa.');
        return;
      }
      cambios.metodos_pago = { efectivo, banca_movil: false };
    }
    if (stock !== actual.stock_minimo_default) cambios.stock_minimo_default = stock;
    if (!Object.keys(cambios).length) {
      this.aviso.set('No hay cambios para guardar.');
      return;
    }
    this.pendientes.set(cambios);
    dialogo.showModal();
  }

  cancelar(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.pendientes.set(null);
  }

  async guardar(dialogo: HTMLDialogElement): Promise<void> {
    const cambios = this.pendientes();
    if (!cambios || !this.configuracion() || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.error.set('');
    this.aviso.set('');
    try {
      const resultado = await this.servicio.guardar(cambios);
      this.configuracion.set(resultado.configuracion);
      this.abiertos.set(new Set(this.diasLaborables(resultado.configuracion.horarios.dias).map(item => item.dia)));
      this.aviso.set(resultado.cambio ? 'Configuración actualizada según el servidor.' : 'El servidor confirmó que la configuración ya tenía esos valores; no hubo cambios.');
      this.pendientes.set(null);
      this.sucio.set(false);
      dialogo.close();
      afterNextRender(() => this.titulo()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      this.fallo(error);
      if (!(error instanceof ErrorConfiguracionApi) || [401, 403, 404, 409, 503].includes(error.estado)) {
        this.pendientes.set(null);
        dialogo.close();
        if (this.estado() === 'listo') {
          this.configuracion.set(null);
          this.estado.set('error');
        }
      }
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
      if (this.nuevos() && !this.sucio() && !this.pendientes()) void this.cargar(true);
    }
  }
}
