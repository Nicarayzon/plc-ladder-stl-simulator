// Lector mínimo de .zip (sin dependencias): lista los ficheros y los descomprime cuando se piden.
// Admite ficheros guardados tal cual (método 0) y comprimidos con deflate (método 8), que es lo que usan los
// compresores habituales. Para descomprimir usa DecompressionStream, que tienen la página de la app y Node.

export interface EntradaZip { ruta: string; tam: number; leer: () => Promise<Uint8Array> }

export class ErrorZip extends Error {
  constructor(public motivo: 'no-valido' | 'cifrado' | 'metodo') { super(motivo); }
}

const u16 = (b: Uint8Array, p: number) => b[p] | (b[p + 1] << 8);
const u32 = (b: Uint8Array, p: number) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;

async function inflar(d: Uint8Array): Promise<Uint8Array> {
  const flujo = new Blob([d as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

/** Nombres con el bit 11 en UTF-8; los demás, en la página de códigos de MS-DOS (aquí, como latin1) */
function nombre(b: Uint8Array, utf8: boolean): string {
  if (utf8) return new TextDecoder().decode(b);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

/** ¿Empieza como un .zip? */
export const esZip = (d: Uint8Array) => d.length >= 4 && d[0] === 0x50 && d[1] === 0x4b && (d[2] === 3 || d[2] === 5) && (d[3] === 4 || d[3] === 6);

/** Lee el directorio central del .zip. Las carpetas no salen; las rutas van con «/». */
export function leerZip(d: Uint8Array): EntradaZip[] {
  // fin del directorio central: 50 4B 05 06, en los últimos 64 KB (puede llevar un comentario detrás)
  let fin = -1;
  for (let i = d.length - 22; i >= Math.max(0, d.length - 65557); i--) {
    if (d[i] === 0x50 && d[i + 1] === 0x4b && d[i + 2] === 0x05 && d[i + 3] === 0x06) { fin = i; break; }
  }
  if (fin < 0) throw new ErrorZip('no-valido');
  const total = u16(d, fin + 10);
  let p = u32(d, fin + 16);
  const out: EntradaZip[] = [];
  for (let i = 0; i < total; i++) {
    if (p + 46 > d.length || u32(d, p) !== 0x02014b50) throw new ErrorZip('no-valido');
    const flags = u16(d, p + 8), metodo = u16(d, p + 10);
    const comp = u32(d, p + 20), tam = u32(d, p + 24);
    const ln = u16(d, p + 28), le = u16(d, p + 30), lc = u16(d, p + 32);
    const local = u32(d, p + 42);
    const ruta = nombre(d.subarray(p + 46, p + 46 + ln), (flags & 0x800) !== 0).replace(/\\/g, '/');
    p += 46 + ln + le + lc;
    if (ruta.endsWith('/')) continue;
    out.push({
      ruta, tam,
      leer: async () => {
        if (flags & 1) throw new ErrorZip('cifrado');
        if (local + 30 > d.length || u32(d, local) !== 0x04034b50) throw new ErrorZip('no-valido');
        const ini = local + 30 + u16(d, local + 26) + u16(d, local + 28);
        const datos = d.subarray(ini, ini + comp);
        if (metodo === 0) return datos;
        if (metodo === 8) return inflar(datos);
        throw new ErrorZip('metodo');
      },
    });
  }
  return out;
}
