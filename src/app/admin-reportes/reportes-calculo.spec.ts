import { describe, expect, it } from 'vitest';
import { SolicitudCalculo, aCentimos, calcularLote, calcularSolicitud, centimosATexto, construirBarras, ordenarDatos, responderMensaje, sumarDatos } from './reportes-calculo';

describe('reportes-calculo: aritmética en céntimos con bigint', () => {
  it('convierte texto decimal a céntimos enteros y de vuelta sin flotantes', () => {
    expect(aCentimos('0.10')).toBe(10n);
    expect(aCentimos('12')).toBe(1200n);
    expect(aCentimos('-3.5')).toBe(-350n);
    expect(aCentimos('no')).toBe(0n);
    expect(centimosATexto(1005n)).toBe('10.05');
    expect(centimosATexto(-7n)).toBe('-0.07');
    expect(sumarDatos([{ etiqueta: 'a', valor: '0.10' }, { etiqueta: 'b', valor: '0.20' }])).toBe(30n);
    expect(centimosATexto(sumarDatos(Array.from({ length: 1000 }, () => ({ etiqueta: 'x', valor: '0.10' }))))).toBe('100.00');
  });

  it('calcula porcentajes proporcionales y marca negativos sin depender del color', () => {
    const barras = construirBarras([{ etiqueta: 'a', valor: '10.00' }, { etiqueta: 'b', valor: '2.50', texto: 'USD 2.50' }, { etiqueta: 'c', valor: '-3.00' }, { etiqueta: 'd', valor: '0.00' }]);
    expect(barras.map(b => b.porcentaje)).toEqual([100, 25, 0, 0]);
    expect(barras[1].texto).toBe('USD 2.50');
    expect(barras[2].negativo).toBe(true);
    expect(construirBarras([])).toEqual([]);
  });

  it('ordena de forma estable por valor, ascendente o descendente, y respeta el orden original en empates', () => {
    const datos = [{ etiqueta: 'a', valor: '2' }, { etiqueta: 'b', valor: '5' }, { etiqueta: 'c', valor: '2' }, { etiqueta: 'd', valor: '-1' }];
    expect(ordenarDatos(datos, 'desc').map(d => d.etiqueta)).toEqual(['b', 'a', 'c', 'd']);
    expect(ordenarDatos(datos, 'asc').map(d => d.etiqueta)).toEqual(['d', 'a', 'c', 'b']);
    expect(ordenarDatos(datos, 'ninguno').map(d => d.etiqueta)).toEqual(['a', 'b', 'c', 'd']);
    expect(datos.map(d => d.etiqueta)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('calcula barras, orden y total en importe o en unidades enteras', () => {
    const importe = calcularSolicitud({ id: 'i', unidad: 'importe', orden: 'desc', datos: [{ etiqueta: 'a', valor: '1.25' }, { etiqueta: 'b', valor: '3.75' }] });
    expect(importe.barras.map(b => b.etiqueta)).toEqual(['b', 'a']);
    expect(importe.total).toBe('5.00');
    expect(importe.totalTexto).toBe('USD 5.00');
    const entero = calcularSolicitud({ id: 'e', unidad: 'entero', datos: [{ etiqueta: 'a', valor: '3', texto: '3 unidades' }, { etiqueta: 'b', valor: '4' }] });
    expect(entero.total).toBe('7');
    expect(entero.totalTexto).toBe('7 unidades');
    expect(entero.barras[0].texto).toBe('3 unidades');
  });

  it('procesa un lote y responde a un mensaje sin credenciales; un mensaje inválido devuelve error', () => {
    const lote: SolicitudCalculo[] = [{ id: 'a', unidad: 'importe', datos: [{ etiqueta: 'x', valor: '1.00' }] }, { id: 'b', unidad: 'entero', datos: [] }];
    expect(responderMensaje({ lote })).toEqual({ resultados: calcularLote(lote) });
    expect(responderMensaje(null)).toEqual({ error: 'mensaje_invalido' });
    expect(responderMensaje({ lote: 'no' })).toEqual({ error: 'mensaje_invalido' });
    expect(responderMensaje({ lote: [null] })).toEqual({ error: 'calculo_fallido' });
  });
});
