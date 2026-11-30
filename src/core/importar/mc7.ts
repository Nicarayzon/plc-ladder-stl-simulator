// Decodificador del código compilado de los bloques (MC7) a instrucciones AWL con nemotecnia alemana.
//
// En los proyectos del entorno de programación de clase el código no se guarda como texto: cada bloque guarda su
// MC7, el código máquina de la CPU, y el editor lo vuelve a enseñar como AWL, KOP o FUP. Aquí se hace lo mismo
// para AWL. Da igual en qué lenguaje se escribiera el bloque: se obtiene su AWL equivalente.
//
// El MC7 va en big-endian. Casi todas las instrucciones ocupan 2 bytes (código + un byte de operando) o 4 (código,
// subcódigo y una dirección de 16 bits). Las tablas de segmentos y saltos (ADDINFO) van en little-endian.
import { textoDe } from './dbf';

export interface InstrMc7 {
  /** Byte donde empieza dentro del código del bloque */
  pos: number;
  /** Bytes que ocupa */
  len: number;
  /** Nemónico (vacío: línea que solo lleva un comentario) */
  op: string;
  operando: string;
  /** Saltos: distancia en palabras desde el principio de la instrucción */
  salto?: number;
  /** Llamadas con parámetros: un puntero (32 bits) por parámetro */
  params?: number[];
  /** Código que el decodificador no conoce (va como comentario) */
  desconocida?: boolean;
  /** Meta de salto que apunta a esta instrucción */
  meta?: string;
  comentario?: string;
}

const u16 = (b: Uint8Array, p: number) => ((b[p] << 8) | b[p + 1]) >>> 0;
const s16 = (b: Uint8Array, p: number) => { const v = u16(b, p); return v & 0x8000 ? v - 0x10000 : v; };
const u32 = (b: Uint8Array, p: number) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
const s32 = (b: Uint8Array, p: number) => u32(b, p) | 0;
const hex = (v: number, n = 1) => v.toString(16).toUpperCase().padStart(n, '0');

/** Las seis operaciones lógicas en el orden en que las codifica el MC7 */
const LOG = ['U', 'UN', 'O', 'ON', 'X', 'XN'];
/** Bits de 2 bytes: (código − base) >> 3 */
const BIT2 = ['U', 'O', 'S', '=', 'UN', 'ON', 'R'];
/** Área de un bit o de una dirección de memoria según su nibble */
const AREA_BIT: Record<number, string> = { 1: 'E', 2: 'A', 3: 'M', 4: 'DBX', 5: 'DIX', 6: 'L' };
const AREA_MEM: Record<number, string> = { 1: 'E', 2: 'A', 3: 'M', 4: 'DB', 5: 'DI', 6: 'L' };
const TAM = ['', 'B', 'W', 'D'];
const COMPARA: Record<number, string> = { 0x20: '>', 0x40: '<', 0x60: '<>', 0x80: '==', 0xa0: '>=', 0xc0: '<=' };

/** Instrucciones de 2 bytes con un byte de operando: código → [nemónico, prefijo del operando] */
const CON_BYTE: Record<number, [string, string]> = {
  0x02: ['L', 'T'], 0x04: ['FR', 'T'], 0x0a: ['L', 'MB'], 0x0b: ['T', 'MB'], 0x0c: ['LC', 'T'],
  0x10: ['BLD', ''], 0x11: ['INC', ''], 0x12: ['L', 'MW'], 0x13: ['T', 'MW'], 0x14: ['SA', 'T'],
  0x19: ['DEC', ''], 0x1a: ['L', 'MD'], 0x1b: ['T', 'MD'], 0x1c: ['SV', 'T'], 0x20: ['AUF', 'DB'],
  0x24: ['SE', 'T'], 0x29: ['SLD', ''], 0x2c: ['SS', 'T'], 0x34: ['SI', 'T'], 0x3c: ['R', 'T'],
  0x42: ['L', 'Z'], 0x44: ['FR', 'Z'], 0x4c: ['LC', 'Z'], 0x54: ['ZR', 'Z'], 0x5c: ['S', 'Z'],
  0x61: ['SLW', ''], 0x64: ['RLD', ''], 0x69: ['SRW', ''], 0x6c: ['ZV', 'Z'], 0x71: ['SSD', ''],
  0x74: ['RRD', ''], 0x75: ['UC', 'FB'], 0x7c: ['R', 'Z'], 0xb8: ['U', 'Z'], 0xb9: ['O', 'Z'],
  0xf8: ['U', 'T'], 0xf9: ['O', 'T'], 0xfc: ['UN', 'T'], 0xfd: ['ON', 'T'],
};

/** Aritmética y funciones de coma flotante (60 xx), sin operando */
const ARIT: Record<number, string> = {
  0x00: '/I', 0x01: 'MOD', 0x02: 'ABS', 0x03: '/R', 0x04: '*I', 0x06: 'NEGR', 0x07: '*R', 0x08: 'ENT', 0x09: '-D',
  0x0a: '*D', 0x0b: '-R', 0x0d: '+D', 0x0e: '/D', 0x0f: '+R', 0x10: 'SIN', 0x11: 'COS', 0x12: 'TAN', 0x13: 'LN',
  0x14: 'SQRT', 0x18: 'ASIN', 0x19: 'ACOS', 0x1a: 'ATAN', 0x1b: 'EXP', 0x1c: 'SQR',
};

/** Conversiones, desplazamientos y operaciones sin operando (68 xx) */
const VARIAS: Record<number, string> = {
  0x06: 'DTR', 0x07: 'NEGD', 0x08: 'ITB', 0x0a: 'DTB', 0x0c: 'BTI', 0x0d: 'INVD', 0x0e: 'BTD', 0x12: 'SLW', 0x13: 'SLD',
  0x17: 'RLD', 0x18: 'RLDA', 0x1a: 'TAW', 0x1b: 'TAD', 0x1c: 'CLR', 0x1d: 'SET', 0x1e: 'ITD', 0x22: 'SRW', 0x23: 'SRD',
  0x24: 'SSI', 0x25: 'SSD', 0x27: 'RRD', 0x28: 'RRDA', 0x2c: 'SAVE', 0x2d: 'NOT', 0x2e: 'PUSH', 0x37: 'UD', 0x3a: 'MCRA',
  0x3b: 'MCRD', 0x3c: 'MCR(', 0x3d: ')MCR', 0x3e: 'POP', 0x47: 'OD', 0x4e: 'LEAVE', 0x57: 'XOD', 0x5c: 'RND',
  0x5d: 'RND-', 0x5e: 'RND+', 0x5f: 'TRUNC',
};
/** Lógica de palabras con constante (68 xx + constante de 16 o 32 bits) */
const PALABRA_CTE: Record<number, [string, 2 | 4]> = {
  0x34: ['UW', 2], 0x36: ['UD', 4], 0x44: ['OW', 2], 0x46: ['OD', 4], 0x54: ['XOW', 2], 0x56: ['XOD', 4],
};

/** Bits de la palabra de estado que se consultan con U/UN/O… (FF xx, nibble alto) */
const ESTADO: Record<number, string> = {
  0x00: 'OS', 0x10: 'OV', 0x20: '>0', 0x40: '<0', 0x50: 'UO', 0x60: '<>0', 0x80: '==0', 0xa0: '>=0', 0xc0: '<=0', 0xe0: 'BIE',
};
/** Saltos condicionales (FF x8) */
const SALTOS: Record<number, string> = {
  0x08: 'SPS', 0x18: 'SPO', 0x28: 'SPP', 0x48: 'SPM', 0x58: 'SPU', 0x68: 'SPN', 0x78: 'SPBIN', 0x88: 'SPZ',
  0x98: 'SPBNB', 0xa8: 'SPPZ', 0xb8: 'SPBN', 0xc8: 'SPMZ', 0xd8: 'SPBB', 0xe8: 'SPBI', 0xf8: 'SPB',
};
/** Temporizadores y contadores con número de 16 bits (FB Ex / FB Fx) */
const TEMP16: Record<number, string> = { 0x6: 'L', 0x8: 'FR', 0x9: 'LC', 0xa: 'SA', 0xb: 'SV', 0xc: 'SE', 0xd: 'SS', 0xe: 'SI', 0xf: 'R' };
const CONT16: Record<number, string> = { 0x8: 'FR', 0xa: 'ZR', 0xb: 'S', 0xd: 'ZV', 0xf: 'R' };

// ---- Constantes, con el formato con el que las escribe el editor

function s5t(b1: number, b2: number): string {
  let ms = ((b1 & 0x0f) * 100 + ((b2 >> 4) & 0x0f) * 10 + (b2 & 0x0f)) * [10, 100, 1000, 10000][(b1 >> 4) & 3];
  let r = 'S5T#';
  const partes: [number, string][] = [[3600000, 'H'], [60000, 'M'], [1000, 'S']];
  let algo = false;
  for (const [u, s] of partes) if (ms >= u) { r += Math.floor(ms / u) + s; ms %= u; algo = true; }
  if (ms > 0 || !algo) r += `${ms}MS`;
  return r;
}

function tiempo(ms: number): string {
  let r = ms < 0 ? 'T#-' : 'T#';
  let v = Math.abs(ms);
  const partes: [number, string][] = [[86400000, 'D'], [3600000, 'H'], [60000, 'M'], [1000, 'S']];
  let algo = false;
  for (const [u, s] of partes) if (v >= u) { r += Math.floor(v / u) + s; v %= u; algo = true; }
  if (v > 0 || !algo) r += `${v}MS`;
  return r;
}

function hora(ms: number): string {
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `TOD#${h}:${m}:${s}.${String(ms % 1000).padStart(3, '0')}`;
}

function fecha(dias: number): string {
  const d = new Date(Date.UTC(1990, 0, 1) + dias * 86400000);
  return `D#${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
}

/** REAL como lo escribe el editor (3.300000e+001); NaN e infinito, como sus bits */
function real(b: Uint8Array, p: number): string {
  const v = new DataView(b.buffer, b.byteOffset + p, 4).getFloat32(0, false);
  if (!Number.isFinite(v)) return `DW#16#${hex(u32(b, p), 8)}`;
  const [m, e] = v.toExponential(6).split('e');
  const n = parseInt(e, 10);
  return `${m}e${n < 0 ? '-' : '+'}${String(Math.abs(n)).padStart(3, '0')}`;
}

const binario = (v: number, bits: number) => '2#' + v.toString(2).padStart(bits, '0').replace(/(\d{4})(?=\d)/g, '$1_');
const caracteres = (b: Uint8Array, p: number, n: number) => `'${Array.from(b.subarray(p, p + n), (c) => String.fromCharCode(c)).join('')}'`;

const AREA_PUNTERO: Record<number, string> = { 0x80: 'P', 0x81: 'E', 0x82: 'A', 0x83: 'M', 0x84: 'DBX', 0x85: 'DIX', 0x86: 'L', 0x87: 'V' };

/** Puntero de área (32 bits): área en el byte alto y dirección de bit en los 19 bits bajos */
export function puntero(v: number): { area: string; byte: number; bit: number } {
  const dir = v & 0x7ffff;
  return { area: AREA_PUNTERO[(v >>> 24) & 0xff] ?? '', byte: dir >>> 3, bit: dir & 7 };
}
export const textoPuntero = (v: number) => {
  const p = puntero(v);
  return `P#${p.area ? p.area + ' ' : ''}${p.byte}.${p.bit}`;
};

/** Decodifica el MC7 de un bloque. Lo que no conoce sale como instrucción desconocida (`desconocida`). */
export function decodificar(b: Uint8Array): InstrMc7[] {
  const out: InstrMc7[] = [];
  let p = 0;
  const add = (len: number, op: string, operando = '', extra: Partial<InstrMc7> = {}) => {
    out.push({ pos: p, len, op, operando, ...extra });
    p += len;
  };
  const rara = (len: number) => add(Math.min(len, b.length - p), '???', hex(u16(b, p), 4), { desconocida: true });
  /** Llamada seguida de un SPA que salta su lista de parámetros (punteros de 4 bytes) */
  const llamada = (cab: number, op: string, operando: string) => {
    if (b[p + cab - 4] === 0x70 && b[p + cab - 3] === 0x0b) {
      const n = Math.max(0, Math.floor(u16(b, p + cab - 2) / 2) - 1);
      const params: number[] = [];
      for (let i = 0; i < n && p + cab + 4 * i + 4 <= b.length; i++) params.push(u32(b, p + cab + 4 * i));
      add(cab + 4 * params.length, op, operando, params.length ? { params } : {});
    } else add(cab - 4, op, operando);
  };

  while (p + 2 <= b.length) {
    const o = b[p], a = b[p + 1];
    const k = a & 0x0f, h = a & 0xf0;

    // U/O/X/S/FP con dirección de 16 bits (bit en el nibble bajo, área en el alto; ≥ 9 = negada)
    if ((o === 0x00 || o === 0x01 || o === 0x05 || o === 0x09 || o === 0x49) && a !== 0) {
      const neg = h >= 0x90;
      const op = { 0x00: ['U', 'UN'], 0x01: ['O', 'ON'], 0x05: ['X', 'XN'], 0x09: ['S', 'R'], 0x49: ['FP', 'FN'] }[o]![neg ? 1 : 0];
      const area = AREA_BIT[(h >> 4) & 7];
      if (!area || k > 7) { rara(4); continue; }
      add(4, op, `${area} ${u16(b, p + 2)}.${k}`);
      continue;
    }
    const cb = CON_BYTE[o];
    if (cb) { add(2, cb[0], cb[1] ? `${cb[1]} ${a}` : String(a)); continue; }

    switch (o) {
      case 0x00: add(2, 'NOP', '0'); continue;
      case 0x01: add(2, 'INVI'); continue;
      case 0x05: add(2, 'BEB'); continue;
      case 0x09: add(2, 'NEGI'); continue;
      case 0x49: add(2, 'OW'); continue;
      case 0x28: add(2, 'L', `B#16#${hex(a)}`); continue;
      case 0x4a: case 0x4b: add(2, o === 0x4a ? 'L' : 'T', a < 0x80 ? `EB ${a}` : `AB ${a - 0x80}`); continue;
      case 0x52: case 0x53: add(2, o === 0x52 ? 'L' : 'T', a < 0x80 ? `EW ${a}` : `AW ${a - 0x80}`); continue;
      case 0x5a: case 0x5b: add(2, o === 0x5a ? 'L' : 'T', a < 0x80 ? `ED ${a}` : `AD ${a - 0x80}`); continue;
      case 0x55: if (a < 0x80) { add(2, 'CC', `FB ${a}`); continue; } rara(2); continue;
      case 0x1d: llamada(6, 'CC', `FC ${a}`); continue;
      case 0x3d: llamada(6, 'UC', `FC ${a}`); continue;
      case 0x21: case 0x31: case 0x39:
        if (COMPARA[a]) { add(2, COMPARA[a] + { 0x21: 'I', 0x31: 'R', 0x39: 'D' }[o]); continue; }
        rara(2); continue;
      case 0x30: {
        if (p + 4 > b.length) break;
        const v = u16(b, p + 2);
        const c = a === 0x00 || a === 0x07 ? `W#16#${hex(v)}` : a === 0x02 ? binario(v, 16) : a === 0x03 ? String(s16(b, p + 2))
          : a === 0x05 ? caracteres(b, p + 2, 2) : a === 0x06 ? `B#(${b[p + 2]}, ${b[p + 3]})` : a === 0x08 ? `C#${hex(v)}`
          : a === 0x0a ? fecha(v) : a === 0x0c ? s5t(b[p + 2], b[p + 3]) : null;
        if (c === null) { rara(4); continue; }
        add(4, 'L', c); continue;
      }
      case 0x38: {
        if (p + 6 > b.length) break;
        const v = u32(b, p + 2);
        const c = a === 0x01 ? real(b, p + 2) : a === 0x02 ? binario(v, 32) : a === 0x03 ? `L#${s32(b, p + 2)}` : a === 0x04 ? textoPuntero(v)
          : a === 0x05 ? caracteres(b, p + 2, 4) : a === 0x06 ? `B#(${b[p + 2]}, ${b[p + 3]}, ${b[p + 4]}, ${b[p + 5]})`
          : a === 0x07 ? `DW#16#${hex(v)}` : a === 0x09 ? tiempo(s32(b, p + 2)) : a === 0x0b ? hora(v) : null;
        if (c === null) { rara(6); continue; }
        add(6, 'L', c); continue;
      }
      case 0x41: {
        if (a === 0) { add(2, 'UW'); continue; }
        const area = AREA_BIT[(h >> 4) & 7];
        if (!area || k > 7) { rara(4); continue; }
        add(4, '=', `${area} ${u16(b, p + 2)}.${k}`); continue;
      }
      case 0x51: if (a === 0) { add(2, 'XOW'); continue; } rara(4); continue;
      case 0x58: if (a === 0) { add(4, '+', String(s16(b, p + 2))); continue; } rara(4); continue;
      case 0x59: if (a === 0) { add(2, '-I'); continue; } rara(4); continue;
      case 0x79: if (a === 0) { add(2, '+I'); continue; } rara(4); continue;
      case 0x60:
        if (a === 0x05) { add(6, '+', `L#${s32(b, p + 2)}`); continue; }
        if (ARIT[a]) { add(2, ARIT[a]); continue; }
        rara(2); continue;
      case 0x65: if (a <= 1) { add(2, a ? 'BEA' : 'BE'); continue; } rara(2); continue;
      case 0x68: {
        const pc = PALABRA_CTE[a];
        if (pc) { add(2 + pc[1], pc[0], pc[1] === 2 ? `W#16#${hex(u16(b, p + 2))}` : `DW#16#${hex(u32(b, p + 2))}`); continue; }
        if (VARIAS[a]) { add(2, VARIAS[a]); continue; }
        if (k === 1) { add(2, 'SSI', String(a >> 4)); continue; }
        rara(2); continue;
      }
      case 0x70:
        if (a === 0x02) { add(2, 'TAK'); continue; }
        if (a === 0x06) { add(2, 'L', 'STW'); continue; }
        if (a === 0x07) { add(2, 'T', 'STW'); continue; }
        if (a === 0x08 || a === 0x09 || a === 0x0b) { add(4, { 0x08: 'LOOP', 0x09: 'SPL', 0x0b: 'SPA' }[a]!, '', { salto: s16(b, p + 2) }); continue; }
        rara(4); continue;
      case 0x7e: {
        if (a === 0) { rara(2); continue; }
        const op = k <= 4 || (k >= 9 && k <= 0x0c) ? 'L' : 'T';
        const tam = TAM[k & 3];
        const area = h === 0 ? (k & 4 ? 'PA' : 'PE') : AREA_MEM[h >> 4];
        if (!tam || !area) { rara(4); continue; }
        add(4, op, `${area}${tam} ${u16(b, p + 2)}`); continue;
      }
      case 0xba: if (a === 0) { add(2, 'U('); continue; } rara(4); continue;
      case 0xbb: if (a === 0) { add(2, 'O('); continue; } rara(4); continue;
      case 0xbe: rara(a === 0 ? 2 : 4); continue;
      case 0xbf: if (a === 0) { add(2, ')'); continue; } rara(4); continue;
      case 0xfb: {
        if (a === 0x00) { add(2, 'O'); continue; }
        const dbreg = { 0x3c: 'DBLG', 0x3d: 'DILG', 0x4c: 'DBNO', 0x4d: 'DINO' }[a];
        if (dbreg) { add(2, 'L', dbreg); continue; }
        if (a === 0x7c) { add(2, 'TDB'); continue; }
        if (p + 4 > b.length) break;
        const n = u16(b, p + 2);
        if (a === 0x70) { llamada(8, 'UC', `FC ${n}`); continue; }
        if (a === 0x74) { llamada(8, 'UC', `SFC ${n}`); continue; }
        if (a === 0x71) { add(Math.min(8, b.length - p), 'CC', `FC ${n}`); continue; }
        const corta = { 0x72: ['UC', 'FB'], 0x73: ['CC', 'FB'], 0x76: ['UC', 'SFB'], 0x78: ['AUF', 'DB'], 0x79: ['AUF', 'DI'] }[a];
        if (corta) { add(4, corta[0], `${corta[1]} ${n}`); continue; }
        if (h === 0xe0) {
          const op = k <= 5 ? LOG[k] : TEMP16[k];
          if (op) { add(4, op, `T ${n}`); continue; }
        }
        if (h === 0xf0) {
          const op = k <= 5 ? LOG[k] : CONT16[k];
          if (op) { add(4, op, `Z ${n}`); continue; }
        }
        rara(4); continue;
      }
      case 0xfe: {
        const sola = { 0x01: 'LAR1 AR2', 0x04: 'LAR1', 0x05: 'TAR1', 0x06: '+AR1', 0x08: 'TAR', 0x09: 'TAR1 AR2', 0x0c: 'LAR2', 0x0d: 'TAR2', 0x0e: '+AR2' }[a];
        if (sola) { const [op, x = ''] = sola.split(' '); add(2, op, x); continue; }
        if (a === 0x02 || a === 0x0a) { const v = u16(b, p + 2); add(4, a === 0x02 ? '+AR1' : '+AR2', `P#${v >> 3}.${v & 7}`); continue; }
        if (a === 0x03 || a === 0x0b) { add(6, a === 0x03 ? 'LAR1' : 'LAR2', textoPuntero(u32(b, p + 2))); continue; }
        const ar = { 0x3: 'LAR1', 0x7: 'TAR1', 0xb: 'LAR2', 0xf: 'TAR2' }[k];
        const zona = { 0x30: 'MD', 0x40: 'DBD', 0x50: 'DID', 0x60: 'LD' }[h];
        if (ar && zona) { add(4, ar, `${zona} ${u16(b, p + 2)}`); continue; }
        if (a >= 0xc0 && a <= 0xe0) { add(2, 'SRD', String(a - 0xc0)); continue; }
        rara(2); continue;
      }
      case 0xff: {
        if (k <= 5 && ESTADO[h] !== undefined) { add(2, LOG[k], ESTADO[h]); continue; }
        if (SALTOS[a]) { add(4, SALTOS[a], '', { salto: s16(b, p + 2) }); continue; }
        const abre = { 0xf1: 'UN(', 0xf3: 'ON(', 0xf4: 'X(', 0xf5: 'XN(' }[a];
        if (abre) { add(2, abre); continue; }
        if (a === 0xff) { add(2, 'NOP', '1'); continue; }
        rara(4); continue;
      }
    }
    if (o >= 0x80 && o <= 0xb7) { add(2, BIT2[(o - 0x80) >> 3], `M ${a}.${o & 7}`); continue; }
    if (o >= 0xc0 && o <= 0xf7) { add(2, BIT2[(o - 0xc0) >> 3], `${a < 0x80 ? 'E' : 'A'} ${a & 0x7f}.${o & 7}`); continue; }
    rara(2);
  }
  return out;
}

// ---- Segmentos, metas de salto y comentarios

/** ADDINFO del código: nº de segmentos, la longitud en bytes de cada uno y la posición (en palabras) de cada salto */
export function tablaSegmentos(t: Uint8Array | null): { largos: number[]; saltos: number[] } {
  const largos: number[] = [], saltos: number[] = [];
  if (!t || t.length < 2) return { largos, saltos };
  const le = (i: number) => t[i] | (t[i + 1] << 8);
  const n = le(0);
  for (let i = 1; i <= n && 2 * i + 1 < t.length; i++) largos.push(le(2 * i));
  const js = 2 + 2 * n;
  if (t.length >= js + 2) for (let i = 0, jn = le(js); i < jn && js + 3 + 2 * i < t.length; i++) saltos.push(le(js + 2 + 2 * i));
  return { largos, saltos };
}

/** ADDINFO de los comentarios: los nombres de las metas, en el orden de la tabla de saltos */
export function nombresMetas(t: Uint8Array | null, nSegmentos: number): string[] {
  const out: string[] = [];
  if (!t || t.length < 5) return out;
  for (let n = nSegmentos * 2 + 4; n < t.length; n += 5) {
    let s = '';
    for (let k = 0; k < 4 && n + k < t.length && t[n + k] !== 0; k++) s += String.fromCharCode(t[n + k]);
    out.push(s);
  }
  return out;
}

export interface SegmentoMc7 { titulo: string; comentario: string; filas: InstrMc7[] }

const META = /^[A-Za-z_][A-Za-z0-9_]{0,3}$/;

/**
 * Decodifica un bloque y lo reparte en segmentos, con las metas de salto (sus nombres, si el proyecto los guarda)
 * y los títulos y comentarios. `cmt`/`cmtInfo`: subbloque de comentarios (código y ADDINFO).
 */
export function desensamblar(mc7: Uint8Array, info: Uint8Array | null, cmt: Uint8Array | null, cmtInfo: Uint8Array | null): SegmentoMc7[] {
  const filas = decodificar(mc7);
  const { largos, saltos } = tablaSegmentos(info);
  // metas: el nombre guardado si lo hay; si no, M001, M002… sin repetir ninguno
  const porPos = new Map(filas.map((f) => [f.pos, f]));
  const nombres = nombresMetas(cmtInfo, Math.max(1, largos.length));
  const usados = new Set(nombres.filter((x) => META.test(x)).map((x) => x.toUpperCase()));
  let cuenta = 1;
  const nueva = () => {
    let s: string;
    do s = `M${String(cuenta++).padStart(3, '0')}`; while (usados.has(s));
    usados.add(s);
    return s;
  };
  // primero los nombres guardados; después, M001… en el orden en que aparecen las metas
  const sinNombre = new Set<InstrMc7>();
  for (const f of filas) {
    if (f.salto === undefined) continue;
    const destino = porPos.get(f.pos + f.salto * 2);
    if (!destino) { f.operando = `?${f.salto}`; f.desconocida = true; continue; }
    const i = saltos.indexOf(f.pos / 2);
    if (!destino.meta && i >= 0 && META.test(nombres[i] ?? '')) destino.meta = nombres[i];
    if (!destino.meta) sinNombre.add(destino);
  }
  for (const f of filas) if (sinNombre.has(f) && !f.meta) f.meta = nueva();
  for (const f of filas) if (f.salto !== undefined && !f.desconocida) f.operando = porPos.get(f.pos + f.salto * 2)!.meta!;
  // segmentos por longitud en bytes
  const segs: SegmentoMc7[] = [];
  let actual: SegmentoMc7 = { titulo: '', comentario: '', filas: [] };
  segs.push(actual);
  let acc = 0, ni = 0;
  for (const f of filas) {
    while (ni < largos.length - 1 && acc >= largos[ni]) { acc -= largos[ni]; ni++; actual = { titulo: '', comentario: '', filas: [] }; segs.push(actual); }
    actual.filas.push(f);
    acc += f.len;
  }
  // el BE del final del bloque no se enseña (el editor tampoco lo enseña)
  const ult = segs[segs.length - 1].filas;
  const fin = ult[ult.length - 1];
  if (fin && fin.op === 'BE' && fin.pos + fin.len === mc7.length) ult.pop();
  if (cmt?.length) aplicarComentarios(segs, cmt);
  for (const s of segs) {
    s.titulo = limpiar(s.titulo);
    s.comentario = limpiar(s.comentario);
  }
  return segs;
}

const limpiar = (s: string) => s.replace(/\0/g, '').replace(/\r\n?/g, '\n').trim();

/**
 * Subbloque de comentarios: una secuencia de registros. Los de tipo 6 abren un segmento (título y comentario);
 * los demás son comentarios de línea y dicen a cuántas instrucciones del segmento acompañan.
 */
function aplicarComentarios(segs: SegmentoMc7[], cmt: Uint8Array) {
  const t = (s: number, e: number) => textoDe(cmt.subarray(Math.max(0, s), Math.max(s, Math.min(cmt.length, e))));
  let n = 0, si = -1, ri = 0;
  try {
    while (n + 6 <= cmt.length) {
      const largoCom = cmt[n], inicioCom = cmt[n + 1];
      const cuantas = cmt[n + 2] + cmt[n + 3] * 256;
      const largoSeg = cmt[n + 3] + cmt[n + 4] * 256;
      if (cmt[n + 5] === 0x06) {
        si++; ri = 0;
        const s = segs[si];
        if (s) { s.titulo = t(n + 6, n + inicioCom - 1); s.comentario = t(n + inicioCom, n + largoSeg - 1); }
        if (largoSeg <= 0) break;
        n += largoSeg;
      } else {
        const s = segs[Math.max(si, 0)];
        let ultima: InstrMc7 | null = null;
        for (let q = 0; q < cuantas; q++) if (s && ri < s.filas.length) ultima = s.filas[ri++];
        const texto = limpiar(t(n + 6, n + 6 + largoCom));
        if (!ultima || (cmt[n + 4] !== 0x80 && cmt[n + 4] !== 0xc0)) {
          if (s && texto) s.filas.splice(ri++, 0, { pos: -1, len: 0, op: '', operando: '', comentario: texto });
        } else if (texto) ultima.comentario = texto;
        n += largoCom + 6;
      }
    }
  } catch { /* comentarios mal formados: se quedan los que se hayan leído */ }
}
