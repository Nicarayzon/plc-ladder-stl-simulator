// Importar los ejercicios de un proyecto de clase: tablas dBase, decodificador del MC7, .zip y conversión a
// proyectos de la app que se pueden simular.
import { describe, expect, it } from 'vitest';
import { leerDbf, numero } from '../../src/core/importar/dbf';
import { decodificar, desensamblar } from '../../src/core/importar/mc7';
import { leerZip } from '../../src/core/importar/zip';
import { ErrorImportacion, importarProyectoClase } from '../../src/core/importar/proyecto';
import { compileProgramStrict, type Programa } from '../../src/core/program';
import { CPU } from '../../src/core/cpu';
import { testRead, testWrite } from '../../src/core/testio';
import { OB1_RSET, comoFuentes, escribirDbf, ficherosProyecto, hexa, proyectoDeEjemplo, tablaSegmentos, zipDe } from './gen/proyectoClase';

/** Instrucciones decodificadas como «OP operando» */
const awl = (h: string) => decodificar(hexa(h)).map((i) => `${i.op} ${i.operando}`.trim());
const awlDe = (p: Programa, bloque: string) => {
  const b = p.bloques.find((x) => x.nombre === bloque)!;
  return b.segmentos.map((s) => (s.lang === 'AWL' ? s.awl : '')).join('\n---\n').split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).join('\n');
};

describe('tablas dBase', () => {
  for (const formato of ['iii', 'iv'] as const) {
    it(`lee campos de texto, números y memos (dBase ${formato.toUpperCase()}), y marca las filas borradas`, () => {
      const memo = Uint8Array.from([1, 2, 3, 0x1a, 4]);
      const { dbf, dbt } = escribirDbf([{ nombre: 'ID', tipo: 'N', largo: 6 }, { nombre: 'NAME', tipo: 'C', largo: 12 }, { nombre: 'CODE', tipo: 'M', largo: 10 }],
        [{ ID: 7, NAME: 'Ejercicio ñ', CODE: formato === 'iv' ? memo : memo.subarray(0, 3) }, { ID: 8, NAME: 'borrado', CODE: null }], { formato, borradas: [1] });
      const t = leerDbf(dbf, dbt);
      expect(t.campos.map((c) => `${c.nombre}:${c.tipo}`)).toEqual(['ID:N', 'NAME:C', 'CODE:M']);
      expect(numero(t.filas[0].v.ID)).toBe(7);
      expect(t.filas[0].v.NAME).toBe('Ejercicio ñ');
      expect([...(t.filas[0].v.CODE as Uint8Array)]).toEqual(formato === 'iv' ? [1, 2, 3, 0x1a, 4] : [1, 2, 3]);
      expect(t.filas[1].borrada).toBe(true);
      expect(t.filas[1].v.CODE).toBeNull();
    });
  }
  it('rechaza lo que no es una tabla', () => {
    expect(() => leerDbf(new Uint8Array(10))).toThrow();
  });
});

describe('decodificador MC7', () => {
  it('operaciones de bit con E, A y M', () => {
    expect(awl('c0 7c  c8 fc  d0 05  98 0a  a3 14  b4 1e  e0 7d  f0 81')).toEqual(['U E 124.0', 'O A 124.0', 'S E 5.0', '= M 10.0', 'UN M 20.3', 'R M 30.4', 'UN E 125.0', 'R A 1.0']);
  });
  it('bits con dirección de 16 bits (incluidos los datos locales)', () => {
    expect(awl('00 31 01 2c  00 b1 01 2c  09 22 00 7c  09 a2 00 7c  49 33 00 0a  49 b3 00 0a  41 60 00 14  00 60 00 14  01 41 00 02  05 13 00 03')).toEqual([
      'U M 300.1', 'UN M 300.1', 'S A 124.2', 'R A 124.2', 'FP M 10.3', 'FN M 10.3', '= L 20.0', 'U L 20.0', 'O DBX 2.1', 'X E 3.3']);
  });
  it('paréntesis, O sin operando y operaciones sin operando', () => {
    expect(awl('ba 00  bb 00  bf 00  fb 00  ff f1  ff f3  ff f4  ff f5  68 2d  68 1d  68 1c  68 2c  70 02')).toEqual(['U(', 'O(', ')', 'O', 'UN(', 'ON(', 'X(', 'XN(', 'NOT', 'SET', 'CLR', 'SAVE', 'TAK']);
  });
  it('constantes con el formato del editor', () => {
    expect(awl('30 0c 20 05  30 0c 12 50  30 0c 01 30  30 08 00 10  30 03 ff ff  30 07 00 ff  28 0f  30 02 00 05  30 06 01 02')).toEqual([
      'L S5T#5S', 'L S5T#25S', 'L S5T#1S300MS', 'L C#10', 'L -1', 'L W#16#FF', 'L B#16#F', 'L 2#0000_0000_0000_0101', 'L B#(1, 2)']);
    expect(awl('38 01 42 04 00 00  38 01 00 00 00 00  38 03 00 01 86 a0  38 04 83 00 00 50  38 07 00 00 ff ff  38 09 00 00 05 dc')).toEqual([
      'L 3.300000e+001', 'L 0.000000e+000', 'L L#100000', 'L P#M 10.0', 'L DW#16#FFFF', 'L T#1S500MS']);
  });
  it('cargar y transferir: palabras, periferia y direcciones largas', () => {
    expect(awl('12 0a  13 0c  0a 05  1a 14  52 80  7e 02 01 00  7e 06 01 00  7e 32 01 2c  7e 67 00 16  4a 7c  4b fc  70 06')).toEqual([
      'L MW 10', 'T MW 12', 'L MB 5', 'L MD 20', 'L AW 0', 'L PEW 256', 'T PAW 256', 'L MW 300', 'T LD 22', 'L EB 124', 'T AB 124', 'L STW']);
  });
  it('comparaciones, aritmética y conversiones', () => {
    expect(awl('21 80  21 20  31 20  39 c0  79 00  59 00  60 04  60 00  60 0f  60 0b  60 07  60 03  68 1e  68 06  68 5c  68 5f  58 00 ff fe  68 34 00 ff')).toEqual([
      '==I', '>I', '>R', '<=D', '+I', '-I', '*I', '/I', '+R', '-R', '*R', '/R', 'ITD', 'DTR', 'RND', 'TRUNC', '+ -2', 'UW W#16#FF']);
  });
  it('temporizadores y contadores', () => {
    expect(awl('24 01  1c 02  34 03  2c 04  14 05  3c 01  04 01  02 01  0c 01  f8 01  fd 02  6c 00  54 00  5c 00  7c 00  b8 00  b9 01  42 00  fb f1 00 03  fb e4 00 05')).toEqual([
      'SE T 1', 'SV T 2', 'SI T 3', 'SS T 4', 'SA T 5', 'R T 1', 'FR T 1', 'L T 1', 'LC T 1', 'U T 1', 'ON T 2', 'ZV Z 0', 'ZR Z 0', 'S Z 0', 'R Z 0', 'U Z 0', 'O Z 1', 'L Z 0', 'UN Z 3', 'X T 5']);
  });
  it('bits de estado, fin de bloque y NOP', () => {
    expect(awl('ff e0  ff e1  ff 80  ff 10  ff 25  65 00  65 01  05 00  00 00  ff ff  10 03')).toEqual(['U BIE', 'UN BIE', 'U ==0', 'U OV', 'XN >0', 'BE', 'BEA', 'BEB', 'NOP 0', 'NOP 1', 'BLD 3']);
  });
  it('llamadas: UC con su lista de parámetros, CC y AUF', () => {
    const r = decodificar(hexa('3d 01 70 0b 00 02  3d 52 70 0b 00 06 87 00 00 a0 87 00 00 d0  1d 02 70 0b 00 02  20 05  fb 70 01 2c 70 0b 00 02'));
    expect(r.map((i) => `${i.op} ${i.operando}`)).toEqual(['UC FC 1', 'UC FC 82', 'CC FC 2', 'AUF DB 5', 'UC FC 300']);
    expect(r[1].params).toEqual([0x870000a0, 0x870000d0]);
    expect(r.map((i) => i.len)).toEqual([6, 14, 6, 2, 8]);
  });
  it('lo desconocido sale marcado, sin parar la decodificación', () => {
    const r = decodificar(hexa('c0 7c  22 00  d8 fc'));
    expect(r.map((i) => i.op)).toEqual(['U', '???', '=']);
    expect(r[1].desconocida).toBe(true);
  });
  it('segmentos, metas de salto (con su nombre o M001…) y quita el BE del final', () => {
    // U E 124.2 / SPBN → L 5 / T MW 10 / SPA → U E 124.2 / BE
    const mc7 = hexa('c2 7c  ff b8 00 04  30 03 00 05  13 0a  70 0b ff fa  65 00');
    const segs = desensamblar(mc7, tablaSegmentos([12, 6], [1, 6]), null, null);
    expect(segs.map((s) => s.filas.map((f) => `${f.meta ? f.meta + ': ' : ''}${f.op} ${f.operando}`.trim()))).toEqual([
      ['M001: U E 124.2', 'SPBN M002', 'L 5', 'M002: T MW 10'],
      ['SPA M001'],
    ]);
  });
});

describe('.zip', () => {
  it('lee ficheros guardados y comprimidos', async () => {
    const f = { 'a/uno.txt': Uint8Array.from([1, 2, 3]), 'a/b/dos.bin': new Uint8Array(3000).fill(7) };
    for (const comprimir of [true, false]) {
      const z = leerZip(await zipDe(f, comprimir));
      expect(z.map((e) => e.ruta)).toEqual(['a/uno.txt', 'a/b/dos.bin']);
      expect([...(await z[0].leer())]).toEqual([1, 2, 3]);
      expect((await z[1].leer()).every((x) => x === 7)).toBe(true);
    }
  });
});

describe('importar un proyecto de clase', () => {
  const opciones = { nemotecnia: 'de' as const };

  it('un proyecto de la app por cada programa, en orden natural, con el nombre del archivo del proyecto', async () => {
    const r = await importarProyectoClase(comoFuentes(ficherosProyecto(proyectoDeEjemplo())), opciones);
    expect(r.nombre).toBe('Automati');
    expect(r.programas.map((p) => p.nombre)).toEqual(['1_PRUEBA_1', '2_PRUEBA_2', '4_VACIO', '10_GRAFCET', 'EXAMEN']);
  });

  it('AWL con títulos, comentarios y temporizador, que se simula igual', async () => {
    const r = await importarProyectoClase(comoFuentes(ficherosProyecto(proyectoDeEjemplo())), opciones);
    const p = r.programas.find((x) => x.nombre === '1_PRUEBA_1')!;
    expect(p.nErrores).toBe(0);
    expect(p.avisos).toEqual([]);
    expect(p.bloques).toEqual([{ nombre: 'OB1', lenguaje: 'AWL', titulo: 'Programa principal' }]);
    const ob1 = p.programa.bloques[0];
    expect(ob1.comentario).toBe('Programa principal');
    expect(ob1.segmentos.map((s) => (s.lang === 'AWL' ? [s.titulo, s.comentario] : []))).toEqual([['Marcha', 'Motor con marcha y paro'], ['Aviso', undefined]]);
    expect(awlDe(p.programa, 'OB1')).toBe('U E 124.0 // pulsador de marcha\nUN E 124.1\n= A 124.0\n---\nU A 124.0\nL S5T#5S\nSE T 1\nU T 1\n= A 124.1');
    const cpu = new CPU(compileProgramStrict(p.programa));
    testWrite(cpu, 'E124.0', 1);
    cpu.scan();
    expect(testRead(cpu, 'A124.0')).toBe(1);
    for (let t = 0; t < 4900; t += cpu.cycleMs) cpu.scan();
    expect(testRead(cpu, 'A124.1')).toBe(0);
    for (let t = 0; t < 200; t += cpu.cycleMs) cpu.scan();
    expect(testRead(cpu, 'A124.1')).toBe(1);
  });

  it('KOP: sin las instrucciones BLD, la llamada como CALL y las metas con su nombre', async () => {
    const r = await importarProyectoClase(comoFuentes(ficherosProyecto(proyectoDeEjemplo())), opciones);
    const p = r.programas.find((x) => x.nombre === '2_PRUEBA_2')!;
    expect(p.bloques.map((b) => `${b.nombre} ${b.lenguaje}`)).toEqual(['OB1 KOP', 'FC1 AWL']);
    expect(awlDe(p.programa, 'OB1')).toBe('= L 20.0\nCALL FC 1');
    expect(awlDe(p.programa, 'FC1')).toBe('U E 124.2\nSPBN NEXT\nL 5\nNEXT: T MW 10');
    expect(p.nErrores).toBe(0);
    const cpu = new CPU(compileProgramStrict(p.programa));
    testWrite(cpu, 'E124.2', 1);
    cpu.scan();
    expect(testRead(cpu, 'MW10:INT')).toBe(5);
  });

  it('FC 82 de la biblioteca: el bloque de la app y la llamada con sus parámetros', async () => {
    const r = await importarProyectoClase(comoFuentes(ficherosProyecto(proyectoDeEjemplo())), opciones);
    const p = r.programas.find((x) => x.nombre === '10_GRAFCET')!;
    expect(p.programa.bloques.map((b) => `${b.nombre}${b.biblioteca ? ' ' + b.biblioteca : ''}`)).toEqual(['OB1', 'FC82 RSET']);
    expect(awlDe(p.programa, 'OB1')).toBe('CALL FC 82\nS_BIT := P#M 0.0\nN := 8');
    expect(p.nErrores).toBe(0);
    const cpu = new CPU(compileProgramStrict(p.programa));
    testWrite(cpu, 'MB0', 0xff);
    testWrite(cpu, 'MB1', 0xff);
    cpu.scan();
    expect(testRead(cpu, 'MB0')).toBe(0);
    expect(testRead(cpu, 'MB1')).toBe(0xff);
  });

  it('FC 82 copiado con su código: se reconoce por la llamada con dos parámetros', async () => {
    const r = await importarProyectoClase(comoFuentes(ficherosProyecto([
      { id: 1, nombre: 'Etapas', bloques: [{ typ: 8, numero: 1, ...OB1_RSET }, { typ: 12, numero: 82, mc7: hexa('fe 6f 00 00  65 00'), segmentos: tablaSegmentos([6]) }] },
    ])), opciones);
    expect(r.programas[0].programa.bloques.map((b) => b.biblioteca ?? b.nombre)).toEqual(['OB1', 'RSET']);
    expect(r.programas[0].nErrores).toBe(0);
  });

  it('avisos: FB, bloques de datos, tablas de variables e instrucciones sin reconocer; y los vacíos', async () => {
    const r = await importarProyectoClase(comoFuentes(ficherosProyecto(proyectoDeEjemplo())), opciones);
    const ex = r.programas.find((x) => x.nombre === 'EXAMEN')!;
    expect(ex.avisos).toEqual([
      'FB 1: la app todavía no simula FB y no se importa',
      '1 instrucción sin reconocer: va como comentario («???»)',
      'No se importan DB 1, VAT 1 (bloques de datos y tablas de variables)',
    ]);
    expect(ex.bloques.find((b) => b.nombre === 'FB1')?.omitido).toBe(true);
    expect(awlDe(ex.programa, 'OB1')).toBe('U E 124.0\n// ??? 2200: instrucción no reconocida\n= A 124.0');
    expect(ex.nErrores).toBe(0);
    const vacio = r.programas.find((x) => x.nombre === '4_VACIO')!;
    expect(vacio.vacio).toBe(true);
    expect(vacio.instrucciones).toBe(0);
  });

  it('en nemotecnia inglesa si es la que usa el alumno', async () => {
    const r = await importarProyectoClase(comoFuentes(ficherosProyecto(proyectoDeEjemplo())), { nemotecnia: 'en' });
    const p = r.programas.find((x) => x.nombre === '1_PRUEBA_1')!;
    expect(p.programa.nemotecnia).toBe('en');
    expect(awlDe(p.programa, 'OB1').split('\n').slice(0, 3)).toEqual(['A I 124.0 // pulsador de marcha', 'AN I 124.1', '= Q 124.0']);
    expect(p.nErrores).toBe(0);
  });

  it('desde un .zip (también dentro de otra carpeta) y con tablas dBase III', async () => {
    const z = await zipDe(ficherosProyecto(proyectoDeEjemplo(), 'AUTOMATI', 'iii'));
    const r = await importarProyectoClase([{ ruta: 'descargas/Automati.zip', leer: async () => z }], opciones);
    expect(r.nombre).toBe('AUTOMATI');
    expect(r.programas).toHaveLength(5);
    expect(r.programas.every((p) => p.nErrores === 0)).toBe(true);
  });

  it('varios proyectos a la vez: cada programa lleva el nombre de su proyecto', async () => {
    const r = await importarProyectoClase(comoFuentes({
      ...ficherosProyecto(proyectoDeEjemplo().slice(0, 1), 'clase/Uno'),
      ...ficherosProyecto(proyectoDeEjemplo().slice(1, 2), 'clase/Dos'),
    }), { ...opciones, nombre: 'clase' });
    expect(r.nombre).toBe('clase');
    expect(r.programas.map((p) => p.nombre)).toEqual(['Dos - 2_PRUEBA_2', 'Uno - 1_PRUEBA_1']);
  });

  it('errores claros si no hay proyecto', async () => {
    const motivo = async (f: { ruta: string; leer: () => Promise<Uint8Array> }[]) => {
      try { await importarProyectoClase(f, opciones); } catch (e) { return (e as ErrorImportacion).motivo; }
      return null;
    };
    expect(await motivo([{ ruta: 'notas/apuntes.txt', leer: async () => new Uint8Array(3) }])).toBe('sin-proyecto');
    expect(await motivo([{ ruta: 'Automati.s7p', leer: async () => new Uint8Array(3) }])).toBe('solo-s7p');
    expect(await motivo([{ ruta: 'roto.zip', leer: async () => new Uint8Array(30) }])).toBe('zip-no-valido');
  });
});
