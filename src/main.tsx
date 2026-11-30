import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/theme.css';
import './styles/workbench.css';
import './styles/kop.css';
import './styles/temas.css';
import './styles/acabado.css';
import { aplicarTema, instalarPaletas } from './ui/temas/paletas';
import { useSettings } from './store/settings';
import { aplicarZoomAwl } from './ui/workbench/zoomAwl';

// las paletas de Temas ▸ Básicos y el tema guardado, antes del primer pintado para que no parpadee
instalarPaletas();
aplicarTema(document, useSettings.getState().theme);
// el zoom del AWL (Ajustes) es una variable CSS en <html>: se pone al arrancar y cada vez que cambia
aplicarZoomAwl(document, useSettings.getState().awlZoom);
useSettings.subscribe((s, antes) => { if (s.awlZoom !== antes.awlZoom) aplicarZoomAwl(document, s.awlZoom); });

// soltar un archivo o una carpeta fuera de una zona que lo admita (la de «Nuevo proyecto») no debe abrirlo en la
// ventana, que dejaría de enseñar la app: se ignora
for (const tipo of ['dragover', 'drop'] as const) {
  window.addEventListener(tipo, (e) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  });
}

createRoot(document.getElementById('root')!).render(<App />);
