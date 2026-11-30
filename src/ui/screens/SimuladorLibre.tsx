import { useEffect, useState } from 'react';
import { nombreLibreEn, useProjects, type Proyecto } from '../../store/projects';
import { Workbench } from '../workbench/Workbench';
import { useWorkbenchSim } from '../workbench/useWorkbenchSim';
import { useSenalesVentana, type SenalesVentana } from '../workbench/SenalesVentana';
import { ContextMenu, downloadText, pickFile, toast, useSplit, type MenuItem } from '../common/ui';
import { askText } from '../common/ask';
import { Icon } from '../common/Icon';
import { exportAwlSource, importAwlSource } from '../../core/awlsource';
import { emptyProgram, migrarHw, migrarHwCargado, type Programa } from '../../core/program';
import { normBlockName } from '../../core/compiler';
import { emptyWbState, migrarVat, nextVat } from '../workbench/types';
import { filasTZ } from '../workbench/vat';
import { useSettings } from '../../store/settings';
import * as ops from '../workbench/programOps';
import { BibliotecaVentana, copiarAlProyecto, esArrastreLib, libCopiado, libDeArrastre } from '../biblioteca/Biblioteca';
import { BIBLIOTECA, conEspacio } from '../../core/biblioteca';
import { clockByteOf, hwSinCargar } from '../../core/program';
import type { HwPedido } from '../workbench/HwConfig';
import { useGuiaCiclo } from '../workbench/guiaCicloEstado';
import { useGuiaVat } from '../workbench/guiaVatEstado';
import { go } from '../router';
import { abrirNuevoProyecto } from '../importar/NuevoProyecto';
import type { ProgramaImportado } from '../../core/importar/proyecto';
import { T } from '../../i18n';

const BLOCK_DESC: Record<string, string> = T.libre.descBloque;

/** `guia`: se llega desde la Ayuda (#/simulador/guia-ciclo o #/simulador/guia-vat) para empezar una guía paso a paso */
export function SimuladorLibre({ guia }: { guia?: string }) {
  const { proyectos, actual, crear, setActual, carpetas } = useProjects();
  useEffect(() => {
    if (guia === 'guia-ciclo') useGuiaCiclo.getState().empezar();
    else if (guia === 'guia-vat') useGuiaVat.getState().empezar();
    else return;
    go('simulador');
  }, [guia]);
  const [block, setBlock] = useState('OB1');
  useEffect(() => {
    if (!proyectos.length) crear(T.libre.proyectoN(1), { ...emptyProgram(), nemotecnia: useSettings.getState().nemotecnia }, emptyWbState(), carpetas[0] ?? T.libre.carpetaPorDefecto);
    else if (!actual || !proyectos.some((p) => p.id === actual)) setActual(proyectos[0].id);
  }, [proyectos.length, actual]); // eslint-disable-line react-hooks/exhaustive-deps
  const proj = proyectos.find((p) => p.id === actual);
  const [w, startW] = useSplit('libre-explorer', 210, 150, 380);
  const [open, setOpen] = useState(true);
  const senales = useSenalesVentana();
  /** Tabla de variables que hay que abrir en su ventana (clic en el explorador) */
  const [vatPedida, setVatPedida] = useState<{ proj: string; nombre: string; n: number } | null>(null);
  const abrirVat = (id: string, nombre: string) => { setActual(id); setVatPedida({ proj: id, nombre, n: Date.now() }); };
  /** Configuración del hardware que hay que abrir (doble clic en «Hardware» del explorador) */
  const [hwPedido, setHwPedido] = useState<(HwPedido & { proj: string }) | null>(null);
  const abrirHw = (id: string) => { setActual(id); setHwPedido({ proj: id, n: Date.now() }); };
  const [biblioteca, setBiblioteca] = useState(false);
  return (
    <div className="libre">
      {open && (
        <>
          <Explorer width={w} block={block} onOpen={(id, b) => { setActual(id); setBlock(b); }} onOpenVat={abrirVat} onOpenHw={abrirHw}
            onBiblioteca={() => setBiblioteca(true)} onCollapse={() => setOpen(false)} />
          <div className="splitter-x" onMouseDown={(e) => startW(e, 'x')} />
        </>
      )}
      <div className="libre-main">
        {proj && <ProjectWorkbench key={proj.id} proj={proj} block={block} onBlock={setBlock} explorerHidden={!open} onShowExplorer={() => setOpen(true)} senales={senales}
          vatPedida={vatPedida?.proj === proj.id ? vatPedida : null} onVatAtendida={() => setVatPedida(null)}
          hwPedido={hwPedido?.proj === proj.id ? hwPedido : null} onHwAtendido={() => setHwPedido(null)} />}
      </div>
      {biblioteca && <BibliotecaVentana proyecto={proj ? { id: proj.id, nombre: proj.nombre } : null} onCerrar={() => setBiblioteca(false)} />}
    </div>
  );
}

const PLEGADAS_KEY = 'automatizacion-explorador-plegadas';
const leerPlegadas = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(PLEGADAS_KEY) ?? '[]') as string[]); } catch { return new Set(); }
};

function newProjectProgram(): Programa {
  return { nemotecnia: useSettings.getState().nemotecnia, simbolos: [], bloques: [] };
}

/** Icono del hardware del explorador: un chip (cuerpo del color del tema, patitas a los cuatro lados y su núcleo) */
function IconoHardware() {
  return (
    <svg className="ex-hw-icono" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path className="hw-patas" d="M9 2.2v3M12 2.2v3M15 2.2v3M9 18.8v3M12 18.8v3M15 18.8v3M2.2 9h3M2.2 12h3M2.2 15h3M18.8 9h3M18.8 12h3M18.8 15h3" />
      <rect className="hw-cuerpo" x="5" y="5" width="14" height="14" rx="2.4" />
      <rect className="hw-nucleo" x="8.6" y="8.6" width="6.8" height="6.8" rx="1.2" />
      <circle className="hw-marca" cx="7.4" cy="7.4" r="0.95" />
    </svg>
  );
}

function Explorer({ width, block, onOpen, onOpenVat, onOpenHw, onBiblioteca, onCollapse }: {
  width: number; block: string; onOpen: (id: string, block: string) => void; onOpenVat: (id: string, vat: string) => void;
  onOpenHw: (id: string) => void; onBiblioteca: () => void; onCollapse: () => void;
}) {
  const { proyectos, actual, crear, crearVarios, actualizar, borrar, crearCarpeta, renombrarCarpeta, borrarCarpeta, carpetas: guardadas, hardware, mover: moverProyecto } = useProjects();
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  /** Carpetas madre, en el orden del explorador (también las vacías; y, por si acaso, las de proyectos que no estén en la lista) */
  const carpetas = [...new Set([...guardadas, ...proyectos.map((p) => p.carpeta).filter((c): c is string => !!c)])];
  const carpetaActual = proyectos.find((p) => p.id === actual)?.carpeta;
  const [closed, setClosed] = useState<Set<string>>(new Set());
  /** Carpetas «Equipo» y «Bloques» plegadas (`<proyecto>:equipo`, `<proyecto>:bloques`); se recuerdan */
  const [plegadas, setPlegadas] = useState(leerPlegadas);
  const plegar = (k: string) => setPlegadas((x) => {
    const n = new Set(x);
    if (n.has(k)) n.delete(k); else n.add(k);
    try { localStorage.setItem(PLEGADAS_KEY, JSON.stringify([...n])); } catch { /* sin almacenamiento */ }
    return n;
  });
  const desplegar = (k: string) => { if (plegadas.has(k)) plegar(k); };
  // al abrir un proyecto (también desde otra pantalla), su carpeta se despliega para que se vea
  useEffect(() => { if (carpetaActual) desplegar(`grupo:${carpetaActual}`); }, [actual]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Proyecto sobre el que se arrastra un bloque de la biblioteca */
  const [soltar, setSoltar] = useState<string | null>(null);
  const dnd = (p: Proyecto) => ({
    onDragOver: (e: React.DragEvent) => { if (!esArrastreLib(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (soltar !== p.id) setSoltar(p.id); },
    onDragLeave: (e: React.DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setSoltar(null); },
    onDrop: (e: React.DragEvent) => {
      const id = libDeArrastre(e);
      setSoltar(null);
      if (!id) return;
      e.preventDefault();
      if (copiarAlProyecto(p.id, id) && p.id !== actual) onOpen(p.id, BIBLIOTECA[id].bloque);
    },
  });
  /** Ctrl+V en la carpeta «Bloques» o en uno de sus bloques: pega el bloque copiado en la biblioteca */
  const pegarTecla = (p: Proyecto) => (e: React.KeyboardEvent) => {
    const id = libCopiado();
    if (id && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); copiarAlProyecto(p.id, id); }
  };
  const pegarItem = (p: Proyecto): MenuItem[] => {
    const id = libCopiado();
    return id ? [{ label: T.biblioteca.pegar(conEspacio(BIBLIOTECA[id].bloque), id), hint: 'Ctrl+V', onClick: () => copiarAlProyecto(p.id, id) }] : [];
  };

  // los nombres de los proyectos no se repiten dentro de la misma carpeta
  const nombresEn = (carpeta?: string, salvo?: string) => proyectos.filter((p) => (p.carpeta ?? '') === (carpeta ?? '') && p.id !== salvo).map((p) => p.nombre);
  const nombreLibre = (base: string, carpeta?: string) => nombreLibreEn(base, nombresEn(carpeta));
  const validarNombre = (actualNombre?: string, carpeta?: string) => (v: string) =>
    nombresEn(carpeta).some((n) => n.trim().toLowerCase() === v.trim().toLowerCase() && n !== actualNombre) ? T.libre.yaHayProyecto : null;

  const validarCarpeta = (actualNombre?: string) => (v: string) =>
    carpetas.some((c) => c !== actualNombre && c.trim().toLowerCase() === v.trim().toLowerCase()) ? T.libre.yaHayCarpeta : null;

  /** Carpeta madre nueva con su primer proyecto («Proyecto 1») */
  const crearCarpetaNueva = (nombre: string) => {
    crearCarpeta(nombre);
    const id = crear(T.libre.proyectoN(1), newProjectProgram(), emptyWbState(), nombre);
    desplegar(`grupo:${nombre}`);
    onOpen(id, 'OB1');
  };
  /** «+» de una carpeta: otro proyecto dentro, con el nombre ya puesto (Intro y listo) */
  const nuevoProyectoEn = async (carpeta: string) => {
    const n = proyectos.filter((p) => p.carpeta === carpeta).length;
    const nombre = await askText({ title: T.libre.nuevoProyectoEn(carpeta), label: T.libre.nombreProyecto, value: nombreLibre(T.libre.proyectoN(n + 1), carpeta), ok: T.libre.crear, validate: validarNombre(undefined, carpeta) });
    if (!nombre) return;
    const id = crear(nombre, newProjectProgram(), emptyWbState(), carpeta);
    desplegar(`grupo:${carpeta}`);
    onOpen(id, 'OB1');
  };
  /** Los programas importados, cada uno como un proyecto, dentro de su carpeta */
  const importarEjercicios = (carpeta: string, programas: ProgramaImportado[]) => {
    const usados: string[] = [];
    const ids = crearVarios(programas.map((x) => {
      const nombre = nombreLibreEn(x.nombre, usados);
      usados.push(nombre);
      return { nombre, programa: x.programa, wb: emptyWbState() };
    }), carpeta);
    desplegar(`grupo:${carpeta}`);
    if (ids.length) onOpen(ids[0], 'OB1');
    toast(T.importar.importados(ids.length, carpeta));
  };
  /** Ventana «Nueva carpeta»: carpeta madre con su primer proyecto, o importar ejercicios de clase */
  const nuevaCarpeta = () => abrirNuevoProyecto({
    nombreSugerido: nombreLibreEn(T.libre.carpetaN(carpetas.length + 1), carpetas), validarNombre: validarCarpeta(), carpetas,
    onCrear: crearCarpetaNueva, onImportar: importarEjercicios,
  });
  /** Mueve un proyecto a otra carpeta, cambiándole el nombre si allí ya hay uno igual */
  const mover = (p: Proyecto, carpeta: string) => {
    moverProyecto(p.id, carpeta, nombreLibreEn(p.nombre, nombresEn(carpeta, p.id)));
    if (p.id === actual) desplegar(`grupo:${carpeta}`);
  };
  /** El hardware es de la carpeta madre: se abre en el proyecto abierto si es de esa carpeta (si no, en el primero) */
  const abrirHwCarpeta = (carpeta: string) => {
    const dentro = proyectos.filter((p) => p.carpeta === carpeta);
    const p = dentro.find((x) => x.id === actual) ?? dentro[0];
    if (!p) { toast(T.libre.hwSinProyectos); return; }
    onOpenHw(p.id);
  };
  /** Lo que se enseña junto a «Hardware»: sin cargar, o la marca de ciclo que usa la CPU */
  const estadoHw = (carpeta: string) => {
    const hw = { nemotecnia: 'de' as const, simbolos: [], bloques: [], ...hardware[carpeta] };
    const b = clockByteOf(hw);
    return hwSinCargar(hw) ? T.libre.hwSinCargar : b !== null ? T.libre.hwCiclo(b) : '';
  };

  const menuCarpeta = (nombre: string, dentro: Proyecto[]): MenuItem[] => [
    { label: T.libre.nuevoProyectoMenu, onClick: () => void nuevoProyectoEn(nombre) },
    { label: T.libre.renombrarCarpeta, onClick: async () => {
      const n = await askText({ title: T.libre.renombrarCarpetaTitulo, label: T.libre.nombreDeCarpeta, value: nombre, validate: validarCarpeta(nombre) });
      if (!n || n === nombre) return;
      if (plegadas.has(`grupo:${nombre}`)) { plegar(`grupo:${nombre}`); plegar(`grupo:${n}`); }
      renombrarCarpeta(nombre, n);
    } },
    { sep: true, label: '' },
    { label: T.libre.borrarCarpeta(dentro.length), onClick: () => { if (confirm(T.libre.confirmarBorrarCarpeta(nombre, dentro.length))) borrarCarpeta(nombre); } },
  ];

  const crearBloque = (p: Proyecto, nombre: string) => {
    actualizar(p.id, { programa: ops.addBlock(p.programa, nombre) });
    onOpen(p.id, nombre);
  };

  /** Tabla de variables nueva (VAT_1, VAT_2…): empieza con los T y Z del programa */
  const crearVat = (p: Proyecto) => {
    const nombre = nextVat(p.wb);
    actualizar(p.id, { wb: { ...p.wb, vats: [...(p.wb.vats ?? []), { nombre, filas: filasTZ(p.programa) }] } });
    onOpenVat(p.id, nombre);
  };

  /** «Insertar nuevo objeto» */
  const insertarObjeto = (p: Proyecto): MenuItem => {
    const nombres = p.programa.bloques.map((b) => normBlockName(b.nombre));
    return { label: T.libre.insertarObjeto, guia: 'insertar-objeto', items: [
      ...(nombres.includes('OB1') ? [] : [{ label: T.libre.obj.ob1, onClick: () => crearBloque(p, 'OB1') }]),
      { label: T.libre.obj.fc(ops.nextFc(p.programa)), onClick: () => crearBloque(p, ops.nextFc(p.programa)) },
      { label: T.libre.obj.ob100, disabled: nombres.includes('OB100'), onClick: () => crearBloque(p, 'OB100') },
      { sep: true, label: '' },
      { label: T.libre.obj.vat, guia: 'nueva-vat', onClick: () => crearVat(p) },
    ] };
  };

  const menuProyecto = (p: Proyecto): MenuItem[] => {
    const nombres = p.programa.bloques.map((b) => normBlockName(b.nombre));
    return [
      { label: T.libre.crearOb1, disabled: nombres.includes('OB1'), onClick: () => crearBloque(p, 'OB1') },
      { label: T.libre.crearFc(ops.nextFc(p.programa)), onClick: () => crearBloque(p, ops.nextFc(p.programa)) },
      { label: T.libre.crearOb100, disabled: nombres.includes('OB100'), onClick: () => crearBloque(p, 'OB100') },
      { label: T.libre.crearVat(nextVat(p.wb)), onClick: () => crearVat(p) },
      { sep: true, label: '' },
      { label: T.libre.renombrar, onClick: async () => { const n = await askText({ title: T.libre.renombrarProyecto, label: T.libre.nombreProyecto, value: p.nombre, validate: validarNombre(p.nombre, p.carpeta) }); if (n) actualizar(p.id, { nombre: n }); } },
      { label: T.libre.duplicar, onClick: () => { const id = crear(nombreLibre(T.libre.copia(p.nombre), p.carpeta), structuredClone(p.programa), structuredClone(p.wb), p.carpeta); onOpen(id, 'OB1'); } },
      ...(carpetas.some((c) => c !== p.carpeta) ? [{ label: T.libre.moverA, items: carpetas.filter((c) => c !== p.carpeta).map((c) => ({ label: c, onClick: () => mover(p, c) })) }] : []),
      { label: T.libre.exportarJson, onClick: () => downloadText(`${p.nombre}.json`, JSON.stringify({ formato: 'automatizacion-proyecto-v1', nombre: p.nombre, programa: p.programa, wb: p.wb }, null, 2), 'application/json') },
      { label: T.libre.exportarAwl, onClick: () => downloadText(`${p.nombre}.awl`, exportAwlSource(p.programa)) },
      { sep: true, label: '' },
      { label: T.libre.borrarProyecto, onClick: () => { if (confirm(T.libre.confirmarBorrarProyecto(p.nombre))) borrar(p.id); } },
    ];
  };

  const menuBloque = (p: Proyecto, b: string): MenuItem[] => [
    { label: T.libre.abrir(b), onClick: () => onOpen(p.id, b) },
    insertarObjeto(p),
    ...pegarItem(p),
    { sep: true, label: '' },
    ...(b.startsWith('FC') && !p.programa.bloques.find((x) => normBlockName(x.nombre) === b)?.biblioteca ? [{ label: T.libre.renombrarX(b), onClick: async () => {
      const nombres = p.programa.bloques.map((x) => normBlockName(x.nombre));
      const to = (await askText({ title: T.libre.renombrarTitulo(b), label: T.libre.nuevoNombreFc, value: b, validate: (v) => {
        const t = v.toUpperCase().replace(/\s+/g, '');
        return !/^FC\d+$/.test(t) ? T.libre.fcInvalida : nombres.includes(t) && t !== b ? T.libre.yaExiste(t) : null;
      } }))?.toUpperCase().replace(/\s+/g, '');
      if (to && to !== b) { actualizar(p.id, { programa: ops.renameBlock(p.programa, b, to) }); onOpen(p.id, to); }
    } }] : []),
    { label: T.libre.borrarX(b), onClick: () => { if (confirm(T.libre.confirmarBorrarBloque(b, p.nombre))) actualizar(p.id, { programa: ops.removeBlock(p.programa, b) }); } },
  ];

  const menuVat = (p: Proyecto, v: string): MenuItem[] => [
    { label: T.libre.abrir(v), onClick: () => onOpenVat(p.id, v) },
    insertarObjeto(p),
    { sep: true, label: '' },
    { label: T.libre.renombrarX(v), onClick: async () => {
      const vats = p.wb.vats ?? [];
      const to = (await askText({ title: T.libre.renombrarTitulo(v), label: T.libre.nombreVat, value: v, validate: (x) => {
        const t = x.trim();
        return !t ? T.libre.escribeNombre : t.length > 24 ? T.libre.max24 : vats.some((o) => o.nombre !== v && o.nombre.toUpperCase() === t.toUpperCase()) ? T.libre.yaExiste(t) : null;
      } }))?.trim();
      if (!to || to === v) return;
      actualizar(p.id, { wb: { ...p.wb, vats: vats.map((o) => (o.nombre === v ? { ...o, nombre: to } : o)) } });
      onOpenVat(p.id, to);
    } },
    { label: T.libre.borrarX(v), onClick: () => { if (confirm(T.libre.confirmarBorrarVat(v, p.nombre))) actualizar(p.id, { wb: { ...p.wb, vats: (p.wb.vats ?? []).filter((o) => o.nombre !== v) } }); } },
  ];

  /** Carpeta «Bloques»: insertar, pegar y abrir la biblioteca */
  const menuCarpetaBloques = (p: Proyecto): MenuItem[] => [
    insertarObjeto(p),
    ...pegarItem(p),
    { sep: true, label: '' },
    { label: T.biblioteca.abrir, onClick: onBiblioteca },
  ];

  // lo que se importa suelto (.json, .awl) va a la carpeta del proyecto abierto
  const menuGeneral: MenuItem[] = [
    { label: T.libre.nuevaCarpetaMenu, onClick: nuevaCarpeta },
    { label: T.biblioteca.abrir, onClick: onBiblioteca },
    { sep: true, label: '' },
    { label: T.libre.importarClase, onClick: nuevaCarpeta },
    { label: T.libre.importarJson, onClick: async () => {
      const txt = await pickFile('.json,application/json');
      if (!txt) return;
      try {
        const d = JSON.parse(txt);
        if (!d.programa?.bloques) throw new Error(T.libre.noEsProyecto);
        const id = crear(nombreLibre(d.nombre ?? T.libre.importado, carpetaActual), migrarHwCargado(migrarHw(d.programa)), migrarVat(d.wb ?? emptyWbState()), carpetaActual);
        onOpen(id, 'OB1');
        toast(T.libre.proyectoImportado);
      } catch (e) { toast(T.libre.noSePudoImportar((e as Error).message)); }
    } },
    { label: T.libre.importarAwl, onClick: async () => {
      const txt = await pickFile('.awl,.AWL,.txt');
      if (!txt) return;
      try { const id = crear(nombreLibre(T.libre.fuenteImportada, carpetaActual), importAwlSource(txt), emptyWbState(), carpetaActual); onOpen(id, 'OB1'); toast(T.libre.fuenteImportadaAviso); } catch (e) { toast(T.libre.noSePudoImportar((e as Error).message)); }
    } },
  ];

  /** Un proyecto del explorador con su árbol (Equipo ▸ Hardware, Bloques) */
  const fila = (p: Proyecto) => {
    const isCur = p.id === actual;
    const expanded = isCur && !closed.has(p.id);
    const bloques = p.programa.bloques.map((b) => normBlockName(b.nombre));
    return (
      <div key={p.id}>
        <div className={`ex-folder ${isCur ? 'cur' : ''}`} role="button" tabIndex={0} data-guia={isCur ? 'proyecto' : undefined}
          onClick={() => { if (!isCur) onOpen(p.id, bloques[0] ?? 'OB1'); else setClosed((c) => { const n = new Set(c); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; }); }}
          onKeyDown={(e) => { if (e.key === 'Enter') onOpen(p.id, bloques[0] ?? 'OB1'); }}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: menuProyecto(p) }); }}
          title={p.nombre}>
          <Icon name={expanded ? 'down' : 'right'} size={12} />
          <Icon name="folder" size={17} stroke={2.1} className="ex-carpeta" />
          <span className="ex-name">{p.nombre}</span>
          <button className="btn small ghost icon ex-add" title={T.libre.crearBloqueTitulo} aria-label={T.libre.crearBloque}
            onClick={(e) => { e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, items: menuProyecto(p).slice(0, 4) }); }}><Icon name="plus" size={12} /></button>
        </div>
        {expanded && (
          <div className="ex-blocks">
            {/* Bloques: OB, FC, bloques de biblioteca y tablas de variables. Aquí se sueltan los bloques de la biblioteca */}
            <div className={`ex-sub ${soltar === p.id ? 'soltar' : ''}`} role="button" tabIndex={0} aria-expanded={!plegadas.has(`${p.id}:bloques`)} data-guia="bloques"
              title={soltar === p.id ? T.biblioteca.soltar : undefined}
              onClick={() => plegar(`${p.id}:bloques`)}
              onKeyDown={(e) => { if (e.key === 'Enter') plegar(`${p.id}:bloques`); else pegarTecla(p)(e); }}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: menuCarpetaBloques(p) }); }} {...dnd(p)}>
              <Icon name={plegadas.has(`${p.id}:bloques`) ? 'right' : 'down'} size={11} />
              <Icon name="folder" size={14} className="ex-sub-icono" />
              <span className="ex-sub-name">{T.libre.carpetaBloques}</span>
            </div>
            {!plegadas.has(`${p.id}:bloques`) && (
              <div className={`ex-sub-items ${soltar === p.id ? 'soltar' : ''}`} {...dnd(p)}>
                {bloques.map((b) => {
                  const lib = p.programa.bloques.find((x) => normBlockName(x.nombre) === b)?.biblioteca;
                  return (
                    <div key={b} className={`ex-block ${isCur && b === block ? 'cur' : ''}`} role="button" tabIndex={0} title={lib ? T.biblioteca.protegido(lib) : undefined}
                      onClick={() => onOpen(p.id, b)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(p.id, b); else pegarTecla(p)(e); }}
                      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: menuBloque(p, b) }); }}>
                      <span className="ex-bicon">{b.startsWith('OB') ? 'OB' : 'FC'}</span>
                      <span className="mono">{b}</span>
                      {lib && <Icon name="lock" size={11} className="ex-lock" />}
                      {lib ? <span className="faint ex-desc mono">{lib}</span> : BLOCK_DESC[b] && <span className="faint ex-desc">{BLOCK_DESC[b]}</span>}
                    </div>
                  );
                })}
                {(p.wb.vats ?? []).map((v, i) => (
                  <div key={`vat:${v.nombre}`} className="ex-block" role="button" tabIndex={0} title={T.libre.vatTitulo(v.nombre)} data-guia={i === 0 ? 'vat-fila' : undefined}
                    onClick={() => onOpenVat(p.id, v.nombre)} onKeyDown={(e) => { if (e.key === 'Enter') onOpenVat(p.id, v.nombre); }}
                    onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: menuVat(p, v.nombre) }); }}>
                    <span className="ex-bicon">VAT</span>
                    <span className="mono">{v.nombre}</span>
                    <span className="faint ex-desc">{T.libre.tablaDeVariables}</span>
                  </div>
                ))}
                {!bloques.includes('OB1') && (
                  <button className="btn small ex-create" onClick={() => crearBloque(p, 'OB1')}><Icon name="plus" size={12} />{T.libre.crearOb1Boton}</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  /** Una carpeta madre: se pliega y se despliega, su «+» crea un proyecto dentro y tiene su menú */
  const grupo = (nombre: string, dentro: Proyecto[]) => {
    const k = `grupo:${nombre}`;
    const abierta = !plegadas.has(k);
    const conActual = nombre === carpetaActual;
    return (
      <div key={k}>
        <div className={`ex-grupo ${conActual ? 'con-actual' : ''}`} role="button" tabIndex={0} aria-expanded={abierta} title={`${nombre} · ${T.libre.carpetaProyectos(dentro.length)}`}
          data-guia={conActual && !abierta ? 'carpeta' : undefined}
          onClick={() => plegar(k)} onKeyDown={(e) => { if (e.key === 'Enter') plegar(k); }}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: menuCarpeta(nombre, dentro) }); }}>
          <Icon name={abierta ? 'down' : 'right'} size={12} />
          <Icon name={abierta ? 'carpetaAbierta' : 'folder'} size={17} stroke={2.1} className="ex-grupo-icono carpeta-madre" />
          <span className="ex-name">{nombre}</span>
          <span className="ex-grupo-n">{dentro.length}</span>
          <button className="btn small icon ex-grupo-add" title={T.libre.nuevoProyectoEn(nombre)} aria-label={T.libre.nuevoProyectoEn(nombre)}
            onClick={(e) => { e.stopPropagation(); void nuevoProyectoEn(nombre); }}><Icon name="plus" size={14} stroke={2.8} /></button>
        </div>
        {abierta && (
          <div className="ex-grupo-items">
            {/* Hardware: la primera fila de la carpeta madre, para todos sus proyectos (doble clic, como siempre) */}
            <div className="ex-hw" role="button" tabIndex={0} title={T.libre.hardwareTitulo} data-guia={conActual ? 'hw-fila' : undefined}
              onDoubleClick={() => abrirHwCarpeta(nombre)} onKeyDown={(e) => { if (e.key === 'Enter') abrirHwCarpeta(nombre); }}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: [{ label: T.libre.abrirHardware, onClick: () => abrirHwCarpeta(nombre) }] }); }}>
              <IconoHardware />
              <span className="ex-hw-nombre">{T.libre.hardware}</span>
              <span className="faint ex-desc">{estadoHw(nombre)}</span>
            </div>
            {dentro.map(fila)}
            {!dentro.length && <button className="btn small ex-create" onClick={() => void nuevoProyectoEn(nombre)}><Icon name="plus" size={12} />{T.libre.crearProyectoBoton}</button>}
          </div>
        )}
      </div>
    );
  };

  /** Las carpetas madre en su orden, cada una con sus proyectos (y, por si llegara alguno suelto, al final) */
  const lista = () => [
    ...carpetas.map((c) => grupo(c, proyectos.filter((p) => p.carpeta === c))),
    ...proyectos.filter((p) => !p.carpeta).map(fila),
  ];

  return (
    <aside className="explorer" style={{ width }} aria-label={T.libre.proyectos}>
      <div className="explorer-head">
        <span>{T.libre.proyectos}</span>
        <span className="spacer" />
        <button className="btn small ex-nuevo" onClick={nuevaCarpeta} title={T.libre.nuevoTitulo} aria-label={T.libre.nuevo}>
          <span className="ex-nuevo-iconos"><Icon name="plus" size={11} stroke={2.8} className="ex-nuevo-mas" /><Icon name="folder" size={15} stroke={2.1} className="ex-nuevo-carpeta carpeta-madre" /></span>
          <span className="ex-nuevo-txt">{T.libre.nuevo}</span>
        </button>
        <button className="btn small ghost icon" onClick={onBiblioteca} title={T.biblioteca.abrir} aria-label={T.biblioteca.titulo}><Icon name="book" size={14} /></button>
        <button className="btn small ghost icon" onClick={(e) => setMenu({ x: e.clientX, y: e.clientY, items: menuGeneral })} aria-label={T.libre.masOpciones}><Icon name="dots" size={14} /></button>
        <button className="btn small ghost icon" onClick={onCollapse} title={T.libre.ocultarExplorador} aria-label={T.libre.ocultarExplorador}><Icon name="left" size={14} /></button>
      </div>
      <div className="explorer-list">
        {lista()}
      </div>
      <div className="explorer-foot faint">{T.libre.pie}</div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </aside>
  );
}

function ProjectWorkbench({ proj, block, onBlock, explorerHidden, onShowExplorer, senales, vatPedida, onVatAtendida, hwPedido, onHwAtendido }: {
  proj: Proyecto; block: string; onBlock: (b: string) => void; explorerHidden: boolean; onShowExplorer: () => void; senales: SenalesVentana;
  vatPedida: { nombre: string; n: number } | null; onVatAtendida: () => void; hwPedido: HwPedido | null; onHwAtendido: () => void;
}) {
  const { actualizar, fijarHwCarpeta } = useProjects();
  const id = proj.id;
  /** Cambios del programa; si cambia el hardware (guardar o cargar), es el de toda la carpeta madre */
  const cambiar = (p: Programa) => {
    actualizar(id, { programa: p });
    const antes = proj.programa;
    if (proj.carpeta && (JSON.stringify(p.hw) !== JSON.stringify(antes.hw) || JSON.stringify(p.hwCargado) !== JSON.stringify(antes.hwCargado))) {
      fijarHwCarpeta(proj.carpeta, { hw: p.hw, hwCargado: p.hwCargado });
    }
  };
  const sim = useWorkbenchSim(id, proj.programa, proj.wb);
  sim.defaultTipo = 'INT';
  return (
    <Workbench sim={sim} programa={proj.programa} onChange={cambiar}
      wbState={proj.wb} onWbState={(wb) => actualizar(id, { wb })} ioVariant="switches" layoutKey="libre" hardware senales={{ ...senales, nombre: proj.nombre }}
      block={block} onBlock={onBlock} vatVentanas proyecto={proj.nombre} vatPedida={vatPedida} onVatAtendida={onVatAtendida} hwPedido={hwPedido} onHwAtendido={onHwAtendido}
      title={(
        <span className="row" style={{ gap: 6 }}>
          {explorerHidden
            ? <button className="btn small icon abrir-proyectos" data-guia="abrir-proyectos" onClick={onShowExplorer} title={T.libre.mostrarExplorador} aria-label={T.libre.mostrarProyectos}><Icon name="folder" size={14} /></button>
            : <Icon name="folder" size={14} className="carpeta" />}
          <span title={proj.nombre}>{proj.nombre}</span>
        </span>
      )} />
  );
}
