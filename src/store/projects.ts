import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Programa } from '../core/program';
import { emptyProgram, migrarHw, migrarHwCargado } from '../core/program';
import { emptyWbState, migrarVat, type WbState } from '../ui/workbench/types';
import { demoAntiguo } from './legacyDemo';
import { T } from '../i18n';

const DEMO_NOMBRE = 'Ejemplo: marcha y paro';
const DEMO_SIMBOLOS = ['Marcha', 'Paro', 'Motor', 'Piloto'];

/** Migración v1 → v2: quita el programa de ejemplo (Marcha/Paro/Motor/Piloto) de versiones anteriores. */
export function quitarDemo(st: { proyectos: Proyecto[]; actual: string | null }) {
  const demo = JSON.stringify(demoAntiguo());
  const proyectos: Proyecto[] = [];
  for (const p of st.proyectos ?? []) {
    if (JSON.stringify(p.programa) === demo) continue; // el ejemplo sin tocar: se borra
    if (p.nombre === DEMO_NOMBRE) {
      // el alumno lo usó para su código: se conserva, sin los símbolos de ejemplo que ya no use
      const texto = JSON.stringify(p.programa.bloques);
      const simbolos = p.programa.simbolos.filter((x) => !(DEMO_SIMBOLOS.includes(x.nombre) && !texto.includes(`\\"${x.nombre}\\"`) && !texto.includes(`"${x.nombre}"`)));
      const inputs = (p.wb?.inputs ?? []).filter(([k, t]) => !((k === 'E0.0' && t === 'NA') || (k === 'E0.1' && t === 'NC')));
      proyectos.push({ ...p, nombre: 'Programa 1', programa: { ...p.programa, simbolos }, wb: { ...(p.wb ?? emptyWbState()), inputs } });
      continue;
    }
    proyectos.push(p);
  }
  const actual = proyectos.some((p) => p.id === st.actual) ? st.actual : proyectos[0]?.id ?? null;
  return { ...st, proyectos, actual };
}

/**
 * Migraciones de los proyectos guardados: v2 quita el ejemplo antiguo, v3 pasa la pestaña «Variables» a la VAT_1,
 * v4 renombra la CPU del hardware, v5 da por cargado en la CPU el hardware guardado (antes no había que cargarlo),
 * v6 mete todos los proyectos en carpetas («carpetas madre»): los que estaban sueltos pasan a «Mis proyectos», y
 * v7 pasa el hardware a la carpeta madre (ver hardwareEnCarpetas).
 */
export function migrarProyectos(st: EstadoGuardado, version: number): EstadoGuardado {
  let r = version < 2 ? quitarDemo(st) : st;
  if (version < 3) r = { ...r, proyectos: (r.proyectos ?? []).map((p) => ({ ...p, wb: migrarVat(p.wb ?? emptyWbState()) })) };
  if (version < 4) r = { ...r, proyectos: (r.proyectos ?? []).map((p) => (p.programa ? { ...p, programa: migrarHw(p.programa) } : p)) };
  if (version < 5) r = { ...r, proyectos: (r.proyectos ?? []).map((p) => (p.programa ? { ...p, programa: migrarHwCargado(p.programa) } : p)) };
  if (version < 6) r = enCarpetas(r);
  if (version < 7) r = hardwareEnCarpetas(r);
  return r;
}

export interface Proyecto {
  id: string;
  nombre: string;
  programa: Programa;
  wb: WbState;
  actualizado: number;
  /** Carpeta madre del explorador que lo contiene. Desde la v6 todos tienen una (ver enCarpetas). */
  carpeta?: string;
}

/** Hardware de una carpeta madre: el guardado y el cargado en la CPU (los mismos campos que en Programa) */
export type HwCarpeta = Pick<Programa, 'hw' | 'hwCargado'>;

/** Lo que se guarda en el localStorage */
export interface EstadoGuardado { proyectos: Proyecto[]; actual: string | null; carpetas?: string[]; hardware?: Record<string, HwCarpeta> }

/** El programa con el hardware de su carpeta (o sin hardware, si la carpeta no tiene) */
export function conHwDe(programa: Programa, hw: HwCarpeta | undefined): Programa {
  const { hw: _a, hwCargado: _b, ...resto } = programa;
  return { ...resto, ...(hw?.hw ? { hw: hw.hw } : {}), ...(hw?.hwCargado ? { hwCargado: hw.hwCargado } : {}) };
}
const tieneHw = (h: HwCarpeta | undefined) => !!(h?.hw || h?.hwCargado);
const hwDePrograma = (p: Programa): HwCarpeta => ({ ...(p.hw ? { hw: p.hw } : {}), ...(p.hwCargado ? { hwCargado: p.hwCargado } : {}) });

/**
 * v7: el hardware es de la carpeta madre (como en el entorno de clase, se configura una vez para todos sus
 * proyectos). Cada carpeta se queda con el del proyecto que se cambió más tarde de los que tienen hardware, y todos
 * sus proyectos pasan a llevar ese (los proyectos guardan una copia, que es la que usa la CPU).
 */
export function hardwareEnCarpetas<S extends EstadoGuardado>(st: S): S & { hardware: Record<string, HwCarpeta> } {
  const hardware: Record<string, HwCarpeta> = { ...(st.hardware ?? {}) };
  const proyectos = st.proyectos ?? [];
  for (const c of new Set(proyectos.map((p) => p.carpeta).filter((x): x is string => !!x))) {
    if (tieneHw(hardware[c])) continue;
    const conHw = proyectos.filter((p) => p.carpeta === c && tieneHw(hwDePrograma(p.programa))).sort((a, b) => b.actualizado - a.actualizado)[0];
    if (conHw) hardware[c] = hwDePrograma(conHw.programa);
  }
  return {
    ...st,
    hardware,
    proyectos: proyectos.map((p) => (p.carpeta && (tieneHw(hardware[p.carpeta]) || tieneHw(hwDePrograma(p.programa))) ? { ...p, programa: conHwDe(p.programa, hardware[p.carpeta]) } : p)),
  };
}

/** `base`, o «base (2)», «base (3)»… si ya está en `usados` (sin distinguir mayúsculas) */
export function nombreLibreEn(base: string, usados: Iterable<string>): string {
  const u = new Set([...usados].map((x) => x.trim().toLowerCase()));
  if (!u.has(base.trim().toLowerCase())) return base;
  for (let i = 2; ; i++) if (!u.has(`${base} (${i})`.toLowerCase())) return `${base} (${i})`;
}

/**
 * Todos los proyectos dentro de una carpeta y todas las carpetas en la lista (que da su orden y guarda también las
 * vacías). Los proyectos sueltos (de antes de la v6, o de una copia de seguridad antigua) van a «Mis proyectos»,
 * delante de las demás; si dentro chocan dos nombres, el que llega se queda con «nombre (2)».
 */
export function enCarpetas<S extends EstadoGuardado>(st: S): S {
  const proyectos = st.proyectos ?? [];
  const carpetas = [...(st.carpetas ?? [])];
  for (const p of proyectos) if (p.carpeta && !carpetas.includes(p.carpeta)) carpetas.push(p.carpeta);
  if (!proyectos.some((p) => !p.carpeta)) return { ...st, proyectos, carpetas };
  const madre = T.libre.carpetaPorDefecto;
  if (!carpetas.includes(madre)) carpetas.unshift(madre);
  const usados = proyectos.filter((p) => p.carpeta === madre).map((p) => p.nombre);
  return {
    ...st,
    carpetas,
    proyectos: proyectos.map((p) => {
      if (p.carpeta) return p;
      const nombre = nombreLibreEn(p.nombre, usados);
      usados.push(nombre);
      return { ...p, nombre, carpeta: madre };
    }),
  };
}

interface ProjectsState extends EstadoGuardado {
  /** Carpetas madre, en el orden del explorador (también las vacías) */
  carpetas: string[];
  /** Hardware de cada carpeta madre (lo comparten todos sus proyectos, que llevan una copia en su programa) */
  hardware: Record<string, HwCarpeta>;
  /** Cambia el hardware de una carpeta y el de todos sus proyectos (se guarda o se carga desde cualquiera de ellos) */
  fijarHwCarpeta: (carpeta: string, hw: HwCarpeta) => void;
  /** Mueve un proyecto a otra carpeta (con otro nombre si allí ya hay uno igual): pasa a llevar el hardware de esa carpeta */
  mover: (id: string, carpeta: string, nombre: string) => void;
  /**
   * Proyecto nuevo, en `carpeta` o, si no se dice, en la del proyecto abierto (o en la primera, o en «Mis proyectos»).
   * Lo abre y devuelve su id.
   */
  crear: (nombre: string, programa?: Programa, wb?: WbState, carpeta?: string) => string;
  /** Varios proyectos de una vez (importación), en una carpeta. Abre el primero y devuelve los ids. */
  crearVarios: (lista: { nombre: string; programa: Programa; wb?: WbState }[], carpeta: string) => string[];
  actualizar: (id: string, p: Partial<Proyecto>) => void;
  borrar: (id: string) => void;
  setActual: (id: string) => void;
  /** Carpeta madre nueva (vacía), al final de la lista */
  crearCarpeta: (nombre: string) => void;
  renombrarCarpeta: (de: string, a: string) => void;
  /** Borra la carpeta con todos sus proyectos */
  borrarCarpeta: (nombre: string) => void;
  /** Mete en carpetas lo que haya llegado suelto (copia de seguridad antigua) y pone a cada proyecto el hardware de su carpeta */
  normalizar: () => void;
}

const nid = () => `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
const conCarpeta = (carpetas: string[], c: string) => (carpetas.includes(c) ? carpetas : [...carpetas, c]);

export const useProjects = create<ProjectsState>()(
  persist(
    (set, get) => ({
      proyectos: [],
      actual: null,
      carpetas: [],
      hardware: {},
      crear: (nombre, programa, wb, carpeta) => {
        const st = get();
        const destino = carpeta ?? st.proyectos.find((p) => p.id === st.actual)?.carpeta ?? st.carpetas[0] ?? T.libre.carpetaPorDefecto;
        const id = nid();
        const prog = programa ?? emptyProgram();
        // el proyecto lleva el hardware de su carpeta; si la carpeta aún no tiene y el proyecto trae uno (un .json
        // importado, un duplicado…), ese pasa a ser el de la carpeta
        let hardware = st.hardware;
        if (!tieneHw(hardware[destino]) && tieneHw(hwDePrograma(prog))) hardware = { ...hardware, [destino]: hwDePrograma(prog) };
        const p: Proyecto = { id, nombre, programa: conHwDe(prog, hardware[destino]), wb: wb ?? emptyWbState(), actualizado: Date.now(), carpeta: destino };
        const otros = hardware === st.hardware ? st.proyectos : st.proyectos.map((x) => (x.carpeta === destino ? { ...x, programa: conHwDe(x.programa, hardware[destino]) } : x));
        set({ proyectos: [...otros, p], actual: id, carpetas: conCarpeta(st.carpetas, destino), hardware });
        return id;
      },
      crearVarios: (lista, carpeta) => {
        const ahora = Date.now();
        const hw = get().hardware[carpeta];
        const nuevos: Proyecto[] = lista.map((x, i) => ({ id: `${nid()}${i.toString(36)}`, nombre: x.nombre, programa: conHwDe(x.programa, hw), wb: x.wb ?? emptyWbState(), actualizado: ahora, carpeta }));
        set({ carpetas: conCarpeta(get().carpetas, carpeta) });
        if (!nuevos.length) return [];
        set({ proyectos: [...get().proyectos, ...nuevos], actual: nuevos[0].id });
        return nuevos.map((p) => p.id);
      },
      actualizar: (id, patch) => set({ proyectos: get().proyectos.map((p) => (p.id === id ? { ...p, ...patch, actualizado: Date.now() } : p)) }),
      borrar: (id) => {
        const rest = get().proyectos.filter((p) => p.id !== id);
        set({ proyectos: rest, actual: get().actual === id ? rest[0]?.id ?? null : get().actual });
      },
      setActual: (id) => set({ actual: id }),
      fijarHwCarpeta: (carpeta, hw) => {
        const limpio = hwDePrograma(hw as Programa);
        const hardware = { ...get().hardware };
        if (tieneHw(limpio)) hardware[carpeta] = limpio; else delete hardware[carpeta];
        set({ hardware, proyectos: get().proyectos.map((p) => (p.carpeta === carpeta ? { ...p, programa: conHwDe(p.programa, hardware[carpeta]) } : p)) });
      },
      mover: (id, carpeta, nombre) => set({
        carpetas: conCarpeta(get().carpetas, carpeta),
        proyectos: get().proyectos.map((p) => (p.id === id ? { ...p, carpeta, nombre, programa: conHwDe(p.programa, get().hardware[carpeta]), actualizado: Date.now() } : p)),
      }),
      crearCarpeta: (nombre) => set({ carpetas: conCarpeta(get().carpetas, nombre) }),
      renombrarCarpeta: (de, a) => {
        const { [de]: hw, ...resto } = get().hardware;
        set({
          carpetas: get().carpetas.map((c) => (c === de ? a : c)),
          proyectos: get().proyectos.map((p) => (p.carpeta === de ? { ...p, carpeta: a } : p)),
          hardware: hw ? { ...resto, [a]: hw } : resto,
        });
      },
      borrarCarpeta: (nombre) => {
        const rest = get().proyectos.filter((p) => p.carpeta !== nombre);
        const actual = get().actual;
        const { [nombre]: _, ...hardware } = get().hardware;
        set({ carpetas: get().carpetas.filter((c) => c !== nombre), proyectos: rest, actual: rest.some((p) => p.id === actual) ? actual : rest[0]?.id ?? null, hardware });
      },
      normalizar: () => {
        const { proyectos, actual, carpetas, hardware } = get();
        set(hardwareEnCarpetas(enCarpetas({ proyectos, actual, carpetas, hardware })));
      },
    }),
    { name: 'automatizacion.v1.projects', version: 7, migrate: (st, v) => migrarProyectos(st as EstadoGuardado, v) as unknown as ProjectsState },
  ),
);
