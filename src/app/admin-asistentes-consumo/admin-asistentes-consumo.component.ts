import { Component, ElementRef, OnInit, computed, input, output, signal, viewChild } from '@angular/core';
import { AdminAsistentesConsumoService, ConsumoAsistentes, ErrorConsumoApi, EstadoConsumo, mensajeConsumo, microATexto, porcentajeUsado, restanteMicro, textoAMicro } from './admin-asistentes-consumo.service';

@Component({
  selector: 'app-admin-asistentes-consumo',
  imports: [],
  templateUrl: './admin-asistentes-consumo.component.html',
  styleUrl: './admin-asistentes-consumo.component.scss',
})
export class AdminAsistentesConsumoComponent implements OnInit {
  readonly token = input.required<string>();
  readonly sesionVencida = output<void>();
  private readonly servicio = new AdminAsistentesConsumoService(() => this.token());
  readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly nombresEstado: Record<EstadoConsumo, string> = { normal: 'Normal', alerta: 'Alerta desde USD 4.00', bloqueado: 'Bloqueado desde USD 5.00' };

  readonly estadoVista = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly error = signal('');
  readonly consumo = signal<ConsumoAsistentes | null>(null);
  private secuencia = 0;

  readonly restante = computed(() => {
    const c = this.consumo();
    return c ? `USD ${microATexto(restanteMicro(textoAMicro(c.consumido_usd), textoAMicro(c.reservado_usd)))}` : '';
  });
  readonly porcentaje = computed(() => {
    const c = this.consumo();
    return c ? porcentajeUsado(textoAMicro(c.consumido_usd), textoAMicro(c.reservado_usd)) : 0;
  });
  readonly textoProgreso = computed(() => {
    const c = this.consumo();
    if (!c) return '';
    const total = textoAMicro(c.consumido_usd) + textoAMicro(c.reservado_usd);
    return `USD ${microATexto(total)} de USD ${c.limite_bloqueo_usd} (${this.porcentaje().toFixed(2)} %)`;
  });

  ngOnInit(): void { void this.cargar(); }

  mes(valor: string): string {
    const [anio, mes] = valor.split('-').map(Number);
    const instante = new Date(Date.UTC(anio, mes - 1, 15));
    return new Intl.DateTimeFormat('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(instante);
  }

  async cargar(): Promise<void> {
    const n = ++this.secuencia;
    this.estadoVista.set('cargando');
    this.error.set('');
    try {
      const resultado = await this.servicio.consultar();
      if (n !== this.secuencia) return;
      this.consumo.set(resultado);
      this.estadoVista.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      this.consumo.set(null);
      this.estadoVista.set('error');
      this.error.set(mensajeConsumo(error));
      if (!(error instanceof ErrorConsumoApi)) return;
      if (error.estado === 401) this.sesionVencida.emit();
      else if (error.estado === 403) this.estadoVista.set('sin_permiso');
    }
  }
}
