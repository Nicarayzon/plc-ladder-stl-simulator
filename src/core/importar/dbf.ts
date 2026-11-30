// Lector mínimo de tablas dBase III/IV con campos memo (.DBF + .DBT), solo lectura y sin dependencias.
// Los proyectos del entorno de programación de clase guardan sus bloques en tablas de este formato.
// Trabaja con bytes (Uint8Array), sin Node: funciona igual en la página de la app y en las pruebas.

export interface CampoDbf { nombre: string; tipo: string; largo: number; desp: number }
/** Texto (campos C, N…), bytes (memo y binarios) o null (memo vacío) */
export type ValorDbf = string | Uint8Array | null;
export interface FilaDbf { borrada: boolean; v: Record<string, ValorDbf> }
export interface TablaDbf { campos: CampoDbf[]; filas: FilaDbf[] }

const u16le = (b: Uint8Array, p: number) => b[p] | (b[p + 1] << 8);
const u32le = (b: Uint8Array, p: number) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;

let decodificador: TextDecoder | null | undefined;
/** Texto de los ficheros (Windows occidental). Sin TextDecoder, latin1. */
export function textoDe(b: Uint8Array): string {
  if (decodificador === undefined) {
    try { decodificador = new TextDecoder('windows-1252'); } catch { decodificador = null; }
  }
  if (decodificador) return decodificador.decode(b);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

/** Tamaño de bloque del .DBT: dBase IV lo guarda en el byte 20; dBase III usa siempre 512 */
function tamBloque(dbt: Uint8Array): number {
  const t = dbt.length >= 22 ? u16le(dbt, 20) : 0;
  return !t || t % 2 ? 512 : t;
}

function memo(dbt: Uint8Array | undefined, bloque: number): Uint8Array | null {
  if (!dbt || !bloque || !Number.isFinite(bloque)) return null;
  const off = bloque * tamBloque(dbt);
  if (off < 0 || off + 8 > dbt.length) return null;
  // dBase IV: FF FF 08 00 y la longitud (con las 8 de la cabecera)
  if (u32le(dbt, off) === 0x0008ffff) {
    const len = u32le(dbt, off + 4);
    return dbt.subarray(off + 8, Math.min(dbt.length, off + Math.max(8, len)));
  }
  // dBase III: hasta 1A 1A
  let fin = off;
  while (fin < dbt.length - 1 && !(dbt[fin] === 0x1a && dbt[fin + 1] === 0x1a)) fin++;
  return dbt.subarray(off, fin);
}

/** Lee una tabla. `dbt`: su fichero de memos, si tiene. Lanza un error si la cabecera no es de dBase. */
export function leerDbf(dbf: Uint8Array, dbt?: Uint8Array): TablaDbf {
  if (dbf.length < 33) throw new Error('DBF demasiado corto');
  const nfilas = u32le(dbf, 4);
  const lcab = u16le(dbf, 8);
  const lfila = u16le(dbf, 10);
  if (lcab < 33 || lcab > dbf.length || !lfila) throw new Error('cabecera DBF no válida');
  const campos: CampoDbf[] = [];
  let desp = 1; // el primer byte de cada fila marca si está borrada
  for (let p = 32; p + 32 <= lcab && dbf[p] !== 0x0d; p += 32) {
    let nombre = '';
    for (let i = 0; i < 11 && dbf[p + i]; i++) nombre += String.fromCharCode(dbf[p + i]);
    const largo = dbf[p + 16];
    campos.push({ nombre: nombre.toUpperCase(), tipo: String.fromCharCode(dbf[p + 11]), largo, desp });
    desp += largo;
  }
  const filas: FilaDbf[] = [];
  for (let i = 0; i < nfilas; i++) {
    const r = lcab + i * lfila;
    if (r + lfila > dbf.length) break;
    const v: Record<string, ValorDbf> = {};
    for (const c of campos) {
      const crudo = dbf.subarray(r + c.desp, r + c.desp + c.largo);
      if (c.tipo === 'M') {
        const bloque = c.largo === 4 ? u32le(crudo, 0) : parseInt(textoDe(crudo).trim() || '0', 10);
        v[c.nombre] = memo(dbt, bloque);
      } else if (c.tipo === 'B' || c.tipo === 'I') {
        v[c.nombre] = crudo;
      } else {
        v[c.nombre] = textoDe(crudo).trim();
      }
    }
    filas.push({ borrada: dbf[r] === 0x2a, v });
  }
  return { campos, filas };
}

/** Valor numérico de un campo (N/C con número), o NaN */
export function numero(v: ValorDbf | undefined): number {
  if (typeof v === 'string') return v.trim() ? Number(v.trim()) : NaN;
  if (v instanceof Uint8Array && v.length === 4) return u32le(v, 0);
  return NaN;
}

/** Bytes de un campo memo (o null) */
export const bytes = (v: ValorDbf | undefined): Uint8Array | null => (v instanceof Uint8Array ? v : null);
