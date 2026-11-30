// Carpetas madre del explorador: «Nuevo» crea una carpeta (con su primer proyecto) o importa los ejercicios de un
// proyecto de clase (carpeta o .zip); el «+» de cada carpeta crea otro proyecto dentro
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ficherosProyecto, proyectoDeEjemplo } from '../core/gen/proyectoClase';
import { marcaCiclo } from './hardware';
const HERE = path.dirname(fileURLToPath(import.meta.url));

let app: ElectronApplication;
let win: Page;
const errores: string[] = [];
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'automatizacion-imp-'));
const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'automatizacion-imp-datos-'));
const carpetaProyecto = path.join(datos, 'Automati');
const zip = path.join(datos, 'Clase.zip');

test.beforeAll(async () => {
  for (const [ruta, d] of Object.entries(ficherosProyecto(proyectoDeEjemplo(), 'Automati'))) {
    fs.mkdirSync(path.dirname(path.join(datos, ruta)), { recursive: true });
    fs.writeFileSync(path.join(datos, ruta), d);
  }
  execFileSync('zip', ['-qr', zip, 'Automati'], { cwd: datos });
  app = await electron.launch({ args: ['.'], cwd: path.resolve(HERE, '../..'), env: { ...process.env, AUTOMATIZACION_IDIOMA: 'es', AUTOMATIZACION_USER_DATA: userData } });
  win = await app.firstWindow();
  await win.setViewportSize({ width: 1440, height: 900 });
  win.on('pageerror', (e) => errores.push(String(e)));
  win.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  await win.evaluate(() => { window.location.hash = '#/simulador'; });
  await win.waitForTimeout(800);
});
test.afterAll(async () => {
  await app.close();
  fs.rmSync(userData, { recursive: true, force: true });
  fs.rmSync(datos, { recursive: true, force: true });
});

const nuevo = () => win.locator('.explorer-head button', { hasText: 'Nuevo' }).click();
/** La carpeta madre `nombre` del explorador (su fila y sus proyectos) */
const carpeta = (nombre: string) => win.locator('.explorer-list > div').filter({ has: win.locator('.ex-grupo .ex-name').getByText(nombre, { exact: true }) });

test('al empezar, «Proyecto 1» está dentro de la carpeta «Mis proyectos»', async () => {
  await expect(carpeta('Mis proyectos').locator('.ex-grupo-n')).toHaveText('1');
  await expect(carpeta('Mis proyectos').locator('.ex-folder.cur')).toContainText('Proyecto 1');
});

test('«Nuevo» crea una carpeta madre con su primer proyecto, y su «+» añade otro', async () => {
  await nuevo();
  await expect(win.locator('.modal h3')).toHaveText('Nueva carpeta');
  await expect(win.locator('.modal h4', { hasText: 'Carpeta nueva' })).toBeVisible();
  await expect(win.locator('.modal h4', { hasText: 'Importar ejercicios de clase' })).toBeVisible();
  await expect(win.locator('.modal input')).toHaveValue('Carpeta 2');
  await win.locator('.modal input').fill('Mis proyectos');
  await expect(win.locator('.modal .err-text')).toHaveText('Ya hay una carpeta con ese nombre');
  await win.locator('.modal input').fill('Práctica 3');
  await win.locator('.modal button', { hasText: 'Crear' }).click();
  await expect(win.locator('.modal')).toHaveCount(0);
  await expect(carpeta('Práctica 3').locator('.ex-folder.cur')).toContainText('Proyecto 1');
  await expect(win.locator('.load-status')).toContainText('Falta el OB1');
  // el «+» de la carpeta: el nombre ya viene puesto, Intro y listo
  await carpeta('Práctica 3').locator('.ex-grupo-add').click();
  await expect(win.locator('.modal input')).toHaveValue('Proyecto 2');
  await win.keyboard.press('Enter');
  await expect(carpeta('Práctica 3').locator('.ex-grupo-n')).toHaveText('2');
  await expect(carpeta('Práctica 3').locator('.ex-folder.cur')).toContainText('Proyecto 2');
  // dentro de la carpeta no se repiten nombres (en otra carpeta sí puede haber otro «Proyecto 1»)
  await carpeta('Práctica 3').locator('.ex-grupo-add').click();
  await win.locator('.modal input').fill('Proyecto 1');
  await expect(win.locator('.modal .err-text')).toHaveText('Ya hay un proyecto con ese nombre');
  await win.locator('.modal button', { hasText: 'Cancelar' }).click();
});

test('el hardware es de la carpeta madre: se configura una vez y lo llevan todos sus proyectos (y no los de otras carpetas)', async () => {
  // el Hardware está una vez, directo, en la primera fila de la carpeta (sin «Equipo(1)» y no dentro de cada proyecto)
  await expect(carpeta('Práctica 3').locator('.ex-grupo-items > *').first()).toHaveClass(/ex-hw/);
  await expect(carpeta('Práctica 3').locator('.ex-grupo-items > .ex-hw')).toContainText('Hardware');
  await expect(win.locator('.explorer')).not.toContainText('Equipo(1)');
  await carpeta('Práctica 3').locator('.ex-folder', { hasText: 'Proyecto 1' }).click();
  await marcaCiclo(win, true, 100);
  await expect(carpeta('Práctica 3').locator('.ex-hw')).toContainText('marca de ciclo MB 100');
  await expect(carpeta('Mis proyectos').locator('.ex-hw .ex-desc')).toHaveText('');
  const hwDe = () => win.evaluate(() => {
    const st = JSON.parse(localStorage.getItem('automatizacion.v1.projects')!).state as { proyectos: { nombre: string; carpeta: string; programa: { hwCargado?: { estaciones: { marcaCiclo: { activa: boolean; byte: number } }[] } } }[] };
    return Object.fromEntries(st.proyectos.map((p) => [`${p.carpeta}/${p.nombre}`, p.programa.hwCargado?.estaciones[0]?.marcaCiclo.activa ? p.programa.hwCargado.estaciones[0].marcaCiclo.byte : null]));
  });
  expect(await hwDe()).toEqual({ 'Mis proyectos/Proyecto 1': null, 'Práctica 3/Proyecto 1': 100, 'Práctica 3/Proyecto 2': 100 });
  // el otro proyecto de la carpeta también la usa en su CPU
  await carpeta('Práctica 3').locator('.ex-folder', { hasText: 'Proyecto 2' }).click();
  await expect(win.locator('.wb-toolbar button', { hasText: 'Hardware' })).toHaveAttribute('title', /MB100/);
  // un proyecto movido a otra carpeta pasa a llevar el hardware de esa carpeta
  await carpeta('Práctica 3').locator('.ex-folder', { hasText: 'Proyecto 2' }).click({ button: 'right' });
  await win.locator('.menu button', { hasText: 'Mover a la carpeta' }).hover();
  await win.locator('.menu button', { hasText: 'Mis proyectos' }).click();
  expect(await hwDe()).toEqual({ 'Mis proyectos/Proyecto 1': null, 'Práctica 3/Proyecto 1': 100, 'Mis proyectos/Proyecto 2': null });
  // y vuelve: otra vez con la de Práctica 3
  await carpeta('Mis proyectos').locator('.ex-folder', { hasText: 'Proyecto 2' }).click({ button: 'right' });
  await win.locator('.menu button', { hasText: 'Mover a la carpeta' }).hover();
  await win.locator('.menu button', { hasText: 'Práctica 3' }).click();
  expect(await hwDe()).toEqual({ 'Mis proyectos/Proyecto 1': null, 'Práctica 3/Proyecto 1': 100, 'Práctica 3/Proyecto 2': 100 });
});

test('importar la carpeta del proyecto: carpeta con un proyecto por programa, listos para simular', async () => {
  await nuevo();
  await win.locator('[data-testid="importar-carpeta"]').setInputFiles(carpetaProyecto);
  await expect(win.locator('.imp-res')).toBeVisible();
  await expect(win.locator('.imp-carpeta input')).toHaveValue('Automati');
  await expect(win.locator('.imp-prog .imp-prog-nombre')).toHaveText(['1_PRUEBA_1', '2_PRUEBA_2', '4_VACIO', '10_GRAFCET', 'EXAMEN']);
  // el vacío no va marcado; los demás compilan
  await expect(win.locator('.imp-prog', { hasText: '4_VACIO' }).locator('input')).not.toBeChecked();
  await expect(win.locator('.imp-prog .imp-mal')).toHaveCount(0);
  await expect(win.locator('.imp-prog .imp-bien')).toHaveCount(4);
  // vista previa del primero, y del examen con sus avisos
  await expect(win.locator('.imp-vista')).toContainText('Segmento 1: Marcha');
  await expect(win.locator('.imp-vista')).toContainText('S5T#5S');
  await win.locator('.imp-prog', { hasText: '2_PRUEBA_2' }).click();
  await expect(win.locator('.imp-vista .imp-lenguaje')).toHaveText('escrito en KOP');
  await expect(win.locator('.imp-vista')).toContainText('CALL  FC 1');
  await win.locator('.imp-prog', { hasText: 'EXAMEN' }).click();
  await expect(win.locator('.imp-vista .imp-nota')).toHaveCount(3);
  await win.locator('.modal button', { hasText: 'Importar 4 proyectos' }).click();
  await expect(win.locator('.modal')).toHaveCount(0);
  await expect(win.locator('.toast')).toContainText('4 proyectos importados en «Automati»');
  // en el explorador: la carpeta con sus 4 proyectos y el primero abierto
  const grupo = win.locator('.ex-grupo', { hasText: 'Automati' });
  await expect(grupo.locator('.ex-grupo-n')).toHaveText('4');
  await expect(carpeta('Automati').locator('.ex-folder .ex-name')).toHaveText(['1_PRUEBA_1', '2_PRUEBA_2', '10_GRAFCET', 'EXAMEN']);
  await expect(win.locator('.ex-folder.cur')).toContainText('1_PRUEBA_1');
  await win.waitForTimeout(600);
  await expect(win.locator('.load-status')).not.toHaveClass(/err/);
  // funciona: E 124.0 enciende A 124.0
  await win.keyboard.press('Digit1');
  await expect(win.locator('.lamp.on', { hasText: '124.0' })).toHaveCount(1);
  await win.keyboard.press('Digit1');
  // se pliega y se despliega
  await grupo.click();
  await expect(carpeta('Automati').locator('.ex-grupo-items')).toHaveCount(0);
  await grupo.click();
  await expect(carpeta('Automati').locator('.ex-folder')).toHaveCount(4);
});

test('importar el .zip: la carpeta nueva no repite el nombre de la anterior', async () => {
  await nuevo();
  await win.locator('[data-testid="importar-zip"]').setInputFiles(zip);
  await expect(win.locator('.imp-carpeta input')).toHaveValue('Automati (2)');
  await win.locator('.imp-carpeta input').fill('Automati');
  await expect(win.locator('.modal .err-text')).toHaveText('Ya hay una carpeta con ese nombre');
  await expect(win.locator('.modal button', { hasText: 'Importar' })).toBeDisabled();
  await win.locator('.imp-carpeta input').fill('Exámenes');
  await win.locator('.modal button', { hasText: 'Ninguno' }).click();
  await win.locator('.imp-prog', { hasText: 'EXAMEN' }).locator('input').check();
  await win.locator('.modal button', { hasText: 'Importar 1 proyecto' }).click();
  await expect(carpeta('Exámenes').locator('.ex-grupo-n')).toHaveText('1');
});

test('soltar en la zona: un .zip, y un error claro si no es un proyecto', async () => {
  await nuevo();
  const soltar = async (nombre: string, bytes: number[]) => {
    await win.locator('[data-testid="zona-importar"]').evaluate((zona, [n, b]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(b as number[])], n as string));
      zona.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      zona.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, [nombre, bytes] as const);
  };
  await soltar('apuntes.txt', [1, 2, 3]);
  await expect(win.locator('.modal [role="alert"]')).toContainText('No se ha encontrado ningún proyecto');
  await soltar('Clase.zip', [...fs.readFileSync(zip)]);
  await expect(win.locator('.imp-res')).toBeVisible();
  await expect(win.locator('.imp-prog')).toHaveCount(5);
  // «Elegir otro» vuelve a la zona
  await win.locator('.modal button', { hasText: 'Elegir otro' }).click();
  await expect(win.locator('[data-testid="zona-importar"]')).toBeVisible();
  await win.locator('.modal button', { hasText: 'Cancelar' }).click();
  await expect(win.locator('.modal')).toHaveCount(0);
});

test('menús: renombrar la carpeta, mover un proyecto a otra y borrar la carpeta vacía', async () => {
  await carpeta('Exámenes').locator('.ex-grupo').click({ button: 'right' });
  await win.locator('.menu button', { hasText: 'Renombrar la carpeta…' }).click();
  await win.locator('.modal input').fill('Exámenes 2026');
  await win.locator('.modal button', { hasText: 'Aceptar' }).click();
  await expect(carpeta('Exámenes 2026').locator('.ex-folder .ex-name')).toHaveText(['EXAMEN']);
  // mover el proyecto a «Mis proyectos»: la carpeta se queda vacía, con su botón para crear uno
  await carpeta('Exámenes 2026').locator('.ex-folder').click({ button: 'right' });
  await win.locator('.menu button', { hasText: 'Mover a la carpeta' }).hover();
  await win.locator('.menu button', { hasText: 'Mis proyectos' }).click();
  await expect(carpeta('Mis proyectos').locator('.ex-folder .ex-name')).toHaveText(['Proyecto 1', 'EXAMEN']);
  await expect(carpeta('Exámenes 2026').locator('.ex-grupo-n')).toHaveText('0');
  await expect(carpeta('Exámenes 2026').locator('.ex-create')).toHaveText('Crear proyecto');
  win.once('dialog', (d) => d.accept());
  await carpeta('Exámenes 2026').locator('.ex-grupo').click({ button: 'right' });
  await win.locator('.menu button', { hasText: 'Borrar la carpeta' }).click();
  await expect(carpeta('Exámenes 2026')).toHaveCount(0);
  expect(errores).toEqual([]);
});

test('al actualizar desde una versión anterior, los proyectos sueltos pasan a «Mis proyectos» sin perder nada', async () => {
  await win.evaluate(() => {
    const ahora = JSON.parse(localStorage.getItem('automatizacion.v1.projects')!);
    const wb = ahora.state.proyectos[0].wb;
    const p = (id: string, nombre: string, awl: string, extra = {}) => ({ id, nombre, wb, actualizado: 1, programa: { nemotecnia: 'de', simbolos: [], bloques: [{ nombre: 'OB1', segmentos: [{ lang: 'AWL', id: `s${id}`, awl }] }], ...extra } });
    // Cintas con marca de ciclo en MB 100 (guardada y cargada); Semáforo sin hardware
    const hw = { estaciones: [{ id: 'cpu1', tipo: 'CPU', nombre: 'CPU(1)', marcaCiclo: { activa: true, byte: 100 } }] };
    // como lo guardaba la 0.29.1 (versión 5 del almacén, sin carpetas y con el hardware en cada proyecto)
    localStorage.setItem('automatizacion.v1.projects', JSON.stringify({ version: 5, state: { actual: 'b', proyectos: [p('a', 'Cintas', 'U E 124.0\n= A 124.0', { hw, hwCargado: hw }), p('b', 'Semáforo', 'U E 124.1\n= A 124.1')] } }));
  });
  await win.reload();
  await win.evaluate(() => { window.location.hash = '#/simulador'; });
  await expect(win.locator('.ex-grupo .ex-name')).toHaveText(['Mis proyectos']);
  await expect(carpeta('Mis proyectos').locator('.ex-folder .ex-name')).toHaveText(['Cintas', 'Semáforo']);
  await expect(win.locator('.ex-folder.cur')).toContainText('Semáforo');
  await expect(win.locator('.cm-content').first()).toContainText('U E 124.1');
  const guardado = await win.evaluate(() => JSON.parse(localStorage.getItem('automatizacion.v1.projects')!));
  expect(guardado.version).toBe(7);
  expect(guardado.state.carpetas).toEqual(['Mis proyectos']);
  // el hardware pasa a la carpeta y lo llevan sus dos proyectos
  await expect(carpeta('Mis proyectos').locator('.ex-hw')).toContainText('marca de ciclo MB 100');
  expect(guardado.state.hardware['Mis proyectos'].hwCargado.estaciones[0].marcaCiclo).toEqual({ activa: true, byte: 100 });
  expect(guardado.state.proyectos.map((p: { programa: { hwCargado?: { estaciones: { marcaCiclo: { byte: number } }[] } } }) => p.programa.hwCargado?.estaciones[0].marcaCiclo.byte)).toEqual([100, 100]);
});
