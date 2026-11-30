// Proyectos de clase sintéticos para las pruebas del importador: escribe las tablas dBase (.DBF + .DBT) con el MC7
// ensamblado a mano, igual que las guarda el entorno de programación de clase.
import type { ArchivoFuente } from '../../../src/core/importar/proyecto';

export const hexa = (s: string) => Uint8Array.from(s.replace(/[^0-9a-f]/gi, '').match(/../g) ?? [], (x) => parseInt(x, 16));

type Valor = string | number | Uint8Array | null | undefined;
interface Campo { nombre: string; tipo: 'C' | 'N' | 'M'; largo: number }

/** Tabla dBase con memos. `formato`: 'iv' (bloques FF FF 08 00) o 'iii' (terminados en 1A 1A) */
export function escribirDbf(campos: Campo[], filas: Record<string, Valor>[], o: { formato?: 'iii' | 'iv'; borradas?: number[] } = {}): { dbf: Uint8Array; dbt: Uint8Array } {
  const formato = o.formato ?? 'iv';
  const bloque = 512;
  const memos: number[] = new Array(bloque).fill(0);
  if (formato === 'iv') { memos[20] = bloque & 0xff; memos[21] = bloque >> 8; }
  const ponerMemo = (d: Uint8Array): number => {
    const n = memos.length / bloque;
    const cuerpo = formato === 'iv'
      ? [0xff, 0xff, 0x08, 0x00, ...le32(d.length + 8), ...d]
      : [...d, 0x1a, 0x1a];
    memos.push(...cuerpo);
    while (memos.length % bloque) memos.push(0);
    return n;
  };
  const lfila = 1 + campos.reduce((s, c) => s + c.largo, 0);
  const lcab = 32 + 32 * campos.length + 1;
  const d = new Uint8Array(lcab + lfila * filas.length + 1);
  d[0] = formato === 'iv' ? 0x8b : 0x83;
  d.set(le32(filas.length), 4);
  d[8] = lcab & 0xff; d[9] = lcab >> 8;
  d[10] = lfila & 0xff; d[11] = lfila >> 8;
  campos.forEach((c, i) => {
    const p = 32 + 32 * i;
    for (let k = 0; k < c.nombre.length; k++) d[p + k] = c.nombre.charCodeAt(k);
    d[p + 11] = c.tipo.charCodeAt(0);
    d[p + 16] = c.largo;
  });
  d[lcab - 1] = 0x0d;
  filas.forEach((f, i) => {
    let p = lcab + i * lfila;
    d[p++] = o.borradas?.includes(i) ? 0x2a : 0x20;
    for (const c of campos) {
      const v = f[c.nombre];
      let txt = '';
      if (c.tipo === 'M') txt = v instanceof Uint8Array && v.length ? String(ponerMemo(v)).padStart(c.largo) : ''.padStart(c.largo);
      else if (c.tipo === 'N') txt = v === undefined || v === null ? '' : String(v).padStart(c.largo);
      else txt = String(v ?? '').padEnd(c.largo);
      for (let k = 0; k < c.largo; k++) d[p + k] = txt.charCodeAt(k) & 0xff;
      p += c.largo;
    }
  });
  d[d.length - 1] = 0x1a;
  return { dbf: d, dbt: Uint8Array.from(memos) };
}

const le32 = (v: number) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const le16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];

/** ADDINFO del código: longitud de cada segmento y posiciones (en palabras) de los saltos */
export const tablaSegmentos = (largos: number[], saltos: number[] = []) => Uint8Array.from([...le16(largos.length), ...largos.flatMap(le16), ...le16(saltos.length), ...saltos.flatMap(le16)]);
/** ADDINFO de los comentarios: los nombres de las metas (4 caracteres + 0) detrás de la cabecera */
export const tablaMetas = (nSegmentos: number, nombres: string[]) => Uint8Array.from([
  ...new Array(nSegmentos * 2 + 4).fill(0),
  ...nombres.flatMap((n) => [...n.padEnd(4, '\0').slice(0, 4)].map((c) => c.charCodeAt(0)).concat(0)),
]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0) & 0xff);
/** Registro de comentarios de un segmento (título y comentario) */
export function comSegmento(titulo: string, comentario: string): number[] {
  const inicio = 6 + titulo.length + 1;
  const largo = inicio + comentario.length + 1;
  return [0, inicio, 0, largo & 0xff, largo >> 8, 0x06, ...ascii(titulo), 0, ...ascii(comentario), 0];
}
/** Registro de un comentario de línea que acompaña a la instrucción `cuantas` del segmento */
export const comLinea = (cuantas: number, texto: string) => [texto.length, 0, cuantas, 0, 0x80, 0x01, ...ascii(texto)];
/** Título (y descripción) del bloque */
export function titulo(t: string, desc = ''): Uint8Array {
  const d1 = t.length + 4;
  return Uint8Array.from([0, d1, 0, ...ascii(t), 0, ...ascii(desc), 0]);
}

export interface BloqueSint {
  /** 8 = OB, 12 = FC, 14 = FB, 10 = DB, 27 = tabla de variables */
  typ: number;
  numero: number;
  mc7?: Uint8Array;
  segmentos?: Uint8Array;
  comentarios?: Uint8Array;
  metas?: Uint8Array;
  titulo?: Uint8Array;
  lenguaje?: number;
  interfaz?: string;
}
export interface ProgramaSint { id: number; nombre: string; bloques: BloqueSint[] }

const COM: Record<number, number> = { 8: 17, 12: 19, 14: 18 };
const IFZ: Record<number, number> = { 8: 3, 12: 5, 14: 4 };

/** Los ficheros de un proyecto (rutas relativas, con «/») */
export function ficherosProyecto(programas: ProgramaSint[], raiz = 'Automati', formato: 'iii' | 'iv' = 'iv'): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const r = raiz ? `${raiz}/` : '';
  out[`${r}${raiz || 'proyecto'}.s7p`] = new Uint8Array(16);
  const res = escribirDbf([{ nombre: 'ID', tipo: 'N', largo: 11 }, { nombre: 'NAME', tipo: 'C', largo: 24 }], programas.map((p) => ({ ID: p.id, NAME: p.nombre })), { formato });
  out[`${r}hrs/S7RESOFF.DBF`] = res.dbf;
  for (const p of programas) {
    const dir = `${r}ombstx/offline/${p.id.toString(16).padStart(8, '0')}/`;
    const bau: Record<string, Valor>[] = [], sub: Record<string, Valor>[] = [];
    p.bloques.forEach((b, i) => {
      const id = 100 + i;
      bau.push({ ID: id, TYP: b.typ, NUMMER: b.numero });
      if (b.mc7 || b.typ === 12) sub.push({ OBJECTID: id, SUBBLKTYP: b.typ, BLKLANG: b.lenguaje ?? 1, MC5CODE: b.mc7 ?? null, ADDINFO: b.segmentos ?? null, SSBPART: null });
      if (b.comentarios || b.metas || b.titulo) sub.push({ OBJECTID: id, SUBBLKTYP: COM[b.typ], BLKLANG: 0, MC5CODE: b.comentarios ?? null, ADDINFO: b.metas ?? null, SSBPART: b.titulo ?? null });
      if (b.interfaz) sub.push({ OBJECTID: id, SUBBLKTYP: IFZ[b.typ], BLKLANG: 0, MC5CODE: Uint8Array.from(ascii(b.interfaz)), ADDINFO: null, SSBPART: null });
    });
    const b = escribirDbf([{ nombre: 'ID', tipo: 'N', largo: 11 }, { nombre: 'TYP', tipo: 'N', largo: 6 }, { nombre: 'NUMMER', tipo: 'N', largo: 6 }], bau, { formato });
    out[`${dir}BAUSTEIN.DBF`] = b.dbf;
    const s = escribirDbf([
      { nombre: 'OBJECTID', tipo: 'N', largo: 11 }, { nombre: 'SUBBLKTYP', tipo: 'N', largo: 6 }, { nombre: 'BLKLANG', tipo: 'N', largo: 6 },
      { nombre: 'MC5CODE', tipo: 'M', largo: 10 }, { nombre: 'ADDINFO', tipo: 'M', largo: 10 }, { nombre: 'SSBPART', tipo: 'M', largo: 10 },
    ], sub, { formato });
    out[`${dir}SUBBLK.DBF`] = s.dbf;
    out[`${dir}SUBBLK.DBT`] = s.dbt;
  }
  return out;
}

export const comoFuentes = (f: Record<string, Uint8Array>): ArchivoFuente[] => Object.entries(f).map(([ruta, d]) => ({ ruta, tam: d.length, leer: async () => d }));

/** .zip con los ficheros (deflate o guardados tal cual), sin CRC (el lector no lo mira) */
export async function zipDe(f: Record<string, Uint8Array>, comprimir = true): Promise<Uint8Array> {
  const locales: number[] = [], central: number[] = [];
  for (const [ruta, d] of Object.entries(f)) {
    const datos = comprimir ? new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : d;
    const nombre = ascii(ruta);
    const off = locales.length;
    const metodo = comprimir ? 8 : 0;
    locales.push(0x50, 0x4b, 3, 4, 20, 0, 0, 0, ...le16(metodo), 0, 0, 0, 0, 0, 0, 0, 0, ...le32(datos.length), ...le32(d.length), ...le16(nombre.length), 0, 0, ...nombre, ...datos);
    central.push(0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 0, ...le16(metodo), 0, 0, 0, 0, 0, 0, 0, 0, ...le32(datos.length), ...le32(d.length), ...le16(nombre.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le32(off), ...nombre);
  }
  const n = Object.keys(f).length;
  return Uint8Array.from([...locales, ...central, 0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...le16(n), ...le16(n), ...le32(central.length), ...le32(locales.length), 0, 0]);
}

// ---- Un proyecto de ejemplo con lo que suele salir en clase

/** OB1 en AWL: marcha con enclavamiento y un temporizador, dos segmentos con títulos y comentarios */
export const OB1_MARCHA = {
  mc7: hexa(`
    c0 7c  e1 7c  d8 fc
    c0 fc  30 0c 20 05  24 01  f8 01  d9 fc
    65 00`),
  segmentos: tablaSegmentos([6, 14]),
  comentarios: Uint8Array.from([...comSegmento('Marcha', 'Motor con marcha y paro'), ...comLinea(1, 'pulsador de marcha'), ...comSegmento('Aviso', '')]),
  titulo: titulo('Programa principal'),
};

/** OB1 escrito en KOP que llama al FC 1 (con las instrucciones de visualización BLD) */
export const OB1_KOP = { mc7: hexa('10 01  41 60 00 14  3d 01 70 0b 00 02  10 02  65 00'), segmentos: tablaSegmentos([16]), lenguaje: 2 };
/** FC 1 con un salto a una meta con nombre */
export const FC1_SALTO = {
  mc7: hexa('c2 7c  ff b8 00 04  30 03 00 05  13 0a  65 00'),
  segmentos: tablaSegmentos([14], [1]),
  metas: tablaMetas(1, ['NEXT']),
};
/** OB1 que llama al FC 82 (RSET) con S_BIT := P#M 0.0 y N := 8, como lo compila el editor */
export const OB1_RSET = {
  mc7: hexa(`
    30 07 00 00  7e 66 00 14
    38 04 83 00 00 00  7e 67 00 16
    30 03 00 08  7e 66 00 1a
    3d 52 70 0b 00 06  87 00 00 a0  87 00 00 d0
    65 00`),
  segmentos: tablaSegmentos([42]),
};

export function proyectoDeEjemplo(): ProgramaSint[] {
  return [
    { id: 1, nombre: '1_PRUEBA_1', bloques: [{ typ: 8, numero: 1, ...OB1_MARCHA }] },
    { id: 2, nombre: '2_PRUEBA_2', bloques: [{ typ: 8, numero: 1, ...OB1_KOP }, { typ: 12, numero: 1, ...FC1_SALTO }] },
    { id: 3, nombre: '10_GRAFCET', bloques: [{ typ: 8, numero: 1, ...OB1_RSET }, { typ: 12, numero: 82, interfaz: 'VAR_INPUT\r\n  S_BIT : POINTER ;\r\n  N : INT ;\r\nEND_VAR' }] },
    { id: 4, nombre: '4_VACIO', bloques: [{ typ: 8, numero: 1, mc7: hexa('65 00'), segmentos: tablaSegmentos([2]) }] },
    { id: 5, nombre: 'EXAMEN', bloques: [
      { typ: 8, numero: 1, mc7: hexa('c0 7c  22 00  d8 fc  65 00'), segmentos: tablaSegmentos([8]) },
      { typ: 14, numero: 1, mc7: hexa('65 00'), segmentos: tablaSegmentos([2]) },
      { typ: 10, numero: 1 }, { typ: 27, numero: 1 },
    ] },
  ];
}
