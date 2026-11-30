// Ficheros que suelta o elige el usuario, como ArchivoFuente (ruta relativa + lectura bajo demanda).
// Una carpeta arrastrada llega como entrada del sistema de ficheros (webkitGetAsEntry) y se recorre aquí, en la
// página: no hace falta Node ni el proceso principal, y solo se leen los ficheros que hacen falta.
import { MAX_ARCHIVOS, type ArchivoFuente } from '../../core/importar/proyecto';

const deFichero = (f: File, ruta: string): ArchivoFuente => ({ ruta, tam: f.size, leer: async () => new Uint8Array(await f.arrayBuffer()) });

function leerTodas(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const lector = dir.createReader();
  const todas: FileSystemEntry[] = [];
  return new Promise((ok, mal) => {
    // readEntries devuelve los hijos por tandas: hay que llamarlo hasta que no devuelva nada
    const tanda = () => lector.readEntries((e) => {
      if (!e.length) return ok(todas);
      todas.push(...e);
      if (todas.length > MAX_ARCHIVOS) return ok(todas);
      tanda();
    }, mal);
    tanda();
  });
}

const ficheroDe = (e: FileSystemFileEntry) => new Promise<File>((ok, mal) => e.file(ok, mal));

/** Recorre las entradas arrastradas (carpetas y ficheros). Para en MAX_ARCHIVOS + 1 para no colgarse con una carpeta enorme. */
export async function archivosDeEntradas(entradas: FileSystemEntry[]): Promise<ArchivoFuente[]> {
  const out: ArchivoFuente[] = [];
  const recorrer = async (e: FileSystemEntry, prefijo: string, nivel: number): Promise<void> => {
    if (out.length > MAX_ARCHIVOS) return;
    if (e.isFile) {
      const ruta = prefijo + e.name;
      const entrada = e as FileSystemFileEntry;
      let f: File | null = null;
      out.push({ ruta, leer: async () => new Uint8Array(await (f ??= await ficheroDe(entrada)).arrayBuffer()) });
    } else if (e.isDirectory && nivel < 16) {
      for (const h of await leerTodas(e as FileSystemDirectoryEntry)) await recorrer(h, `${prefijo}${e.name}/`, nivel + 1);
    }
  };
  for (const e of entradas) await recorrer(e, '', 0);
  return out;
}

/** Ficheros de un <input type="file"> (con webkitdirectory traen su ruta relativa) */
export function archivosDeInput(files: FileList | File[]): ArchivoFuente[] {
  return Array.from(files, (f) => deFichero(f, (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name));
}

/**
 * Entradas de lo que se suelta. Hay que llamarla dentro del propio evento `drop` (después, el navegador ya no deja
 * leer `dataTransfer`); devuelve una función que hace el recorrido.
 */
export function capturarSoltado(dt: DataTransfer): () => Promise<ArchivoFuente[]> {
  const entradas = Array.from(dt.items ?? [])
    .filter((i) => i.kind === 'file')
    .map((i) => i.webkitGetAsEntry?.() ?? null)
    .filter((e): e is FileSystemEntry => !!e);
  const sueltos = Array.from(dt.files ?? []);
  if (entradas.length) return () => archivosDeEntradas(entradas);
  return async () => archivosDeInput(sueltos);
}
