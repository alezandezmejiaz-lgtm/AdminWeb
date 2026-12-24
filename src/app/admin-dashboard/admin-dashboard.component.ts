import { Component, OnInit, input, output, signal } from '@angular/core';
import { AdminReportesService, DashboardReporte, EstadoPedidoReporte, ErrorReportesApi, mesActualEcuador, mensajeReportes, periodoValido } from '../admin-reportes/admin-reportes.service';

@Component({ selector: 'app-admin-dashboard', imports: [], templateUrl: './admin-dashboard.component.html', styleUrl: './admin-dashboard.component.scss' })
export class AdminDashboardComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  private readonly servicio = new AdminReportesService(() => this.token());
  readonly periodo = signal(mesActualEcuador());
  readonly datos = signal<DashboardReporte | null>(null);
  readonly estado = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly error = signal('');
  private secuencia = 0;
  readonly etiquetas: Record<EstadoPedidoReporte, string> = { pendiente: 'Pendiente', confirmado: 'Confirmado', en_preparacion: 'En preparación', preparado: 'Preparado', entregado: 'Entregado', cancelado: 'Cancelado' };

  ngOnInit(): void { void this.cargar(); }

  fecha(valor: string): string {
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? 'Fecha no disponible' : new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'medium', timeStyle: 'short' }).format(fecha);
  }

  aplicar(evento: Event): void {
    evento.preventDefault();
    const datos = new FormData(evento.target as HTMLFormElement);
    const periodo = { desde: String(datos.get('desde') ?? ''), hasta: String(datos.get('hasta') ?? '') };
    if (!periodoValido(periodo)) { this.error.set(mensajeReportes(new ErrorReportesApi(400, 'entrada_invalida'))); return; }
    this.periodo.set(periodo);
    void this.cargar();
  }

  async cargar(): Promise<void> {
    const n = ++this.secuencia;
    this.datos.set(null);
    this.estado.set('cargando');
    this.error.set('');
    try {
      const valor = await this.servicio.dashboard(this.periodo());
      if (n !== this.secuencia) return;
      this.datos.set(valor);
      this.estado.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      if (error instanceof ErrorReportesApi && error.estado === 401) { this.sesionVencida.emit(); return; }
      this.error.set(mensajeReportes(error));
      this.estado.set(error instanceof ErrorReportesApi && error.estado === 403 ? 'sin_permiso' : 'error');
    }
  }
}
