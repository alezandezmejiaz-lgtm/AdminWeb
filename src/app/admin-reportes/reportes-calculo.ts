export interface DatoBarra { etiqueta: string; valor: string; texto?: string }
export interface BarraGrafica { etiqueta: string; texto: string; porcentaje: number; negativo: boolean }
export type OrdenCalculo = 'ninguno' | 'desc' | 'asc';
export type UnidadCalculo = 'importe' | 'entero';

export interface SolicitudCalculo { id: string; datos: DatoBarra[]; unidad: UnidadCalculo; orden?: OrdenCalculo }
export interface ResultadoCalculo { id: string; barras: BarraGrafica[]; total: string; totalTexto: string }

export interface MensajeCalculo { lote: SolicitudCalculo[] }
export type RespuestaCalculo = { resultados: ResultadoCalculo[] } | { error: string };

export function aCentimos(valor: string): bigint {
  const partes = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(valor);
  if (!partes) return 0n;
  const centimos = BigInt(partes[2]) * 100n + BigInt((partes[3] ?? '').padEnd(2, '0') || '0');
  return partes[1] ? -centimos : centimos;
}

export function centimosATexto(centimos: bigint): string {
  const abs = centimos < 0n ? -centimos : centimos;
  return `${centimos < 0n ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

export function construirBarras(datos: readonly DatoBarra[]): BarraGrafica[] {
  const valores = datos.map(d => aCentimos(d.valor));
  const maximo = valores.reduce((m, v) => (v > m ? v : m), 0n);
  return datos.map((d, i) => ({
    etiqueta: d.etiqueta,
    texto: d.texto ?? d.valor,
    porcentaje: maximo > 0n && valores[i] > 0n ? Number((valores[i] * 1000n) / maximo) / 10 : 0,
    negativo: valores[i] < 0n,
  }));
}

export function ordenarDatos(datos: readonly DatoBarra[], orden: OrdenCalculo): DatoBarra[] {
  if (orden === 'ninguno') return [...datos];
  const indexados = datos.map((dato, indice) => ({ dato, indice, valor: aCentimos(dato.valor) }));
  indexados.sort((a, b) => {
    const diferencia = a.valor === b.valor ? 0 : a.valor > b.valor ? 1 : -1;
    return (orden === 'desc' ? -diferencia : diferencia) || a.indice - b.indice;
  });
  return indexados.map(x => x.dato);
}

export function sumarDatos(datos: readonly DatoBarra[]): bigint {
  return datos.reduce((suma, d) => suma + aCentimos(d.valor), 0n);
}

export function calcularSolicitud(solicitud: SolicitudCalculo): ResultadoCalculo {
  const ordenados = ordenarDatos(solicitud.datos, solicitud.orden ?? 'ninguno');
  const suma = sumarDatos(ordenados);
  const total = solicitud.unidad === 'entero' ? (suma / 100n).toString() : centimosATexto(suma);
  return {
    id: solicitud.id,
    barras: construirBarras(ordenados),
    total,
    totalTexto: solicitud.unidad === 'entero' ? `${total} unidades` : `USD ${total}`,
  };
}

export function calcularLote(lote: readonly SolicitudCalculo[]): ResultadoCalculo[] {
  return lote.map(calcularSolicitud);
}

export function responderMensaje(mensaje: unknown): RespuestaCalculo {
  try {
    const lote = (mensaje as MensajeCalculo | null)?.lote;
    if (!Array.isArray(lote)) return { error: 'mensaje_invalido' };
    return { resultados: calcularLote(lote) };
  } catch {
    return { error: 'calculo_fallido' };
  }
}
