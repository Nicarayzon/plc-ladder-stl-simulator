// Ayudante de las pruebas de extremo a extremo: un proyecto nuevo con un nombre dado. «Nuevo» crea una carpeta madre
// con su primer proyecto («Proyecto 1», sin bloques) y aquí se le pone el nombre que quiere la prueba.
import { expect, type Page } from '@playwright/test';

export async function nuevoProyecto(win: Page, nombre: string, carpeta = `Carpeta ${nombre}`) {
  // una guía paso a paso que se haya quedado abierta (de la prueba anterior) taparía el menú del proyecto
  if (await win.locator('.guia-burbuja').count()) await win.locator('.guia-burbuja .guia-pie button').click();
  await win.locator('.explorer-head button', { hasText: 'Nuevo' }).click();
  await win.locator('.modal input').fill(carpeta);
  await win.locator('.modal button', { hasText: 'Crear' }).click();
  await expect(win.locator('.ex-folder.cur')).toContainText('Proyecto 1');
  await win.locator('.ex-folder.cur').click({ button: 'right' });
  await win.locator('.menu button', { hasText: 'Renombrar…' }).click();
  await win.locator('.modal input').fill(nombre);
  await win.locator('.modal button', { hasText: 'Aceptar' }).click();
  await expect(win.locator('.ex-folder.cur')).toContainText(nombre);
}
