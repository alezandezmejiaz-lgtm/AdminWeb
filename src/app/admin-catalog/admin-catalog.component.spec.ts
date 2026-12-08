import { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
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
