import { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AdminCatalogComponent } from './admin-catalog.component';

async function actualizarFiltros(
  fixture: ComponentFixture<AdminCatalogComponent>,
  selector: string,
  value: string,
): Promise<void> {
  const select = fixture.nativeElement.querySelector(selector) as HTMLSelectElement | null;
  if (!select) throw new Error(`No se encontró el selector de prueba: ${selector}`);
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await fixture.whenStable();
}

describe('AdminCatalogComponent (consulta aislada)', () => {
  it('muestra miniatura proporcionada y marcador accesible para productos sin fotografía o con error de carga', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    const imagen = 'https://admin.example.invalid/imagenes/11111111-1111-4111-8111-111111111111.webp';
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('products', [
      { id: '1', name: 'Botella de prueba', categoryId: '1', categoryName: 'Categoría', priceUsd: 4, active: true, imageUrl: imagen },
      { id: '2', name: 'Sin foto', categoryId: '1', categoryName: 'Categoría', priceUsd: 3, active: true, imageUrl: null },
    ]);
    await fixture.whenStable();
    const filas = fixture.nativeElement.querySelectorAll('tbody tr') as NodeListOf<HTMLTableRowElement>;
    const miniatura = filas[0].querySelector('img')!;
    expect(miniatura.getAttribute('src')).toBe(imagen);
    expect(miniatura.alt).toBe('Botella de prueba');
    expect(miniatura.getAttribute('loading')).toBe('lazy');
    expect(miniatura.width).toBe(48);
    expect(miniatura.height).toBe(48);
    expect(getComputedStyle(miniatura).objectFit).toBe('contain');
    expect(getComputedStyle(miniatura).width).toBe('48px');
    expect(getComputedStyle(miniatura).height).toBe('48px');
    expect(filas[1].querySelector('img')).toBeNull();
    expect(filas[1].querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Sin imagen');
    miniatura.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(filas[0].querySelector('img')).toBeNull();
    expect(filas[0].querySelector('[role="img"]')?.textContent).toBe('Sin imagen');
    expect(filas[0].textContent).toContain('Botella de prueba');
    fixture.componentRef.setInput('products', [
      { id: '1', name: 'Botella de prueba', categoryId: '1', categoryName: 'Categoría', priceUsd: 4, active: true, imageUrl: imagen.replace('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222') },
    ]);
    await fixture.whenStable();
    expect(filas[0].querySelector('img')?.getAttribute('src')).toContain('22222222-2222-4222-8222-222222222222.webp');
  });

  it('distingue desconexión, carga, error, no autorizado y vacío sin filtrar datos no autorizados', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('products', [
      { id: 'p1', name: 'Producto de prueba', categoryId: 'c1', categoryName: 'Categoría', priceUsd: 1, active: true },
    ]);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Consulta sin conectar');
    expect(fixture.nativeElement.textContent).not.toContain('Producto de prueba');
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    for (const [state, message] of [
      ['loading', 'Cargando registros'],
      ['error', 'No se pudieron cargar'],
      ['forbidden', 'No tiene autorización'],
    ] as const) {
      fixture.componentRef.setInput('loadState', state);
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain(message);
      expect(fixture.nativeElement.textContent).not.toContain('Producto de prueba');
      expect(fixture.nativeElement.querySelector('table')).toBeNull();
      expect(fixture.nativeElement.querySelector('input')).toBeNull();
    }
    fixture.componentRef.setInput('products', []);
    fixture.componentRef.setInput('loadState', 'ready');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('No hay registros en esta consulta');
    expect(fixture.nativeElement.querySelectorAll('button').length).toBe(3);
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });

  it('filtra productos y categorías mediante controles etiquetados y botones enfocables', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('products', [
      { id: 'p1', name: 'Producto de prueba A', categoryId: 'c1', categoryName: 'Categoría A', priceUsd: 1, active: true },
      { id: 'p2', name: 'Producto de prueba B', categoryId: 'c2', categoryName: 'Categoría B', priceUsd: 2, active: false },
    ]);
    fixture.componentRef.setInput('categories', [
      { id: 'c1', name: 'Categoría A', description: '', active: true },
      { id: 'c2', name: 'Categoría B', description: '', active: false },
    ]);
    await fixture.whenStable();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('#catalog-search');
    expect(fixture.nativeElement.querySelector('label[for="catalog-search"]')).not.toBeNull();
    input.value = 'prueba a';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    expect(fixture.nativeElement.textContent).not.toContain('Producto de prueba B');
    const button: HTMLButtonElement = fixture.nativeElement.querySelectorAll('nav button')[1];
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(button.type).toBe('button');
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.nativeElement.textContent).toContain('Categoría A');
  });

  it('aplica cambios DOM en los selectores de estado y categoría', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('products', [
      { id: 'p1', name: 'Producto uno', categoryId: 'c1', categoryName: 'Categoría uno', priceUsd: 1, active: true },
      { id: 'p2', name: 'Producto dos', categoryId: 'c2', categoryName: 'Categoría dos', priceUsd: 2, active: false },
    ]);
    fixture.componentRef.setInput('categories', [
      { id: 'c1', name: 'Categoría uno', description: '', active: true },
      { id: 'c2', name: 'Categoría dos', description: '', active: false },
    ]);
    await fixture.whenStable();
    await actualizarFiltros(fixture, '#catalog-filter', 'inactivos');
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('Producto dos');
    await actualizarFiltros(fixture, '#catalog-category', 'c1');
    expect(fixture.nativeElement.querySelector('tbody')).toBeNull();
    expect(fixture.nativeElement.querySelector('.empty').textContent).toContain('Ningún producto coincide');
    await actualizarFiltros(fixture, '#catalog-filter', 'todos');
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('Producto uno');
    fixture.nativeElement.querySelectorAll('nav button')[1].click();
    await fixture.whenStable();
    await actualizarFiltros(fixture, '#catalog-filter', 'inactivos');
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('Categoría dos');
  });

  it('distingue el vacío por filtros del vacío de una consulta en las tres secciones', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('products', [
      { id: 'p1', name: 'Producto de prueba', categoryId: 'c1', categoryName: 'Categoría de prueba', priceUsd: 1, active: true },
    ]);
    fixture.componentRef.setInput('categories', [
      { id: 'c1', name: 'Categoría de prueba', description: '', active: true },
    ]);
    fixture.componentRef.setInput('stock', [
      { productId: 'p1', productName: 'Producto de prueba', available: 3, minimum: 1 },
    ]);
    await fixture.whenStable();
    for (const [index, expected] of [
      [0, 'Ningún producto coincide'],
      [1, 'Ninguna categoría coincide'],
      [2, 'Ningún producto coincide'],
    ] as const) {
      fixture.nativeElement.querySelectorAll('nav button')[index].click();
      await fixture.whenStable();
      const input = fixture.nativeElement.querySelector('#catalog-search') as HTMLInputElement;
      input.value = 'sin coincidencias';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelector('.empty').textContent).toContain(expected);
      expect(fixture.nativeElement.querySelector('.empty').textContent).not.toContain('No hay registros en esta consulta');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    }
  });

  it('clasifica negativos, fracciones y valores no finitos como error, nunca como stock bajo ni agotado', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('stock', [
      { productId: 'p1', productName: 'Producto de prueba A', available: 0, minimum: 2 },
      { productId: 'p2', productName: 'Producto de prueba B', available: 2, minimum: 2 },
      { productId: 'p3', productName: 'Producto de prueba C', available: -1, minimum: 2 },
      { productId: 'p4', productName: 'Producto de prueba D', available: 5, minimum: -2 },
      { productId: 'p5', productName: 'Producto de prueba E', available: 1.5, minimum: 2 },
      { productId: 'p6', productName: 'Producto de prueba F', available: 2, minimum: 1.5 },
      { productId: 'p7', productName: 'Producto de prueba G', available: Number.NaN, minimum: 2 },
      { productId: 'p8', productName: 'Producto de prueba H', available: Number.POSITIVE_INFINITY, minimum: 2 },
    ]);
    await fixture.whenStable();
    fixture.nativeElement.querySelectorAll('nav button')[2].click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelectorAll('.status.invalid').length).toBe(6);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('6 registro(s)');
    await actualizarFiltros(fixture, '#catalog-filter', 'bajos');
    expect(fixture.componentInstance.visibleStock().map(item => item.productId)).toEqual(['p2']);
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    await actualizarFiltros(fixture, '#catalog-filter', 'agotados');
    expect(fixture.componentInstance.visibleStock().map(item => item.productId)).toEqual(['p1']);
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    await actualizarFiltros(fixture, '#catalog-filter', 'todos');
    expect(fixture.nativeElement.querySelectorAll('.status.invalid').length).toBe(6);
  });
});

describe('AdminCatalogComponent: acciones de producto', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ids: [] }), { status: 200 }))));
  afterEach(() => vi.unstubAllGlobals());
  const productos = [
    { id: '7', name: 'Producto de prueba', categoryId: '1', categoryName: 'Categoría A', priceUsd: 15.5, active: true },
  ];
  const categorias = [{ id: '1', name: 'Categoría A', description: '', active: true }];

  function crear(token: string) {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('products', productos);
    fixture.componentRef.setInput('categories', categorias);
    fixture.componentRef.setInput('token', token);
    return fixture;
  }

  it('sin credencial no muestra Editar, Eliminar ni Historial y conserva el aviso directo de activar o desactivar', async () => {
    const fixture = crear('');
    const emitido = vi.fn();
    fixture.componentInstance.toggleProduct.subscribe(emitido);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.acciones-producto')).toBeNull();
    expect(Array.from(fixture.nativeElement.querySelectorAll('thead th')).map(th => (th as HTMLElement).textContent)).not.toContain('Acciones');
    (fixture.nativeElement.querySelector('.cambiar-estado') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(emitido).toHaveBeenCalledWith({ id: '7', active: false });
    expect(fixture.nativeElement.querySelector('app-admin-producto-acciones')).toBeNull();
  });

  it('con credencial muestra Destacar, Editar, Eliminar e Historial de precios con nombre accesible', async () => {
    const fixture = crear('ficticio');
    await fixture.whenStable();
    const botones = Array.from(fixture.nativeElement.querySelectorAll('.acciones-producto button')) as HTMLButtonElement[];
    expect(botones.map(b => b.textContent?.trim())).toEqual(['Destacar', 'Editar', 'Eliminar', 'Historial de precios']);
    expect(botones.map(b => b.getAttribute('aria-label'))).toEqual(['Destacar Producto de prueba', 'Editar Producto de prueba', 'Eliminar Producto de prueba', 'Historial de precios de Producto de prueba']);
    expect(botones.every(b => b.type === 'button')).toBe(true);
  });

  it('con credencial, activar o desactivar abre la confirmación y no emite el cambio directo', async () => {
    const fixture = crear('ficticio');
    const emitido = vi.fn();
    fixture.componentInstance.toggleProduct.subscribe(emitido);
    await fixture.whenStable();
    (fixture.nativeElement.querySelector('.cambiar-estado') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(emitido).not.toHaveBeenCalled();
    expect(fixture.componentInstance.accion()?.modo).toBe('estado');
    expect(fixture.nativeElement.querySelector('app-admin-producto-acciones h2')?.textContent).toBe('Desactivar producto');
  });

  it.each([['.accion-editar', 'editar'], ['.accion-eliminar', 'eliminar'], ['.accion-historial', 'historial']] as const)('abre solo un diálogo a la vez con %s', async (selector, modo) => {
    const fixture = crear('ficticio');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 } }), { status: 200 })));
    await fixture.whenStable();
    (fixture.nativeElement.querySelector(selector) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.componentInstance.accion()?.modo).toBe(modo);
    fixture.componentInstance.abrirAccion('eliminar', productos[0]);
    expect(fixture.componentInstance.accion()?.modo).toBe(modo);
    expect(fixture.nativeElement.querySelectorAll('app-admin-producto-acciones')).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('al terminar la acción avisa con el mensaje y cierra el diálogo', async () => {
    const fixture = crear('ficticio');
    const cambiado = vi.fn();
    fixture.componentInstance.catalogChanged.subscribe(cambiado);
    await fixture.whenStable();
    fixture.componentInstance.abrirAccion('estado', productos[0]);
    fixture.detectChanges();
    fixture.componentInstance.alCambiar('Producto desactivado.');
    fixture.componentInstance.accion.set(null);
    fixture.detectChanges();
    expect(cambiado).toHaveBeenCalledWith('Producto desactivado.');
    expect(fixture.nativeElement.querySelector('app-admin-producto-acciones')).toBeNull();
  });
});

describe('AdminCatalogComponent: productos destacados', () => {
  afterEach(() => vi.unstubAllGlobals());

  function crear(productos: { id: string; name: string; active: boolean }[]) {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('token', 'ficticio');
    fixture.componentRef.setInput('products', productos.map(p => ({ ...p, categoryId: '1', categoryName: 'Categoría', priceUsd: 3 })));
    return fixture;
  }

  it('marca en orden, envía la lista completa, quita sin alterar el orden restante y anuncia los resultados', async () => {
    const solicitudes: { metodo: string; ids?: string[] }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_ruta: string, opciones: RequestInit) => {
      const ids = opciones.body ? JSON.parse(opciones.body as string).ids as string[] : undefined;
      solicitudes.push({ metodo: opciones.method!, ids });
      return new Response(JSON.stringify({ ids: ids ?? ['2'] }), { status: 200 });
    }));
    const fixture = crear([{ id: '1', name: 'Uno', active: true }, { id: '2', name: 'Dos', active: true }, { id: '3', name: 'Tres', active: true }]);
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.estadoDestacados()).toBe('listo'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Destacados: 1 de 8');
    const botones = () => Array.from(fixture.nativeElement.querySelectorAll('.accion-destacar')) as HTMLButtonElement[];
    expect(botones()[1].getAttribute('aria-pressed')).toBe('true');
    botones()[0].click();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.ocupandoDestacados()).toBe(false));
    fixture.detectChanges();
    expect(solicitudes[1]).toEqual({ metodo: 'PUT', ids: ['2', '1'] });
    botones()[2].click();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.ocupandoDestacados()).toBe(false));
    fixture.detectChanges();
    expect(solicitudes[2].ids).toEqual(['2', '1', '3']);
    botones()[1].click();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.ocupandoDestacados()).toBe(false));
    fixture.detectChanges();
    expect(solicitudes[3].ids).toEqual(['1', '3']);
    expect(botones()[1].getAttribute('aria-pressed')).toBe('false');
    expect(fixture.nativeElement.textContent).toContain('Destacados: 2 de 8');
  });

  it('al llegar a ocho impide más marcas, avisa el límite y permite quitar una', async () => {
    const enviar = vi.fn(async (_ruta: string, opciones: RequestInit) => new Response(JSON.stringify({ ids: opciones.body ? JSON.parse(opciones.body as string).ids : Array.from({ length: 8 }, (_, i) => String(i + 1)) }), { status: 200 }));
    vi.stubGlobal('fetch', enviar);
    const fixture = crear(Array.from({ length: 9 }, (_, i) => ({ id: String(i + 1), name: `Producto ${i + 1}`, active: true })));
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.estadoDestacados()).toBe('listo'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Destacados: 8 de 8');
    expect(fixture.nativeElement.textContent).toContain('Llegó al límite');
    const botones = Array.from(fixture.nativeElement.querySelectorAll('.accion-destacar')) as HTMLButtonElement[];
    expect(botones[8].disabled).toBe(true);
    botones[8].click();
    expect(enviar).toHaveBeenCalledTimes(1);
    botones[0].click();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.ocupandoDestacados()).toBe(false));
    fixture.detectChanges();
    expect(botones[8].disabled).toBe(false);
  });

  it.each([[401, 'sesion_no_valida'], [403, 'sin_permiso'], [404, 'no_encontrado'], [503, 'no_disponible']] as const)('presenta errores %s y bloquea operaciones hasta recargar', async (estado, codigo) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: codigo }), { status: estado })));
    const fixture = crear([{ id: '1', name: 'Uno', active: true }]);
    const vencida = vi.fn();
    fixture.componentInstance.sessionExpired.subscribe(vencida);
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.estadoDestacados()).toBe('error'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(estado === 403 ? 'permiso' : estado === 404 ? 'no existe' : estado === 503 ? 'no disponible' : 'sesión');
    expect((fixture.nativeElement.querySelector('.accion-destacar') as HTMLButtonElement).disabled).toBe(true);
    expect(vencida).toHaveBeenCalledTimes(estado === 401 ? 1 : 0);
  });

  it('tras fallo al guardar evita confirmar localmente y permite recargar la selección del servidor', async () => {
    let errorAlGuardar = true;
    const enviar = vi.fn(async (_ruta: string, opciones: RequestInit) => {
      if (opciones.method === 'PUT' && errorAlGuardar) return new Response(JSON.stringify({ error: 'no_encontrado' }), { status: 404 });
      return new Response(JSON.stringify({ ids: opciones.body ? JSON.parse(opciones.body as string).ids : [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', enviar);
    const fixture = crear([{ id: '1', name: 'Uno', active: true }]);
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.estadoDestacados()).toBe('listo'));
    fixture.detectChanges();
    const boton = fixture.nativeElement.querySelector('.accion-destacar') as HTMLButtonElement;
    boton.click();
    await vi.waitFor(() => expect(fixture.componentInstance.estadoDestacados()).toBe('error'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('no existe');
    expect(boton.disabled).toBe(true);
    expect(boton.getAttribute('aria-pressed')).toBe('false');
    errorAlGuardar = false;
    (fixture.nativeElement.querySelector('[role="alert"] button') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(fixture.componentInstance.estadoDestacados()).toBe('listo'));
    fixture.detectChanges();
    expect(boton.disabled).toBe(false);
    expect(enviar).toHaveBeenCalledTimes(3);
  });
});

describe('AdminCatalogComponent: acciones de categoría', () => {
  const categoria = { id: '7', name: 'Cervezas', description: 'Descripción', active: true, productCount: 2 };

  it('oculta las operaciones sin sesión y muestra nombre accesible para cada acción con sesión', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('categories', [categoria]);
    await fixture.whenStable();
    (fixture.nativeElement.querySelectorAll('.sections button')[1] as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.acciones-producto')).toBeNull();
    fixture.componentRef.setInput('token', 'ficticio');
    await fixture.whenStable();
    const botones = Array.from(fixture.nativeElement.querySelectorAll('.acciones-producto button')) as HTMLButtonElement[];
    expect(botones.map(b => b.textContent?.trim())).toEqual(['Editar', 'Desactivar', 'Eliminar']);
    expect(botones.map(b => b.getAttribute('aria-label'))).toEqual(['Editar Cervezas', 'Desactivar Cervezas', 'Eliminar Cervezas']);
    expect(botones.every(b => b.type === 'button')).toBe(true);
    botones[0].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-admin-categoria-acciones h2')?.textContent).toBe('Editar categoría');
    fixture.componentInstance.abrirAccionCategoria('eliminar', categoria);
    expect(fixture.componentInstance.accionCategoria()?.modo).toBe('editar');
  });

  it('notifica al contenedor para recargar después de la operación y muestra Activar si está inactiva', async () => {
    const fixture = TestBed.createComponent(AdminCatalogComponent);
    const emitir = vi.fn();
    fixture.componentInstance.catalogChanged.subscribe(emitir);
    fixture.componentRef.setInput('loadState', 'ready');
    fixture.componentRef.setInput('categories', [{ ...categoria, active: false }]);
    fixture.componentRef.setInput('token', 'ficticio');
    await fixture.whenStable();
    (fixture.nativeElement.querySelectorAll('.sections button')[1] as HTMLButtonElement).click();
    await fixture.whenStable();
    const boton = fixture.nativeElement.querySelectorAll('.acciones-producto button')[1] as HTMLButtonElement;
    expect(boton.textContent?.trim()).toBe('Activar');
    boton.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-admin-categoria-acciones h2')?.textContent).toBe('Activar categoría');
    fixture.componentInstance.alCambiar('Categoría activada.');
    expect(emitir).toHaveBeenCalledWith('Categoría activada.');
  });
});
