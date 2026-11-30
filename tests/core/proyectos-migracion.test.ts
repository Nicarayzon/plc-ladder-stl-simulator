import { describe, expect, it } from 'vitest';
import { conHwDe, enCarpetas, hardwareEnCarpetas, migrarProyectos, quitarDemo } from '../../src/store/projects';
import { clockByteGuardado, clockByteOf, hwSinCargar, migrarHw, type HwEstacion, type Programa } from '../../src/core/program';
import { demoAntiguo } from '../../src/store/legacyDemo';
import { emptyWbState } from '../../src/ui/workbench/types';

const wbDemo = { vat: [], signals: [], inputs: [['E0.0', 'NA'], ['E0.1', 'NC']] as [string, 'NA' | 'NC'][] };

describe('migración: quitar el programa de ejemplo antiguo', () => {
  it('borra el ejemplo si no se tocó y conserva los programas del alumno', () => {
    const mio = { id: 'b', nombre: 'Cintas', programa: { nemotecnia: 'de' as const, simbolos: [], bloques: [{ nombre: 'OB1', segmentos: [{ lang: 'AWL' as const, id: 'x', awl: 'U E 124.0\n= A 124.0' }] }] }, wb: emptyWbState(), actualizado: 1 };
    const r = quitarDemo({ proyectos: [{ id: 'a', nombre: 'Ejemplo: marcha y paro', programa: demoAntiguo(), wb: wbDemo, actualizado: 1 }, mio], actual: 'a' });
    expect(r.proyectos.map((p) => p.nombre)).toEqual(['Cintas']);
    expect(r.actual).toBe('b');
  });
  it('si el alumno escribió en el ejemplo, lo conserva sin los símbolos de ejemplo que no usa', () => {
    const p = demoAntiguo();
    p.bloques[0].segmentos = [{ lang: 'AWL', id: 'x', awl: 'U E 124.0\n= "Motor"' }];
    const r = quitarDemo({ proyectos: [{ id: 'a', nombre: 'Ejemplo: marcha y paro', programa: p, wb: wbDemo, actualizado: 1 }], actual: 'a' });
    expect(r.proyectos.length).toBe(1);
    expect(r.proyectos[0].nombre).toBe('Programa 1');
    expect(r.proyectos[0].programa.simbolos.map((s) => s.nombre)).toEqual(['Motor']);
    expect(r.proyectos[0].wb.inputs).toEqual([]);
  });
});

describe('migración: hardware guardado por versiones anteriores', () => {
  // hasta la 0.17.0 la CPU se guardaba con otro tipo y con el nombre automático «… 300(n)»
  const antigua = (nombre: string): HwEstacion => ({ id: 'h1', tipo: 'Antigua-300', nombre, marcaCiclo: { activa: true, byte: 10 } }) as unknown as HwEstacion;
  const programa = (est: HwEstacion[]): Programa => ({ nemotecnia: 'de', simbolos: [], bloques: [{ nombre: 'OB1', segmentos: [] }], hw: { estaciones: est } });

  it('la CPU pasa a tipo «CPU» y la marca de ciclo sigue activa en el mismo byte', () => {
    const p = programa([antigua('Antigua 300(1)')]);
    expect(clockByteGuardado(p)).toBeNull();
    const m = migrarHw(p);
    expect(m.hw!.estaciones[0]).toEqual({ id: 'h1', tipo: 'CPU', nombre: 'CPU(1)', marcaCiclo: { activa: true, byte: 10 } });
    expect(clockByteGuardado(m)).toBe(10);
  });
  it('conserva el nombre que puso el alumno y no toca lo ya migrado', () => {
    expect(migrarHw(programa([antigua('Banco de cintas')])).hw!.estaciones[0].nombre).toBe('Banco de cintas');
    const nuevo = programa([{ id: 'h2', tipo: 'CPU', nombre: 'CPU(1)', marcaCiclo: { activa: false, byte: 0 } }]);
    expect(migrarHw(nuevo)).toBe(nuevo);
    const sinHw: Programa = { nemotecnia: 'de', simbolos: [], bloques: [] };
    expect(migrarHw(sinHw)).toBe(sinHw);
  });
  it('los proyectos guardados con la versión 3 del almacén se migran al abrir la app', () => {
    const st = { proyectos: [{ id: 'a', nombre: 'Aviso', programa: programa([antigua('Antigua 300(1)')]), wb: emptyWbState(), actualizado: 1 }], actual: 'a' };
    const r = migrarProyectos(st, 3);
    expect(clockByteOf(r.proyectos[0].programa)).toBe(10);
    expect(r.proyectos[0].wb).toEqual(st.proyectos[0].wb);
  });
  it('versión 4 → 5: el hardware guardado (que antes se aplicaba solo) pasa a estar cargado en la CPU', () => {
    const cpu: HwEstacion = { id: 'h2', tipo: 'CPU', nombre: 'CPU(1)', marcaCiclo: { activa: true, byte: 100 } };
    const st = { proyectos: [{ id: 'a', nombre: 'Aviso', programa: programa([cpu]), wb: emptyWbState(), actualizado: 1 }], actual: 'a' };
    expect(clockByteOf(st.proyectos[0].programa)).toBeNull();
    const r = migrarProyectos(st, 4);
    expect(clockByteOf(r.proyectos[0].programa)).toBe(100);
    expect(hwSinCargar(r.proyectos[0].programa)).toBe(false);
    // un proyecto sin hardware se queda igual
    const sin = migrarProyectos({ proyectos: [{ id: 'b', nombre: 'B', programa: { nemotecnia: 'de', simbolos: [], bloques: [] }, wb: emptyWbState(), actualizado: 1 }], actual: 'b' }, 4);
    expect(sin.proyectos[0].programa.hwCargado).toBeUndefined();
  });
});

describe('migración v6: todos los proyectos dentro de una carpeta madre', () => {
  const proyecto = (id: string, nombre: string, carpeta?: string) => ({ id, nombre, programa: { nemotecnia: 'de' as const, simbolos: [], bloques: [] }, wb: emptyWbState(), actualizado: 1, ...(carpeta ? { carpeta } : {}) });

  it('los proyectos sueltos pasan a «Mis proyectos», delante de las carpetas que ya había, sin tocar su contenido', () => {
    const antes = { proyectos: [proyecto('a', 'Cintas'), proyecto('b', '1_PRUEBA_1', 'Automati'), proyecto('c', 'Semáforo')], actual: 'c' };
    const r = migrarProyectos(antes, 5);
    expect(r.carpetas).toEqual(['Mis proyectos', 'Automati']);
    expect(r.proyectos.map((p) => `${p.carpeta} / ${p.nombre}`)).toEqual(['Mis proyectos / Cintas', 'Automati / 1_PRUEBA_1', 'Mis proyectos / Semáforo']);
    expect(r.actual).toBe('c');
    expect(r.proyectos.map((p) => p.programa)).toEqual(antes.proyectos.map((p) => p.programa));
  });

  it('si ya hay una carpeta «Mis proyectos», se juntan; los nombres repetidos dentro reciben «(2)»', () => {
    const r = enCarpetas({ proyectos: [proyecto('a', 'Cintas', 'Mis proyectos'), proyecto('b', 'Cintas')], actual: 'a', carpetas: ['Otra', 'Mis proyectos'] });
    expect(r.carpetas).toEqual(['Otra', 'Mis proyectos']);
    expect(r.proyectos.map((p) => p.nombre)).toEqual(['Cintas', 'Cintas (2)']);
  });

  it('las carpetas vacías se conservan y las que faltan en la lista se añaden', () => {
    const r = enCarpetas({ proyectos: [proyecto('a', 'A', 'Clase')], actual: 'a', carpetas: ['Vacía'] });
    expect(r.carpetas).toEqual(['Vacía', 'Clase']);
    expect(r.proyectos[0].carpeta).toBe('Clase');
  });
});

describe('migración v7: el hardware es de la carpeta madre', () => {
  const cpu = (byte: number) => ({ estaciones: [{ id: 'cpu1', tipo: 'CPU' as const, nombre: 'CPU(1)', marcaCiclo: { activa: true, byte } }] });
  const proyecto = (id: string, carpeta: string, actualizado: number, byte?: number) => ({
    id, nombre: id, carpeta, actualizado, wb: emptyWbState(),
    programa: { nemotecnia: 'de' as const, simbolos: [], bloques: [], ...(byte !== undefined ? { hw: cpu(byte), hwCargado: cpu(byte) } : {}) },
  });
  const byteDe = (p: { programa: { hwCargado?: { estaciones: { marcaCiclo: { byte: number } }[] } } }) => p.programa.hwCargado?.estaciones[0].marcaCiclo.byte ?? null;

  it('cada carpeta se queda con el hardware del proyecto que se cambió más tarde, y todos sus proyectos lo llevan', () => {
    const r = hardwareEnCarpetas({ actual: 'a', carpetas: ['Clase', 'Otra'], proyectos: [proyecto('a', 'Clase', 5, 0), proyecto('b', 'Clase', 9, 100), proyecto('c', 'Clase', 7), proyecto('d', 'Otra', 1)] });
    expect(r.hardware).toEqual({ Clase: { hw: cpu(100), hwCargado: cpu(100) } });
    expect(r.proyectos.map(byteDe)).toEqual([100, 100, 100, null]);
  });

  it('desde la v5: primero a «Mis proyectos» y luego el hardware a la carpeta', () => {
    const r = migrarProyectos({ actual: 'a', proyectos: [proyecto('a', '', 1, 20), proyecto('b', '', 2)].map(({ carpeta: _, ...p }) => p) }, 5);
    expect(r.carpetas).toEqual(['Mis proyectos']);
    expect(Object.keys(r.hardware ?? {})).toEqual(['Mis proyectos']);
    expect(r.proyectos.map(byteDe)).toEqual([20, 20]);
  });

  it('conHwDe: el programa con el hardware de su carpeta, o sin hardware si la carpeta no tiene', () => {
    const p = proyecto('a', 'Clase', 1, 0).programa;
    expect(conHwDe(p, { hw: cpu(50) })).toEqual({ ...p, hw: cpu(50), hwCargado: undefined } as never);
    expect('hw' in conHwDe(p, undefined)).toBe(false);
    expect('hwCargado' in conHwDe(p, undefined)).toBe(false);
  });
});
