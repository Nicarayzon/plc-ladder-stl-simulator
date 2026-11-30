// Importa los proyectos del entorno de programación de clase: la carpeta del proyecto (la que tiene el archivo
// .s7p) o el .zip con el proyecto archivado. Cada programa del proyecto (un ejercicio) pasa a ser un proyecto de la
// app con sus OB y FC en AWL.
//
// Dentro de la carpeta del proyecto:
//   hrs/S7RESOFF.DBF                       un registro por programa (ID, NAME)
//   ombstx/offline/<ID en hex, 8 cifras>/  los bloques de ese programa:
//     BAUSTEIN.DBF                         bloques (TYP 8 = OB, 12 = FC, 14 = FB, 10 = DB, 27 = tabla de variables)
//     SUBBLK.DBF + SUBBLK.DBT              subbloques de cada bloque (OBJECTID = ID del bloque), por SUBBLKTYP:
//                                          8/12/14 = código MC7 (MC5CODE) y tabla de segmentos y saltos (ADDINFO);
//                                          17/19/18 = comentarios (MC5CODE), nombres de las metas (ADDINFO) y título
//                                          del bloque (SSBPART); 3/5/4 = interfaz en texto.
import { bytes, leerDbf, numero, textoDe, type FilaDbf, type TablaDbf } from './dbf';
import { desensamblar, puntero, textoPuntero, type InstrMc7, type SegmentoMc7 } from './mc7';
import { ErrorZip, esZip, leerZip } from './zip';
import { compileProgram, conBibliotecaUsada, newSegId, type Bloque, type Programa, type Segmento } from '../program';
import { fmtAwl } from '../../kop/compile';
import { translateAwl } from '../translate';
import { libPorBloque, type LibDef } from '../biblioteca';
import { T } from '../../i18n';

/** Un fichero de lo que ha soltado el usuario (carpeta, .zip…), con su ruta relativa y «/» */
export interface ArchivoFuente { ruta: string; leer: () => Promise<Uint8Array>; tam?: number }

export type MotivoError = 'sin-proyecto' | 'solo-s7p' | 'zip-cifrado' | 'zip-no-valido' | 'demasiados' | 'sin-programas';
export class ErrorImportacion extends Error {
  constructor(public motivo: MotivoError) { super(motivo); }
}

export interface BloqueLeido {
  tipo: 'OB' | 'FC' | 'FB';
  numero: number;
  /** Lenguaje en que se escribió: AWL, KOP, FUP (u otro código) */
  lenguaje: string;
  titulo: string;
  descripcion: string;
  interfaz: string;
  /** Textos de su fila en la tabla de bloques (nombre, familia…), para reconocer los de biblioteca */
  cabecera: string;
  /** Sin código (por ejemplo, un bloque protegido) */
  sinCodigo: boolean;
  segmentos: SegmentoMc7[];
}
export interface ProgramaLeido { id: number; nombre: string; bloques: BloqueLeido[]; otros: string[]; ilegibles: string[] }

export interface ProgramaImportado {
  /** Clave única dentro de la importación */
  clave: string;
  nombre: string;
  programa: Programa;
  bloques: { nombre: string; lenguaje: string; titulo: string; omitido?: boolean }[];
  instrucciones: number;
  vacio: boolean;
  avisos: string[];
  /** Errores de compilación en la app (los primeros) y cuántos hay */
  errores: string[];
  nErrores: number;
}
export interface ResultadoImportacion { nombre: string; programas: ProgramaImportado[] }

const CODIGO: Record<number, 'OB' | 'FC' | 'FB'> = { 8: 'OB', 12: 'FC', 14: 'FB' };
const SUB_COMENTARIOS: Record<number, number> = { 8: 17, 12: 19, 14: 18 };
const SUB_INTERFAZ: Record<number, number> = { 8: 3, 12: 5, 14: 4 };
const OTROS: Record<number, string> = { 10: 'DB', 27: 'VAT' };
const LENGUAJES: Record<number, string> = { 1: 'AWL', 2: 'KOP', 3: 'FUP' };
/** Tope de ficheros que se recorren (por si sueltan una carpeta enorme) */
export const MAX_ARCHIVOS = 20000;

type Indice = Map<string, ArchivoFuente>;

async function tabla(ind: Indice, ruta: string): Promise<TablaDbf | null> {
  const f = ind.get(ruta);
  if (!f) return null;
  const memo = ind.get(ruta.replace(/\.dbf$/, '.dbt'));
  return leerDbf(await f.leer(), memo ? await memo.leer() : undefined);
}

const vivas = (t: TablaDbf | null): FilaDbf[] => (t ? t.filas.filter((f) => !f.borrada) : []);

function tituloBloque(d: Uint8Array | null): { titulo: string; descripcion: string } {
  if (!d || d.length <= 3) return { titulo: '', descripcion: '' };
  const titulo = textoDe(d.subarray(3, Math.max(3, 3 + d[1] - 4))).replace(/\0/g, '').trim().replace(/^"(.*)"$/, '$1');
  const descripcion = textoDe(d.subarray(Math.min(d.length, d[1]), d.length - 1)).replace(/\0/g, '').replace(/\r\n?/g, '\n').trim();
  return { titulo, descripcion };
}

/** Lee los programas de un proyecto. `raiz`: carpeta del proyecto en el índice (en minúsculas, acabada en «/» o vacía). */
export async function leerProyecto(ind: Indice, raiz: string): Promise<ProgramaLeido[]> {
  const programas: ProgramaLeido[] = [];
  for (const p of vivas(await tabla(ind, `${raiz}hrs/s7resoff.dbf`))) {
    const id = numero(p.v.ID);
    if (!Number.isFinite(id)) continue;
    const prog: ProgramaLeido = { id, nombre: String(p.v.NAME ?? '').trim() || `#${id}`, bloques: [], otros: [], ilegibles: [] };
    programas.push(prog);
    const carpeta = `${raiz}ombstx/offline/${id.toString(16).padStart(8, '0')}/`;
    let sub: FilaDbf[], bau: FilaDbf[];
    try {
      sub = vivas(await tabla(ind, `${carpeta}subblk.dbf`));
      bau = vivas(await tabla(ind, `${carpeta}baustein.dbf`));
    } catch (e) {
      prog.ilegibles.push((e as Error).message);
      continue;
    }
    const porObjeto = new Map<number, FilaDbf[]>();
    for (const s of sub) {
      const o = numero(s.v.OBJECTID);
      if (!porObjeto.has(o)) porObjeto.set(o, []);
      porObjeto.get(o)!.push(s);
    }
    for (const b of bau) {
      const t = numero(b.v.TYP), n = numero(b.v.NUMMER);
      const tipo = CODIGO[t];
      if (!tipo) {
        if (OTROS[t]) prog.otros.push(`${OTROS[t]} ${n}`);
        continue;
      }
      try {
        const filas = porObjeto.get(numero(b.v.ID)) ?? [];
        const de = (st: number) => filas.find((f) => numero(f.v.SUBBLKTYP) === st);
        const cod = de(t), com = de(SUB_COMENTARIOS[t]), ifz = de(SUB_INTERFAZ[t]);
        const mc7 = bytes(cod?.v.MC5CODE);
        const interfaz = bytes(ifz?.v.MC5CODE);
        prog.bloques.push({
          tipo, numero: n,
          lenguaje: LENGUAJES[numero(cod?.v.BLKLANG)] ?? (cod ? String(numero(cod.v.BLKLANG)) : ''),
          ...tituloBloque(bytes(com?.v.SSBPART)),
          interfaz: interfaz ? textoDe(interfaz).replace(/\0/g, '').trim() : '',
          cabecera: Object.values(b.v).filter((x): x is string => typeof x === 'string').join(' '),
          sinCodigo: !mc7 || !mc7.length,
          segmentos: mc7 && mc7.length ? desensamblar(mc7, bytes(cod?.v.ADDINFO), bytes(com?.v.MC5CODE), bytes(com?.v.ADDINFO)) : [],
        });
      } catch (e) {
        prog.ilegibles.push(`${tipo} ${n}: ${(e as Error).message}`);
      }
    }
    const orden = { OB: 0, FC: 1, FB: 2 };
    prog.bloques.sort((x, y) => orden[x.tipo] - orden[y.tipo] || x.numero - y.numero);
  }
  return programas;
}

// ---- Conversión a la app

/**
 * ¿Es el FC 82 / FC 83 de la biblioteca estándar (RSET / SSET)? Entonces se usa el bloque de biblioteca de la app.
 * Pistas: no tiene código, su interfaz tiene S_BIT, se llama RSET/SSET, o el programa lo llama con dos parámetros.
 */
function esDeBiblioteca(b: BloqueLeido, llamadoConParametros: Set<string>): LibDef | undefined {
  if (b.tipo !== 'FC') return undefined;
  const def = libPorBloque(`FC${b.numero}`);
  if (!def) return undefined;
  const pistas = `${b.titulo} ${b.descripcion} ${b.interfaz} ${b.cabecera}`;
  return b.sinCodigo || llamadoConParametros.has(def.bloque) || /\bS_BIT\b/i.test(pistas) || new RegExp(`\\b${def.id}\\b`, 'i').test(pistas) ? def : undefined;
}

/** Bloques a los que el programa llama con tantos parámetros como su bloque de biblioteca (FC82 con S_BIT y N) */
function llamadasDeBiblioteca(p: ProgramaLeido): Set<string> {
  const out = new Set<string>();
  for (const b of p.bloques) for (const s of b.segmentos) for (const f of s.filas) {
    const def = f.op === 'UC' && f.params ? libPorBloque(f.operando.replace(' ', '')) : undefined;
    if (def && f.params!.length === def.params.length) out.add(def.bloque);
  }
  return out;
}

/** Operando que corresponde a un puntero directo de un parámetro, según su tipo */
function operandoDirecto(v: number, tipo: 'POINTER' | 'INT'): string | null {
  const p = puntero(v);
  if (!['E', 'A', 'M'].includes(p.area)) return null;
  if (tipo === 'POINTER') return `P#${p.area} ${p.byte}.${p.bit}`;
  return p.bit === 0 ? `${p.area}W ${p.byte}` : null;
}

/**
 * Parámetros de una llamada a un bloque de biblioteca. Las constantes y los punteros los deja el compilador en los
 * datos locales del bloque que llama (`L 8` / `T LW 22`) y el parámetro apunta ahí (P#V 22.0). Si se encuentran
 * todos, devuelve sus valores y las filas de preparación que sobran; si no, null.
 */
function parametrosBiblioteca(filas: InstrMc7[], iLlamada: number, def: LibDef, params: number[]): { valores: string[]; usadas: Set<number> } | null {
  if (params.length !== def.params.length) return null;
  const usadas = new Set<number>();
  const cargaAntesDe = (op: string): { i: number; valor: string } | null => {
    for (let i = iLlamada - 1; i > 0; i--) {
      const f = filas[i];
      if (f.op === 'UC' || f.op === 'CC' || f.op === 'CALL') break; // la preparación de otra llamada
      if (f.op === 'T' && f.operando === op && filas[i - 1].op === 'L' && !usadas.has(i) && !f.meta && !filas[i - 1].meta) return { i, valor: filas[i - 1].operando };
    }
    return null;
  };
  const valores: string[] = [];
  for (let k = 0; k < params.length; k++) {
    const tipo = def.params[k].tipo;
    const p = puntero(params[k]);
    if (p.area !== 'V') {
      const d = operandoDirecto(params[k], tipo);
      if (!d) return null;
      valores.push(d);
      continue;
    }
    if (tipo === 'INT') {
      const c = cargaAntesDe(`LW ${p.byte}`);
      if (!c) return null;
      usadas.add(c.i).add(c.i - 1);
      valores.push(c.valor);
    } else {
      // POINTER: número de DB (palabra) y puntero de área (doble palabra)
      const db = cargaAntesDe(`LW ${p.byte}`);
      const dir = cargaAntesDe(`LD ${p.byte + 2}`);
      if (!db || !dir || !/^(0|W#16#0+|B#16#0+)$/.test(db.valor) || !dir.valor.startsWith('P#')) return null;
      usadas.add(db.i).add(db.i - 1).add(dir.i).add(dir.i - 1);
      valores.push(dir.valor);
    }
  }
  return { valores, usadas };
}

interface Contexto { avisos: Set<string>; desconocidas: number; bloque: string; metas: Map<string, string> }

/** Texto AWL de un segmento */
function lineasSegmento(seg: SegmentoMc7, ctx: Contexto): { texto: string; instrucciones: number } {
  // BLD: instrucciones de visualización del editor, que no hacen nada (si son destino de un salto, quedan como NOP 0)
  const filas = seg.filas.filter((f) => f.op !== 'BLD' || f.meta).map((f) => (f.op === 'BLD' ? { ...f, op: 'NOP', operando: '0' } : f));
  const quitar = new Set<number>();
  const llamadas = new Map<number, string[]>();
  filas.forEach((f, i) => {
    if (f.op !== 'UC' || !/^FC \d+$/.test(f.operando)) return;
    if (!f.params?.length) { llamadas.set(i, [fmtAwl(f.meta, 'CALL', f.operando)]); return; }
    const def = libPorBloque(f.operando.replace(' ', ''));
    const r = def ? parametrosBiblioteca(filas, i, def, f.params) : null;
    if (def && r) {
      r.usadas.forEach((u) => quitar.add(u));
      const ancho = Math.max(...def.params.map((p) => p.nombre.length));
      llamadas.set(i, [fmtAwl(f.meta, 'CALL', f.operando), ...def.params.map((p, k) => `        ${p.nombre.padEnd(ancho)} := ${r.valores[k]}`)]);
    } else {
      ctx.avisos.add(T.importar.aviso.parametros(f.operando));
      llamadas.set(i, [fmtAwl(f.meta, 'CALL', f.operando), ...f.params.map((v, k) => `        // ${T.importar.parametro(k + 1)}: ${textoPuntero(v)}`)]);
    }
  });
  const out: string[] = [];
  let instrucciones = 0;
  filas.forEach((f, i) => {
    if (quitar.has(i)) return;
    const meta = f.meta ? ctx.metas.get(f.meta) ?? f.meta : undefined;
    const com = f.comentario ? `   // ${f.comentario.replace(/\n/g, ' ')}` : '';
    if (!f.op) { out.push(`      // ${(f.comentario ?? '').replace(/\n/g, ' ')}`); return; }
    instrucciones++;
    if (f.desconocida) {
      ctx.desconocidas++;
      const aviso = `// ${T.importar.desconocida(f.operando)}`;
      out.push(meta ? `${fmtAwl(meta, 'NOP', '0')}   ${aviso}` : `      ${aviso}`);
      return;
    }
    const ll = llamadas.get(i);
    if (ll) {
      if (meta) ll[0] = fmtAwl(meta, 'CALL', f.operando);
      ll[ll.length - 1] += com;
      out.push(...ll);
      return;
    }
    const operando = f.salto !== undefined ? ctx.metas.get(f.operando) ?? f.operando : f.operando;
    out.push(fmtAwl(meta, f.op, operando) + com);
  });
  return { texto: out.join('\n'), instrucciones };
}

/** Las metas que empiezan por «_» están reservadas en la app (son las del KOP): se renombran */
function renombrarMetas(b: BloqueLeido): Map<string, string> {
  const todas = new Set<string>();
  for (const s of b.segmentos) for (const f of s.filas) if (f.meta) todas.add(f.meta.toUpperCase());
  const m = new Map<string, string>();
  let n = 1;
  for (const s of b.segmentos) for (const f of s.filas) {
    if (!f.meta?.startsWith('_') || m.has(f.meta)) continue;
    let nuevo: string;
    do nuevo = `M${String(n++).padStart(3, '0')}`; while (todas.has(nuevo));
    todas.add(nuevo);
    m.set(f.meta, nuevo);
  }
  return m;
}

/** Convierte un programa leído en un proyecto de la app y lo compila para saber si está listo para simular */
export function aPrograma(p: ProgramaLeido, nemotecnia: 'de' | 'en', clave: string, nombre = p.nombre): ProgramaImportado {
  const avisos = new Set<string>();
  const bloques: Bloque[] = [];
  const resumen: ProgramaImportado['bloques'] = [];
  let instrucciones = 0, desconocidas = 0;
  const conParametros = llamadasDeBiblioteca(p);
  for (const b of p.bloques) {
    const nb = `${b.tipo}${b.numero}`;
    const lib = esDeBiblioteca(b, conParametros);
    resumen.push({ nombre: nb, lenguaje: b.lenguaje, titulo: lib ? lib.id : b.titulo, omitido: b.tipo === 'FB' || undefined });
    if (b.tipo === 'FB') { avisos.add(T.importar.aviso.fb(b.numero)); continue; }
    if (lib) { bloques.push({ nombre: lib.bloque, segmentos: [], biblioteca: lib.id }); continue; }
    if (b.tipo === 'OB' && b.numero !== 1 && b.numero !== 100) avisos.add(T.importar.aviso.ob(nb));
    const ctx: Contexto = { avisos, desconocidas: 0, bloque: nb, metas: renombrarMetas(b) };
    const segmentos: Segmento[] = b.segmentos.map((s) => {
      const { texto, instrucciones: n } = lineasSegmento(s, ctx);
      instrucciones += n;
      return { lang: 'AWL', id: newSegId(), titulo: s.titulo || undefined, comentario: s.comentario || undefined, awl: nemotecnia === 'en' ? translateAwl(texto, 'en') : texto };
    });
    desconocidas += ctx.desconocidas;
    // un bloque sin instrucciones (solo el BE del final) se queda con un segmento vacío
    if (!segmentos.length) segmentos.push({ lang: 'AWL', id: newSegId(), awl: '' });
    bloques.push({ nombre: nb, comentario: b.titulo || undefined, segmentos });
  }
  if (desconocidas) avisos.add(T.importar.aviso.desconocidas(desconocidas));
  if (p.otros.length) avisos.add(T.importar.aviso.otros(p.otros.join(', ')));
  for (const x of p.ilegibles) avisos.add(T.importar.aviso.ilegible(x));
  if (!bloques.some((b) => b.nombre === 'OB1')) {
    bloques.unshift({ nombre: 'OB1', segmentos: [{ lang: 'AWL', id: newSegId(), awl: '' }] });
    if (p.bloques.length) avisos.add(T.importar.aviso.sinOb1);
  }
  const orden = (n: string) => (n === 'OB1' ? 0 : n.startsWith('OB') ? 1 : 2);
  bloques.sort((x, y) => orden(x.nombre) - orden(y.nombre) || parseInt(x.nombre.slice(2), 10) - parseInt(y.nombre.slice(2), 10));
  const programa = conBibliotecaUsada({ nemotecnia, simbolos: [], bloques });
  const c = compileProgram(programa);
  const vacio = instrucciones === 0 && bloques.every((b) => b.biblioteca || b.nombre === 'OB1');
  return {
    clave, nombre, programa, bloques: resumen, instrucciones, vacio, avisos: [...avisos],
    errores: vacio ? [] : c.errors.slice(0, 5).map((e) => e.full), nErrores: vacio ? 0 : c.errors.length,
  };
}

// ---- Entrada: lo que suelta el usuario

const s7resoff = /(^|\/)hrs\/s7resoff\.dbf$/;

async function expandirZips(archivos: ArchivoFuente[], nivel: number): Promise<ArchivoFuente[]> {
  const out: ArchivoFuente[] = [];
  for (const a of archivos) {
    if (!/\.zip$/i.test(a.ruta)) { out.push(a); continue; }
    const datos = await a.leer();
    if (!esZip(datos)) {
      if (nivel === 0 && archivos.length === 1) throw new ErrorImportacion('zip-no-valido');
      continue;
    }
    let entradas;
    try { entradas = leerZip(datos); } catch { throw new ErrorImportacion('zip-no-valido'); }
    const dentro = entradas.map((e) => ({ ruta: `${a.ruta}/${e.ruta}`, tam: e.tam, leer: e.leer }));
    out.push(...(nivel < 1 ? await expandirZips(dentro, nivel + 1) : dentro));
  }
  return out;
}

const indice = (archivos: ArchivoFuente[]): Indice => new Map(archivos.map((a) => [a.ruta.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase(), a]));
const raicesDe = (ind: Indice) => [...ind.keys()].filter((k) => s7resoff.test(k)).map((k) => k.replace(/hrs\/s7resoff\.dbf$/, '')).sort();

/** Nombre del proyecto: el de su archivo .s7p o, si no, el de su carpeta */
function nombreProyecto(ind: Indice, raiz: string, porDefecto: string): string {
  for (const [k, a] of ind) {
    if (k.startsWith(raiz) && /\.s7p$/.test(k) && !k.slice(raiz.length).includes('/')) return a.ruta.split('/').pop()!.replace(/\.s7p$/i, '');
  }
  const partes = raiz.replace(/\/$/, '').split('/').filter(Boolean);
  if (!partes.length) return porDefecto;
  // la carpeta tal cual la escribió el usuario (el índice va en minúsculas)
  const original = [...ind.entries()].find(([k]) => k.startsWith(raiz))?.[1].ruta.replace(/\\/g, '/').split('/');
  const ultima = partes[partes.length - 1];
  return original?.find((x) => x.toLowerCase() === ultima)?.replace(/\.zip$/i, '') ?? ultima;
}

/**
 * Lee lo que ha soltado el usuario (la carpeta de un proyecto, varias, o un .zip) y devuelve sus programas
 * convertidos a proyectos de la app. Lanza ErrorImportacion si no hay ningún proyecto.
 */
export async function importarProyectoClase(archivos: ArchivoFuente[], o: { nemotecnia: 'de' | 'en'; nombre?: string }): Promise<ResultadoImportacion> {
  if (archivos.length > MAX_ARCHIVOS) throw new ErrorImportacion('demasiados');
  let ind = indice(archivos);
  let raices = raicesDe(ind);
  if (!raices.length && archivos.some((a) => /\.zip$/i.test(a.ruta))) {
    try {
      ind = indice(await expandirZips(archivos, 0));
    } catch (e) {
      if (e instanceof ErrorImportacion) throw e;
      if (e instanceof ErrorZip) throw new ErrorImportacion(e.motivo === 'cifrado' ? 'zip-cifrado' : 'zip-no-valido');
      throw e;
    }
    raices = raicesDe(ind);
  }
  if (!raices.length) throw new ErrorImportacion(archivos.some((a) => /\.s7p$/i.test(a.ruta)) && archivos.length < 4 ? 'solo-s7p' : 'sin-proyecto');
  const porDefecto = o.nombre ?? T.importar.carpetaPorDefecto;
  const varios = raices.length > 1;
  const programas: ProgramaImportado[] = [];
  try {
    for (const r of raices) {
      const proyecto = nombreProyecto(ind, r, porDefecto);
      for (const p of await leerProyecto(ind, r)) {
        programas.push(aPrograma(p, o.nemotecnia, `${r}#${p.id}`, varios ? `${proyecto} - ${p.nombre}` : p.nombre));
      }
    }
  } catch (e) {
    if (e instanceof ErrorZip) throw new ErrorImportacion(e.motivo === 'cifrado' ? 'zip-cifrado' : 'zip-no-valido');
    throw e;
  }
  if (!programas.length) throw new ErrorImportacion('sin-programas');
  programas.sort((a, b) => a.nombre.localeCompare(b.nombre, undefined, { numeric: true, sensitivity: 'base' }));
  return { nombre: varios ? porDefecto : nombreProyecto(ind, raices[0], porDefecto), programas };
}
