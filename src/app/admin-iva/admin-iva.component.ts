import { Component, ElementRef, Injector, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { AdminIvaService, CambioCosto, ErrorIvaApi, NuevaTarifaIva, ProductoCosto, TarifaIva, esCostoValido, esFechaValida, esTarifaValida, esTextoValido, mensajeIva } from './admin-iva.service';

export interface ProductoElegible { readonly id: string; readonly name: string }

@Component({
  selector: 'app-admin-iva',
  imports: [],
  templateUrl: './admin-iva.component.html',
  styleUrl: './admin-iva.component.scss',
})
export class AdminIvaComponent implements OnInit {
  readonly token = input.required<string>();
  readonly productos = input<readonly ProductoElegible[]>([]);
  readonly sesionVencida = output<void>();
  readonly confirmando = output<boolean>();
  private readonly servicio = new AdminIvaService(() => this.token());
  private readonly injector = inject(Injector);
  readonly titulo = viewChild<ElementRef<HTMLElement>>('titulo');
  readonly tarifas = signal<TarifaIva[]>([]);
  readonly estado = signal<'cargando' | 'listo' | 'error' | 'sin_permiso'>('cargando');
  readonly errorTarifas = signal('');
  readonly avisoTarifas = signal('');
  readonly errorCosto = signal('');
  readonly avisoCosto = signal('');
  readonly ocupado = signal(false);
  readonly nuevaTarifa = signal<NuevaTarifaIva | null>(null);
  readonly cambioCosto = signal<{ idProducto: string; nombre: string; cambio: CambioCosto } | null>(null);
  readonly resultadoCosto = signal<{ nombre: string; cambio: boolean; producto: ProductoCosto } | null>(null);
  private secuencia = 0;

  ngOnInit(): void { void this.cargar(); }

  fecha(valor: string): string {
    const dia = valor.slice(0, 10);
    return esFechaValida(dia) ? new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${dia}T00:00:00Z`)) : 'Fecha no disponible';
  }

  private fallo(error: unknown, destino: 'tarifas' | 'costo'): void {
    const mensaje = mensajeIva(error);
    if (destino === 'tarifas') this.errorTarifas.set(mensaje);
    else this.errorCosto.set(mensaje);
    if (error instanceof ErrorIvaApi && error.estado === 401) {
      this.tarifas.set([]);
      this.nuevaTarifa.set(null);
      this.cambioCosto.set(null);
      this.resultadoCosto.set(null);
      this.sesionVencida.emit();
    }
  }

  async cargar(): Promise<void> {
    if (this.ocupado()) return;
    const n = ++this.secuencia;
    this.estado.set('cargando');
    this.errorTarifas.set('');
    this.avisoTarifas.set('');
    try {
      const resultado = await this.servicio.listarTarifas();
      if (n !== this.secuencia) return;
      this.tarifas.set(resultado);
      this.estado.set('listo');
    } catch (error) {
      if (n !== this.secuencia) return;
      this.tarifas.set([]);
      this.estado.set(error instanceof ErrorIvaApi && error.estado === 403 ? 'sin_permiso' : 'error');
      this.fallo(error, 'tarifas');
    }
  }

  prepararTarifa(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    if (this.ocupado()) return;
    this.errorTarifas.set('');
    this.avisoTarifas.set('');
    const datos = new FormData(evento.target as HTMLFormElement);
    const tarifa = String(datos.get('tarifa') ?? '').trim();
    const vigente = String(datos.get('vigente_desde') ?? '').trim();
    const descripcion = String(datos.get('descripcion') ?? '').trim();
    if (!esTarifaValida(tarifa)) {
      this.errorTarifas.set('La tarifa debe ser un número entre 0 y 100 con hasta dos decimales (use punto).');
      return;
    }
    if (!esFechaValida(vigente)) {
      this.errorTarifas.set('Indique una fecha de vigencia válida.');
      return;
    }
    if (descripcion !== '' && !esTextoValido(descripcion, 150)) {
      this.errorTarifas.set('La descripción admite hasta 150 caracteres sin caracteres de control.');
      return;
    }
    this.nuevaTarifa.set({ tarifa, vigente_desde: vigente, ...(descripcion !== '' ? { descripcion } : {}) });
    dialogo.showModal();
  }

  cancelarTarifa(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.nuevaTarifa.set(null);
  }

  async guardarTarifa(dialogo: HTMLDialogElement, formulario?: HTMLFormElement): Promise<void> {
    const nueva = this.nuevaTarifa();
    if (!nueva || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorTarifas.set('');
    this.avisoTarifas.set('');
    try {
      const creada = await this.servicio.crearTarifa(nueva);
      this.tarifas.update(actuales => [...actuales.filter(t => t.id_tarifa_iva !== creada.id_tarifa_iva), creada].sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde)));
      this.estado.set('listo');
      this.avisoTarifas.set(`Tarifa de IVA registrada: ${creada.tarifa} % desde ${this.fecha(creada.vigente_desde)}.`);
      formulario?.reset();
      this.nuevaTarifa.set(null);
      dialogo.close();
      afterNextRender(() => this.titulo()?.nativeElement.focus(), { injector: this.injector });
    } catch (error) {
      this.fallo(error, 'tarifas');
      this.nuevaTarifa.set(null);
      dialogo.close();
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }

  prepararCosto(evento: Event, dialogo: HTMLDialogElement): void {
    evento.preventDefault();
    if (this.ocupado()) return;
    this.errorCosto.set('');
    this.avisoCosto.set('');
    this.resultadoCosto.set(null);
    const datos = new FormData(evento.target as HTMLFormElement);
    const idProducto = String(datos.get('producto') ?? '');
    const producto = this.productos().find(p => p.id === idProducto);
    const costo = String(datos.get('costo_adquisicion') ?? '').trim();
    const procedencia = String(datos.get('procedencia') ?? '').trim();
    if (!producto) {
      this.errorCosto.set('Seleccione un producto del catálogo.');
      return;
    }
    if (!esCostoValido(costo)) {
      this.errorCosto.set('El costo debe ser un número igual o mayor que 0, sin IVA y con hasta dos decimales (use punto).');
      return;
    }
    if (procedencia !== '' && !esTextoValido(procedencia, 100)) {
      this.errorCosto.set('La procedencia admite hasta 100 caracteres sin caracteres de control.');
      return;
    }
    this.cambioCosto.set({ idProducto: producto.id, nombre: producto.name, cambio: { costo_adquisicion: costo, ...(procedencia !== '' ? { procedencia } : {}) } });
    dialogo.showModal();
  }

  cancelarCosto(dialogo: HTMLDialogElement): void {
    if (this.ocupado()) return;
    dialogo.close();
    this.cambioCosto.set(null);
  }

  async guardarCosto(dialogo: HTMLDialogElement, formulario?: HTMLFormElement): Promise<void> {
    const pendiente = this.cambioCosto();
    if (!pendiente || this.ocupado()) return;
    this.ocupado.set(true);
    this.confirmando.emit(true);
    this.errorCosto.set('');
    this.avisoCosto.set('');
    try {
      const resultado = await this.servicio.actualizarCosto(pendiente.idProducto, pendiente.cambio);
      this.resultadoCosto.set({ nombre: pendiente.nombre, cambio: resultado.cambio, producto: resultado.producto });
      this.avisoCosto.set(resultado.cambio ? 'Costo de adquisición registrado según el servidor.' : 'El servidor confirmó que el producto ya tenía esos valores; no hubo cambios.');
      formulario?.reset();
      this.cambioCosto.set(null);
      dialogo.close();
    } catch (error) {
      this.fallo(error, 'costo');
      this.cambioCosto.set(null);
      dialogo.close();
    } finally {
      this.ocupado.set(false);
      this.confirmando.emit(false);
    }
  }
}
