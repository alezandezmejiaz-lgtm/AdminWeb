import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminOrdersComponent, mensajePedidos } from './admin-orders.component';
import { ErrorPedidosApi } from './admin-orders.service';

const listado = { datos: [{ id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'pendiente', modalidad_entrega: 'retiro', fecha_pedido: '2026-12-17T15:00:00.000Z', total: '17.50', usuario: { id_usuario: '7', nombre_completo: 'Persona ficticia' }, pago: { metodo: 'efectivo', estado: 'pendiente' } }], paginacion: { pagina: 1, limite: 20, total: 1 } };
const detalle = { ...listado.datos[0], subtotal: '17.50', costo_entrega: '0.00', observaciones: null, usuario: { id_usuario: '7', nombre_completo: 'Persona ficticia', telefono: '0990000000' }, detalles: [{ id_producto: '2', nombre: 'Producto ficticio', cantidad: 1, precio_unitario: '17.50', subtotal: '17.50' }], pago: { metodo: 'efectivo', estado: 'pendiente', monto: '17.50' }, historial: [] };
const json = (datos: object, status = 200, headers?: HeadersInit) => new Response(JSON.stringify(datos), { status, headers });
afterEach(() => vi.unstubAllGlobals());

async function preparar(fixture: ComponentFixture<AdminOrdersComponent>): Promise<void> {
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.detectChanges();
  // Angular zoneless no espera un fetch simulado externo con whenStable(): esperar la operación explícitamente.
  await fixture.componentInstance.cargarLista();
  await fixture.whenStable();
}

async function abrirDesdeLista(fixture: ComponentFixture<AdminOrdersComponent>): Promise<void> {
  const consulta = vi.spyOn(fixture.componentInstance, 'abrir');
  (fixture.nativeElement.querySelector('tbody button') as HTMLButtonElement).click();
  await consulta.mock.results[0].value;
  await fixture.whenStable();
  consulta.mockRestore();
}

// Todos los fetch siguientes son dobles: E6/E7 NO están implementados por Backend.
describe('AdminOrdersComponent (dobles HTTP declarados)', () => {
  it.each([
    ['banca_movil', 'confirmado', 'Banca móvil · confirmado'],
    ['efectivo', 'pendiente', 'Efectivo · pendiente'],
    ['desconocido', 'pendiente', 'Otro método · pendiente'],
    ['constructor', 'pendiente', 'Otro método · pendiente'],
  ])('rotula el método %s coherentemente en listado y detalle', async (metodo, estado, etiqueta) => {
    const pagoLista = { metodo, estado };
    const pagoDetalle = { ...pagoLista, monto: '17.50' };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => json(url.endsWith('/12')
      ? { pedido: { ...detalle, pago: pagoDetalle } }
      : { ...listado, datos: [{ ...listado.datos[0], pago: pagoLista }] })));
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    const pagoFila: HTMLTableCellElement = fixture.nativeElement.querySelector('div[aria-label="Listado de pedidos"] tbody td:nth-of-type(5)');
    expect(pagoFila.textContent?.trim()).toBe(etiqueta);
    await abrirDesdeLista(fixture);
    const pagoDetalleVisible: HTMLElement = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('section[aria-label="Pago y gestión del pedido"] dl.datos div'))
      .find(fila => fila.querySelector('dt')?.textContent === 'Pago')!;
    expect(pagoDetalleVisible.querySelector('dd')?.textContent?.trim()).toBe(etiqueta);
  });

  it('solo muestra datos después de E6/E7; filtra, consulta y ofrece diálogo accesible', async () => {
    const solicitar = vi.fn(async (url: string) => json(url.includes('/12') ? { pedido: detalle } : listado));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    expect(fixture.nativeElement.textContent).toContain('PED-FICTICIO');
    expect(fixture.nativeElement.textContent).toContain('Persona ficticia');
    expect(fixture.nativeElement.textContent).not.toContain('0990000000');
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('#estado-pedidos');
    select.value = 'pendiente';
    select.dispatchEvent(new Event('change'));
    await fixture.componentInstance.cargarLista();
    await fixture.whenStable();
    expect(solicitar.mock.calls.at(-1)?.[0]).toContain('estado=pendiente');
    const origen: HTMLButtonElement = fixture.nativeElement.querySelector('tbody button');
    origen.focus();
    expect(document.activeElement).toBe(origen);
    await abrirDesdeLista(fixture);
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('h2[tabindex="-1"]'));
    expect(fixture.nativeElement.textContent).toContain('Persona ficticia');
    expect(fixture.nativeElement.textContent).toContain('se cobra en la entrega');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.showModal = vi.fn();
    (fixture.nativeElement.querySelector('.boton.confirmar') as HTMLButtonElement).click();
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar.mock.calls.some(([ruta]) => ruta.endsWith('/confirmacion'))).toBe(false); // Diálogo no llama E8.
    const volver = vi.spyOn(fixture.componentInstance, 'cargarLista');
    (fixture.nativeElement.querySelector('.pedidos > button.enlace') as HTMLButtonElement).click();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#titulo-pedidos'));
    await volver.mock.results[0].value;
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('tbody button')).not.toBeNull();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#titulo-pedidos'));
    volver.mockRestore();
  });

  it.each([
    [404, 'no_encontrado', 'Vuelva al listado'],
    [0, 'desconexion', 'Actualice el pedido'],
  ] as const)('recupera el listado tras fallo E7 %s %s y restaura el foco', async (estado, codigo, esperado) => {
    const solicitar = vi.fn(async (url: string) => {
      if (url.endsWith('/12')) {
        if (estado === 0) throw new TypeError('sin red');
        return json({ error: codigo }, estado);
      }
      return json(listado);
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    (fixture.nativeElement.querySelector('tbody button') as HTMLButtonElement).focus();
    await abrirDesdeLista(fixture);
    expect(fixture.nativeElement.querySelector('.alerta.error')?.textContent).toContain(esperado);
    expect(fixture.nativeElement.querySelector('tbody button')).toBeNull();
    const volver = vi.spyOn(fixture.componentInstance, 'cargarLista');
    (fixture.nativeElement.querySelector('.pedidos > button.boton') as HTMLButtonElement).click();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#titulo-pedidos'));
    await volver.mock.results[0].value;
    await fixture.whenStable();
    expect(fixture.componentInstance.estadoDetalle()).toBe('listo');
    expect(fixture.componentInstance.estadoLista()).toBe('listo');
    expect(fixture.nativeElement.querySelector('.alerta.error')).toBeNull();
    expect(fixture.nativeElement.querySelector('tbody button')).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Volver al listado');
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#titulo-pedidos'));
    volver.mockRestore();
  });

  it('no declara confirmado hasta respuesta E8 y respeta resultado idempotente sin cobro', async () => {
    let resolver!: (respuesta: Response) => void;
    const solicitar = vi.fn((url: string) => url.endsWith('/confirmacion') ? new Promise<Response>(r => { resolver = r; }) : Promise.resolve(json(url.endsWith('/12') ? { pedido: detalle } : listado)));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await abrirDesdeLista(fixture);
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.close = vi.fn();
    const operacion = fixture.componentInstance.confirmar(dialogo);
    expect(fixture.componentInstance.pedido()?.estado).toBe('pendiente');
    const { usuario: _usuario, historial: _historial, detalles: _detalles, ...baseE8 } = detalle;
    resolver(json({ pedido: { ...baseE8, estado: 'confirmado', detalles: [{ id_producto: '2', cantidad: 1, precio_unitario: '17.50', subtotal: '17.50' }] }, idempotente: true }));
    await operacion;
    await fixture.whenStable();
    expect(fixture.componentInstance.pedido()?.estado).toBe('confirmado');
    expect(fixture.componentInstance.pedido()?.detalles[0].nombre).toBe('Producto ficticio');
    expect(fixture.nativeElement.textContent).toContain('ya estaba confirmado');
    expect(fixture.nativeElement.textContent).toContain('se cobra en la entrega');
    expect(solicitar.mock.calls.at(-1)?.[0]).toContain('/confirmacion');
  });

  it('403 oculta datos previos; 401 solicita cierre de sesión; 422 nunca muestra éxito', async () => {
    let codigo = 'edad_no_verificada';
    const solicitar = vi.fn(async (url: string) => url.endsWith('/confirmacion') ? json({ error: codigo }, codigo === 'sin_permiso' ? 403 : codigo === 'sesion_no_valida' ? 401 : 422) : json(url.endsWith('/12') ? { pedido: detalle } : listado));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await abrirDesdeLista(fixture);
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.close = vi.fn();
    await fixture.componentInstance.confirmar(dialogo);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('mayoría de edad');
    expect(fixture.nativeElement.textContent).not.toContain('Pedido confirmado por');
    expect(fixture.componentInstance.pedido()?.estado).toBe('pendiente');
    codigo = 'sin_permiso';
    await fixture.componentInstance.confirmar(dialogo);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).not.toContain('Persona ficticia');
    expect(fixture.nativeElement.textContent).not.toContain('0990000000');
    await fixture.componentInstance.abrir('12');
    codigo = 'sesion_no_valida';
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    await fixture.componentInstance.confirmar(dialogo);
    expect(vencida).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.pedido()).toBeNull();
    expect(fixture.componentInstance.pagina()).toBeNull();
    expect(fixture.nativeElement.querySelector('.estado.confirmado')).toBeNull();
    expect(mensajePedidos(new ErrorPedidosApi(401, 'sesion_no_valida'))).toContain('Inicie sesión nuevamente');
  });

  it.each([
    [400, 'entrada_invalida', 'Revise la búsqueda'],
    [403, 'sin_permiso', 'Solicite acceso'],
    [404, 'no_encontrado', 'Vuelva al listado'],
    [409, 'transicion_no_permitida', 'Actualice el detalle'],
    [409, 'stock_insuficiente', 'Revise inventario'],
    [409, 'pago_no_compatible', 'Revise el estado del pago'],
    [422, 'edad_no_verificada', 'mecanismo autorizado'],
    [503, 'conflicto_concurrencia', 'Espere al menos 5 segundos'],
    [0, 'desconexion', 'Actualice el pedido'],
  ] as const)('E8 %s %s explica acción y no declara éxito', async (estado, codigo, esperado) => {
    const solicitar = vi.fn(async (url: string) => {
      if (url.endsWith('/confirmacion')) {
        if (estado === 0) throw new TypeError('sin red');
        return json({ error: codigo }, estado, estado === 503 ? { 'Retry-After': '5' } : undefined);
      }
      return json(url.endsWith('/12') ? { pedido: detalle } : listado);
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await abrirDesdeLista(fixture);
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    dialogo.close = vi.fn();
    await fixture.componentInstance.confirmar(dialogo);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.alerta.error')?.textContent).toContain(esperado);
    expect(fixture.nativeElement.textContent).not.toContain('Pedido confirmado por el Backend');
    expect(fixture.nativeElement.querySelector('.estado.confirmado')).toBeNull();
    expect(fixture.componentInstance.pedido()?.estado).not.toBe('confirmado');
    if (estado === 403) expect(fixture.nativeElement.textContent).not.toContain('0990000000');
  });

  it('mantiene mensajes accionables para los demás errores documentados', () => {
    for (const [codigo, accion] of [
      ['estado_cambiado', 'Actualice el pedido'],
      ['producto_no_disponible', 'Revise catálogo'],
      ['fuera_de_horario', 'horario autorizado'],
      ['horario_no_configurado', 'Solicite configurar'],
      ['no_disponible', 'cuando se restablezca'],
      ['demasiados_intentos', 'Espere'],
    ]) expect(mensajePedidos(new ErrorPedidosApi(409, codigo))).toContain(accion);
  });

  it('solicita motivo antes de cancelar, refresca el listado y advierte devolución manual aun si ya estaba cancelado', async () => {
    let resolver!: (respuesta: Response) => void;
    let estado = 'pendiente';
    const solicitar = vi.fn((url: string) => {
      if (url.endsWith('/cancelacion')) return new Promise<Response>(r => { resolver = r; });
      if (url.endsWith('/12')) return Promise.resolve(json({ pedido: { ...detalle, estado } }));
      return Promise.resolve(json({ ...listado, datos: [{ ...listado.datos[0], estado }] }));
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await abrirDesdeLista(fixture);
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('#titulo-cancelar').closest('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    const origen: HTMLButtonElement = fixture.nativeElement.querySelector('.boton.cancelar');
    origen.click();
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar.mock.calls.some(([ruta]) => ruta.endsWith('/cancelacion'))).toBe(false);
    const formulario: HTMLFormElement = dialogo.querySelector('form')!;
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: formulario });
    await fixture.componentInstance.cancelar(evento, dialogo);
    expect(fixture.componentInstance.errorCancelacion()).toContain('motivo');
    expect(solicitar.mock.calls.some(([ruta]) => ruta.endsWith('/cancelacion'))).toBe(false);
    (formulario.elements.namedItem('motivo') as HTMLInputElement).value = 'Motivo ficticio';
    const operacion = fixture.componentInstance.cancelar(evento, dialogo);
    expect(fixture.componentInstance.pedido()?.estado).toBe('pendiente');
    estado = 'cancelado';
    resolver(json({ pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'cancelado', modalidad_entrega: 'retiro', subtotal: '17.50', costo_entrega: '0.00', total: '17.50', observaciones: null, fecha_pedido: detalle.fecha_pedido, pago: { metodo: 'banca_movil', estado: 'confirmado', monto: '17.50' } }, idempotente: true, requiere_devolucion_manual: true }));
    await operacion;
    await fixture.whenStable();
    expect(fixture.componentInstance.pedido()).toBeNull();
    expect(fixture.componentInstance.pagina()?.datos[0].estado).toBe('cancelado');
    expect(fixture.nativeElement.textContent).toContain('ya estaba cancelado');
    expect(fixture.nativeElement.textContent).toContain('devolución debe gestionarla manualmente');
    expect(fixture.nativeElement.querySelector('section[aria-label="Pago y gestión del pedido"] .boton.cancelar')).toBeNull();
    const [, opciones] = solicitar.mock.calls.find(([ruta]) => ruta.endsWith('/cancelacion')) as unknown as [string, RequestInit];
    expect(JSON.parse(opciones.body as string)).toEqual({ motivo: 'Motivo ficticio' });
  });

  it.each(['pendiente', 'confirmado', 'en_preparacion', 'preparado', 'entregado', 'cancelado'] as const)('ofrece cancelar solo para el estado %s cuando el servidor lo permite', async (estado) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => json(url.endsWith('/12') ? { pedido: { ...detalle, estado } } : listado)));
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('section[aria-label="Pago y gestión del pedido"] .boton.cancelar') !== null).toBe(['pendiente', 'confirmado', 'en_preparacion', 'preparado'].includes(estado));
  });

  it.each([
    [401, 'sesion_no_valida', 'Inicie sesión nuevamente'],
    [403, 'sin_permiso', 'Solicite acceso'],
    [409, 'transicion_no_permitida', 'Actualice el detalle'],
    [409, 'estado_cambiado', 'Actualice el pedido'],
    [503, 'conflicto_concurrencia', 'Espere al menos 1 segundos'],
    [503, 'no_disponible', 'Actualice el pedido'],
  ] as const)('cancelación %s %s no afirma éxito y respeta la respuesta del servidor', async (estado, codigo, esperado) => {
    const solicitar = vi.fn(async (url: string) => url.endsWith('/cancelacion') ? json({ error: codigo }, estado, estado === 503 ? { 'Retry-After': '1' } : undefined) : json(url.endsWith('/12') ? { pedido: detalle } : listado));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    await fixture.whenStable();
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('#titulo-cancelar').closest('dialog');
    dialogo.close = vi.fn();
    const formulario: HTMLFormElement = dialogo.querySelector('form')!;
    (formulario.elements.namedItem('motivo') as HTMLInputElement).value = 'Motivo ficticio';
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: formulario });
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    await fixture.componentInstance.cancelar(evento, dialogo);
    await fixture.whenStable();
    if (estado === 401) {
      expect(vencida).toHaveBeenCalledOnce();
      expect(fixture.componentInstance.pedido()).toBeNull();
    } else {
      expect(fixture.nativeElement.querySelector('.alerta.error')?.textContent).toContain(esperado);
      if (estado === 403) expect(fixture.componentInstance.pedido()).toBeNull();
      if (estado === 409 || estado === 503) expect(fixture.componentInstance.pedido()?.estado).toBe('pendiente');
    }
    expect(fixture.componentInstance.aviso()).toBe('');
    expect(fixture.componentInstance.devolucionPendiente()).toBe(false);
  });

  it.each([
    ['confirmado', ['Iniciar preparación'], ['Marcar listo', 'Entregar pedido', 'Registrar incidencia']],
    ['en_preparacion', ['Marcar listo'], ['Iniciar preparación', 'Entregar pedido', 'Registrar incidencia']],
    ['preparado', ['Entregar pedido', 'Registrar incidencia'], ['Iniciar preparación', 'Marcar listo']],
    ['entregado', [], ['Iniciar preparación', 'Marcar listo', 'Entregar pedido', 'Registrar incidencia']],
    ['cancelado', [], ['Iniciar preparación', 'Marcar listo', 'Entregar pedido', 'Registrar incidencia']],
  ] as const)('ofrece operaciones de gestión solo en estado %s', async (estado, disponibles, ausentes) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => json(url.endsWith('/12') ? { pedido: { ...detalle, estado } } : listado)));
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    await fixture.whenStable();
    const acciones = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('section[aria-label="Pago y gestión del pedido"] button')).map(b => b.textContent ?? '');
    for (const texto of disponibles) expect(acciones.some(a => a.includes(texto))).toBe(true);
    for (const texto of ausentes) expect(acciones.some(a => a.includes(texto))).toBe(false);
  });

  it('inicia preparación solo tras diálogo y resultado del servidor; refleja idempotencia sin efectos repetidos', async () => {
    let resolver!: (respuesta: Response) => void;
    let estado = 'confirmado';
    const solicitar = vi.fn((url: string) => url.endsWith('/preparacion') ? new Promise<Response>(r => { resolver = r; }) : Promise.resolve(json(url.endsWith('/12') ? { pedido: { ...detalle, estado } } : listado)));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    await fixture.whenStable();
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('#titulo-gestion').closest('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    const origen: HTMLButtonElement = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('section[aria-label="Pago y gestión del pedido"] button')).find(b => b.textContent?.includes('Iniciar preparación'))!;
    origen.click();
    await fixture.whenStable();
    expect(dialogo.showModal).toHaveBeenCalledOnce();
    expect(solicitar.mock.calls.some(([url]) => url.endsWith('/preparacion'))).toBe(false);
    const form: HTMLFormElement = dialogo.querySelector('form')!;
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: form });
    const operacion = fixture.componentInstance.gestionar(evento, dialogo);
    expect(fixture.componentInstance.pedido()?.estado).toBe('confirmado');
    estado = 'en_preparacion';
    resolver(json({ pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado, modalidad_entrega: 'retiro', subtotal: '17.50', costo_entrega: '0.00', total: '17.50', observaciones: null, fecha_pedido: detalle.fecha_pedido, pago: { metodo: 'efectivo', estado: 'pendiente', monto: '17.50' } }, idempotente: true }));
    await operacion;
    await fixture.whenStable();
    expect(fixture.componentInstance.pedido()?.estado).toBe('en_preparacion');
    expect(fixture.componentInstance.aviso()).toContain('ya se había realizado');
    const [, opciones] = solicitar.mock.calls.find(([url]) => url.endsWith('/preparacion')) as unknown as [string, RequestInit];
    expect(opciones.body).toBeUndefined();
  });

  it('marca listo tras confirmación sin cuerpo, conservando el detalle autorizado del servidor', async () => {
    let estado = 'en_preparacion';
    const solicitar = vi.fn(async (url: string) => {
      if (url.endsWith('/listo')) {
        estado = 'preparado';
        return json({ pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado, modalidad_entrega: 'retiro', subtotal: '17.50', costo_entrega: '0.00', total: '17.50', observaciones: null, fecha_pedido: detalle.fecha_pedido, pago: { metodo: 'efectivo', estado: 'pendiente', monto: '17.50' } }, idempotente: false });
      }
      return json(url.endsWith('/12') ? { pedido: { ...detalle, estado } } : listado);
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('#titulo-gestion').closest('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    fixture.componentInstance.solicitarGestion(dialogo, document.createElement('button'), 'listo');
    fixture.detectChanges();
    const form: HTMLFormElement = dialogo.querySelector('form')!;
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: form });
    await fixture.componentInstance.gestionar(evento, dialogo);
    expect(fixture.componentInstance.pedido()?.estado).toBe('preparado');
    expect(fixture.componentInstance.aviso()).toContain('marcado como listo');
    const [, opciones] = solicitar.mock.calls.find(([url]) => url.endsWith('/listo')) as unknown as [string, RequestInit];
    expect(opciones.body).toBeUndefined();
  });

  it('impide entregar sin declaraciones y envía solo verificaciones y efectivo recibido cuando está pendiente', async () => {
    let estado = 'preparado';
    let pago = 'pendiente';
    const solicitar = vi.fn(async (url: string) => {
      if (url.endsWith('/entrega')) {
        estado = 'entregado';
        pago = 'confirmado';
        return json({ pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado, modalidad_entrega: 'retiro', subtotal: '17.50', costo_entrega: '0.00', total: '17.50', observaciones: null, fecha_pedido: detalle.fecha_pedido, pago: { metodo: 'efectivo', estado: pago, monto: '17.50' } }, idempotente: false });
      }
      return json(url.endsWith('/12') ? { pedido: { ...detalle, estado, pago: { ...detalle.pago, estado: pago } } } : listado);
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('#titulo-gestion').closest('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    fixture.componentInstance.solicitarGestion(dialogo, document.createElement('button'), 'entrega');
    fixture.detectChanges();
    const form: HTMLFormElement = dialogo.querySelector('form')!;
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: form });
    await fixture.componentInstance.gestionar(evento, dialogo);
    expect(fixture.componentInstance.errorGestion()).toContain('No entregue');
    expect(solicitar.mock.calls.some(([url]) => url.endsWith('/entrega'))).toBe(false);
    for (const nombre of ['identidad_verificada', 'edad_verificada', 'receptor_coincide', 'efectivo_recibido']) (form.elements.namedItem(nombre) as HTMLInputElement).checked = true;
    fixture.componentInstance.cerrarGestion(dialogo);
    expect((form.elements.namedItem('identidad_verificada') as HTMLInputElement).checked).toBe(false);
    fixture.componentInstance.solicitarGestion(dialogo, document.createElement('button'), 'entrega');
    fixture.detectChanges();
    const formularioNuevo: HTMLFormElement = dialogo.querySelector('form')!;
    for (const nombre of ['identidad_verificada', 'edad_verificada', 'receptor_coincide', 'efectivo_recibido']) (formularioNuevo.elements.namedItem(nombre) as HTMLInputElement).checked = true;
    const eventoNuevo = new Event('submit', { cancelable: true });
    Object.defineProperty(eventoNuevo, 'target', { value: formularioNuevo });
    await fixture.componentInstance.gestionar(eventoNuevo, dialogo);
    expect(fixture.componentInstance.pedido()?.estado).toBe('entregado');
    expect(fixture.componentInstance.pedido()?.pago.estado).toBe('confirmado');
    const [, opciones] = solicitar.mock.calls.find(([url]) => url.endsWith('/entrega')) as unknown as [string, RequestInit];
    expect(JSON.parse(opciones.body as string)).toEqual({ identidad_verificada: true, edad_verificada: true, receptor_coincide: true, efectivo_recibido: true });
    expect(opciones.body).not.toContain('documento');
  });

  it('incidencia exige motivo y no cambia el estado preparado; cada envío es nuevo', async () => {
    const preparado = { ...detalle, estado: 'preparado' };
    const solicitar = vi.fn(async (url: string) => json(url.endsWith('/incidencia') ? { pedido: { id_pedido: '12', codigo: 'PED-FICTICIO', estado: 'preparado', modalidad_entrega: 'retiro', subtotal: '17.50', costo_entrega: '0.00', total: '17.50', observaciones: null, fecha_pedido: detalle.fecha_pedido, pago: { metodo: 'efectivo', estado: 'pendiente', monto: '17.50' } }, idempotente: false } : url.endsWith('/12') ? { pedido: preparado } : listado));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('#titulo-gestion').closest('dialog');
    dialogo.showModal = vi.fn();
    dialogo.close = vi.fn();
    fixture.componentInstance.solicitarGestion(dialogo, document.createElement('button'), 'incidencia');
    fixture.detectChanges();
    const form: HTMLFormElement = dialogo.querySelector('form')!;
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: form });
    await fixture.componentInstance.gestionar(evento, dialogo);
    expect(fixture.componentInstance.errorGestion()).toContain('motivo');
    expect(solicitar.mock.calls.some(([url]) => url.endsWith('/incidencia'))).toBe(false);
    (form.elements.namedItem('motivo') as HTMLTextAreaElement).value = 'Identidad no verificable';
    await fixture.componentInstance.gestionar(evento, dialogo);
    expect(fixture.componentInstance.pedido()?.estado).toBe('preparado');
    expect(fixture.componentInstance.aviso()).toContain('cada solicitud registra una incidencia nueva');
    const [, opciones] = solicitar.mock.calls.find(([url]) => url.endsWith('/incidencia')) as unknown as [string, RequestInit];
    expect(JSON.parse(opciones.body as string)).toEqual({ motivo: 'Identidad no verificable' });
  });

  it.each([
    [401, 'sesion_no_valida', 'Inicie sesión nuevamente'],
    [403, 'sin_permiso', 'Solicite acceso'],
    [404, 'no_encontrado', 'Vuelva al listado'],
    [409, 'transicion_no_permitida', 'Actualice el detalle'],
    [409, 'estado_cambiado', 'Actualice el pedido'],
    [409, 'pago_no_confirmado', 'pago no está confirmado'],
    [422, 'entrega_no_verificada', 'registre una incidencia'],
    [503, 'no_disponible', 'Actualice el pedido'],
  ] as const)('gestión de entrega %s %s explica el rechazo sin declarar éxito', async (estado, codigo, esperado) => {
    const solicitar = vi.fn(async (url: string) => json(url.endsWith('/entrega') ? { error: codigo } : url.endsWith('/12') ? { pedido: { ...detalle, estado: 'preparado' } } : listado, url.endsWith('/entrega') ? estado : 200));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminOrdersComponent);
    await preparar(fixture);
    await fixture.componentInstance.abrir('12');
    const dialogo: HTMLDialogElement = fixture.nativeElement.querySelector('#titulo-gestion').closest('dialog');
    dialogo.close = vi.fn();
    dialogo.showModal = vi.fn();
    fixture.componentInstance.solicitarGestion(dialogo, document.createElement('button'), 'entrega');
    fixture.detectChanges();
    const form: HTMLFormElement = dialogo.querySelector('form')!;
    for (const nombre of ['identidad_verificada', 'edad_verificada', 'receptor_coincide', 'efectivo_recibido']) (form.elements.namedItem(nombre) as HTMLInputElement).checked = true;
    const evento = new Event('submit', { cancelable: true });
    Object.defineProperty(evento, 'target', { value: form });
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    await fixture.componentInstance.gestionar(evento, dialogo);
    await fixture.whenStable();
    if (estado === 401) expect(vencida).toHaveBeenCalledOnce();
    else expect(fixture.nativeElement.querySelector('.alerta.error')?.textContent).toContain(esperado);
    expect(fixture.componentInstance.pedido()?.estado).not.toBe('entregado');
    expect(fixture.componentInstance.aviso()).toBe('');
    if (estado === 403) expect(fixture.componentInstance.pagina()).toBeNull();
    if (estado === 422) expect(fixture.componentInstance.pedido()?.estado).toBe('preparado');
  });
});
