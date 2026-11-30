// Recorrido de una carpeta arrastrada (entradas del sistema de ficheros, que devuelven sus hijos por tandas)
import { describe, expect, it } from 'vitest';
import { archivosDeEntradas } from '../../src/ui/importar/archivos';
import { importarProyectoClase } from '../../src/core/importar/proyecto';
import { ficherosProyecto, proyectoDeEjemplo } from './gen/proyectoClase';

type Arbol = { [nombre: string]: Arbol | Uint8Array };

/** Entradas falsas con la misma forma que las de Chromium: readEntries da como mucho 2 hijos por llamada */
function entrada(nombre: string, nodo: Arbol | Uint8Array): FileSystemEntry {
  if (nodo instanceof Uint8Array) {
    return { name: nombre, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File([nodo as BlobPart], nombre)) } as unknown as FileSystemEntry;
  }
  const hijos = Object.entries(nodo).map(([n, h]) => entrada(n, h));
  return {
    name: nombre, isFile: false, isDirectory: true,
    createReader: () => {
      let i = 0;
      return { readEntries: (ok: (e: FileSystemEntry[]) => void) => { const t = hijos.slice(i, i + 2); i += 2; setTimeout(() => ok(t), 0); } };
    },
  } as unknown as FileSystemEntry;
}

function arbolDe(f: Record<string, Uint8Array>): Arbol {
  const raiz: Arbol = {};
  for (const [ruta, d] of Object.entries(f)) {
    const partes = ruta.split('/');
    let n = raiz;
    for (const p of partes.slice(0, -1)) n = (n[p] ??= {}) as Arbol;
    n[partes[partes.length - 1]] = d;
  }
  return raiz;
}

describe('carpeta arrastrada', () => {
  it('recorre todas las subcarpetas (aunque los hijos lleguen por tandas) y se importa', async () => {
    const arbol = arbolDe(ficherosProyecto(proyectoDeEjemplo(), 'Automati'));
    const archivos = await archivosDeEntradas([entrada('Automati', arbol.Automati as Arbol)]);
    expect(archivos.map((a) => a.ruta)).toContain('Automati/hrs/S7RESOFF.DBF');
    expect(archivos.map((a) => a.ruta)).toContain('Automati/ombstx/offline/00000005/SUBBLK.DBT');
    const r = await importarProyectoClase(archivos, { nemotecnia: 'de', nombre: 'Automati' });
    expect(r.programas).toHaveLength(5);
  });
});
