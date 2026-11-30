// Ventana del botón «Nuevo» del explorador: una carpeta madre nueva (con su primer proyecto) o los ejercicios de un
// proyecto de clase. Para importar se arrastra la carpeta del proyecto (o su .zip): se leen sus bloques, se convierten
// a AWL y se enseña la carpeta madre que se va a crear, con un proyecto por programa, para elegir su nombre y qué entra.
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Modal } from '../common/ui';
import { Icon } from '../common/Icon';
import { AwlHighlight } from '../common/AwlHighlight';
import { ErrorImportacion, importarProyectoClase, type ArchivoFuente, type ProgramaImportado, type ResultadoImportacion } from '../../core/importar/proyecto';
import { archivosDeInput, capturarSoltado } from './archivos';
import { nombreLibreEn } from '../../store/projects';
import { useSettings } from '../../store/settings';
import { T } from '../../i18n';

type Fase = 'inicio' | 'leyendo' | 'resultado';

const hayFicheros = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
const sinExtension = (n: string | undefined) => n?.replace(/\.(zip|s7p)$/i, '') || undefined;

interface Opciones {
  /** Nombre propuesto para la carpeta madre nueva y cómo se comprueba */
  nombreSugerido: string;
  validarNombre: (v: string) => string | null;
  /** Carpetas que ya hay en el explorador (el nombre de la nueva no puede repetirse) */
  carpetas: string[];
  /** Crear la carpeta madre (con su primer proyecto) */
  onCrear: (carpeta: string) => void;
  onImportar: (carpeta: string, programas: ProgramaImportado[]) => void;
}

/**
 * Abre la ventana en su propia raíz de React, como askText: al cerrarse se desmonta entera y se quita del documento,
 * así no deja nada en memoria (lo leído del proyecto, la vista previa…) ni escuchas puestas en el <body>.
 */
export function abrirNuevoProyecto(o: Opciones) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const cerrar = () => { root.unmount(); host.remove(); };
  root.render(<NuevoProyectoDialogo {...o} onCerrar={cerrar}
    onCrear={(n) => { cerrar(); o.onCrear(n); }}
    onImportar={(c, p) => { cerrar(); o.onImportar(c, p); }} />);
}

function NuevoProyectoDialogo({ nombreSugerido, validarNombre, carpetas, onCrear, onImportar, onCerrar }: Opciones & { onCerrar: () => void }) {
  const [nombre, setNombre] = useState(nombreSugerido);
  const errNombre = nombre.trim() ? validarNombre(nombre) : T.libre.escribeNombre;
  const [fase, setFase] = useState<Fase>('inicio');
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<ResultadoImportacion | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [carpeta, setCarpeta] = useState('');
  const [vista, setVista] = useState<string | null>(null);
  const [encima, setEncima] = useState(false);
  const inputCarpeta = useRef<HTMLInputElement>(null);
  const inputZip = useRef<HTMLInputElement>(null);
  /** Lectura en curso: si el usuario empieza otra, el resultado de la anterior se descarta */
  const turno = useRef(0);

  const errCarpeta = !carpeta.trim() ? T.libre.escribeNombre
    : carpetas.some((c) => c.trim().toLowerCase() === carpeta.trim().toLowerCase()) ? T.libre.yaHayCarpeta : null;
  const elegidos = res?.programas.filter((p) => marcados.has(p.clave)) ?? [];

  const leer = async (obtener: () => Promise<ArchivoFuente[]>, origen?: string) => {
    const t = ++turno.current;
    setError(null);
    setFase('leyendo');
    try {
      const archivos = await obtener();
      const r = await importarProyectoClase(archivos, { nemotecnia: useSettings.getState().nemotecnia, nombre: origen });
      if (t !== turno.current) return;
      setRes(r);
      setMarcados(new Set(r.programas.filter((p) => !p.vacio).map((p) => p.clave)));
      setCarpeta(nombreLibreEn(r.nombre, carpetas));
      setVista((r.programas.find((p) => !p.vacio) ?? r.programas[0])?.clave ?? null);
      setFase('resultado');
    } catch (e) {
      if (t !== turno.current) return;
      setFase('inicio');
      setError(e instanceof ErrorImportacion ? T.importar.error[e.motivo] : T.importar.errorLectura((e as Error).message));
    }
  };

  const volver = () => { turno.current++; setFase('inicio'); setRes(null); setError(null); };
  const marcar = (clave: string, si: boolean) => setMarcados((m) => { const n = new Set(m); if (si) n.add(clave); else n.delete(clave); return n; });
  const importar = () => { if (!errCarpeta && elegidos.length) onImportar(carpeta.trim(), elegidos); };
  const seleccionado = res?.programas.find((p) => p.clave === vista) ?? null;

  const pie = fase === 'resultado'
    ? (<>
      <button className="btn ghost" onClick={volver}><Icon name="left" size={13} />{T.importar.otro}</button>
      <span className="spacer" />
      <button className="btn" onClick={onCerrar}>{T.comun.cancelar}</button>
      <button className="btn primary" disabled={!!errCarpeta || !elegidos.length} onClick={importar}>{T.importar.importar(elegidos.length)}</button>
    </>)
    : <button className="btn" onClick={onCerrar}>{T.comun.cancelar}</button>;

  return (
    <>
      {/* selectores de carpeta y de .zip (ocultos; los abren los botones de la zona) */}
      <input ref={inputCarpeta} type="file" hidden data-testid="importar-carpeta" {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          const fs = e.target.files;
          if (fs?.length) {
            const lista = archivosDeInput(fs);
            void leer(async () => lista, sinExtension(lista[0].ruta.split('/')[0]));
          }
          e.target.value = '';
        }} />
      <input ref={inputZip} type="file" hidden accept=".zip,application/zip" data-testid="importar-zip"
        onChange={(e) => {
          const fs = e.target.files;
          if (fs?.length) {
            const lista = archivosDeInput(fs);
            void leer(async () => lista, sinExtension(fs[0].name));
          }
          e.target.value = '';
        }} />
      <Modal title={T.libre.nuevaCarpetaTitulo} onClose={onCerrar} width={fase === 'resultado' ? 980 : 640} footer={pie}>
        {fase !== 'resultado' ? (
          <div className="imp">
            <section className="imp-tarjeta">
              <h4><Icon name="folder" size={15} className="carpeta-madre" />{T.importar.vacioTitulo}</h4>
              <p className="faint">{T.importar.vacioTexto}</p>
              <div className="row imp-nombre">
                <input className="input" autoFocus value={nombre} aria-label={T.libre.nombreDeCarpeta} onChange={(e) => setNombre(e.target.value)}
                  onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter' && !errNombre) onCrear(nombre.trim()); }} />
                <button className="btn primary" disabled={!!errNombre} onClick={() => onCrear(nombre.trim())}>{T.libre.crear}</button>
              </div>
              {errNombre && nombre.trim() && <div className="err-text imp-msg">{errNombre}</div>}
            </section>

            <div className="imp-o"><span>{T.importar.o}</span></div>

            <section className="imp-tarjeta">
              <h4><Icon name="upload" size={15} />{T.importar.titulo}</h4>
              <p className="faint">{T.importar.texto}</p>
              <div className={`imp-zona ${encima ? 'encima' : ''} ${fase === 'leyendo' ? 'leyendo' : ''}`} data-testid="zona-importar"
                onDragEnter={(e) => { if (hayFicheros(e)) { e.preventDefault(); setEncima(true); } }}
                onDragOver={(e) => { if (!hayFicheros(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!encima) setEncima(true); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false); }}
                onDrop={(e) => {
                  if (!hayFicheros(e)) return;
                  e.preventDefault();
                  setEncima(false);
                  if (fase === 'leyendo') return;
                  const origen = sinExtension(e.dataTransfer.files[0]?.name);
                  void leer(capturarSoltado(e.dataTransfer), origen);
                }}>
                {fase === 'leyendo' ? (
                  <><span className="imp-girando" aria-hidden="true" /><span>{T.importar.leyendo}</span></>
                ) : (
                  <>
                    <Icon name="upload" size={30} stroke={1.6} className="imp-zona-icono" />
                    <span className="imp-zona-texto">{encima ? T.importar.soltarYa : T.importar.soltar}</span>
                    <span className="row imp-zona-botones">
                      <button className="btn small" onClick={() => inputCarpeta.current?.click()}><Icon name="folder" size={13} />{T.importar.elegirCarpeta}</button>
                      <button className="btn small" onClick={() => inputZip.current?.click()}><Icon name="abrir" size={13} />{T.importar.elegirZip}</button>
                    </span>
                  </>
                )}
              </div>
              {error && <div className="err-text imp-msg" role="alert">{error}</div>}
              <p className="faint imp-local"><Icon name="lock" size={11} />{T.importar.local}</p>
            </section>
          </div>
        ) : res && (
          <div className="imp-res">
            <div className="imp-lista">
              <div className="imp-carpeta">
                <Icon name="down" size={12} />
                <Icon name="folder" size={18} stroke={2.1} className="imp-carpeta-icono carpeta-madre" />
                <input className="input" value={carpeta} aria-label={T.importar.carpeta} onChange={(e) => setCarpeta(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') importar(); }} />
              </div>
              {errCarpeta && <div className="err-text imp-msg">{errCarpeta}</div>}
              <div className="imp-encontrados faint">
                <span>{T.importar.encontrados(res.programas.length)}</span>
                <span className="spacer" />
                <button className="btn small ghost" onClick={() => setMarcados(new Set(res.programas.map((p) => p.clave)))}>{T.importar.todos}</button>
                <button className="btn small ghost" onClick={() => setMarcados(new Set())}>{T.importar.ninguno}</button>
              </div>
              <div className="imp-progs" role="list">
                {res.programas.map((p) => (
                  <div key={p.clave} role="listitem" className={`imp-prog ${vista === p.clave ? 'sel' : ''} ${marcados.has(p.clave) ? '' : 'fuera'}`}
                    onClick={() => setVista(p.clave)}>
                    <input type="checkbox" checked={marcados.has(p.clave)} aria-label={p.nombre}
                      onClick={(e) => e.stopPropagation()} onChange={(e) => marcar(p.clave, e.target.checked)} />
                    <Icon name="folder" size={15} className="imp-prog-icono" />
                    <span className="imp-prog-texto">
                      <span className="imp-prog-nombre">{p.nombre}</span>
                      <span className="imp-prog-info faint">
                        {p.vacio ? T.importar.vacio : `${p.bloques.filter((b) => !b.omitido).map((b) => b.nombre).join(' · ')} · ${T.importar.instr(p.instrucciones)}`}
                      </span>
                    </span>
                    <Estado p={p} />
                  </div>
                ))}
              </div>
            </div>
            <div className="imp-vista" aria-label={T.importar.vistaPrevia}>
              {seleccionado ? <Vista p={seleccionado} /> : null}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function Estado({ p }: { p: ProgramaImportado }) {
  if (p.vacio) return null;
  return (
    <span className="imp-estado">
      {p.avisos.length > 0 && <span className="imp-avisos" title={p.avisos.join('\n')}><Icon name="alert" size={13} />{p.avisos.length}</span>}
      {p.nErrores
        ? <span className="imp-mal" title={p.errores.join('\n')}>{T.importar.errores(p.nErrores)}</span>
        : <span className="imp-bien" title={T.importar.listo}><Icon name="check" size={13} /></span>}
    </span>
  );
}

function Vista({ p }: { p: ProgramaImportado }) {
  const lenguaje = new Map(p.bloques.map((b) => [b.nombre, b.lenguaje]));
  return (
    <>
      <div className="imp-vista-cab">
        <span className="imp-vista-nombre">{p.nombre}</span>
        <span className="faint">{T.importar.vistaPrevia}</span>
      </div>
      {(p.avisos.length > 0 || p.errores.length > 0) && (
        <div className="imp-notas">
          {p.errores.map((e, i) => <div key={`e${i}`} className="imp-nota mal"><Icon name="x" size={12} /><span>{e}</span></div>)}
          {p.avisos.map((a, i) => <div key={`a${i}`} className="imp-nota"><Icon name="alert" size={12} /><span>{a}</span></div>)}
        </div>
      )}
      {p.vacio ? <p className="faint">{T.importar.sinCodigo}</p> : p.programa.bloques.map((b) => {
        const l = lenguaje.get(b.nombre);
        return (
          <section key={b.nombre} className="imp-bloque">
            <h5>
              <span className="mono">{b.nombre}</span>
              {b.comentario && <span className="imp-bloque-titulo">{b.comentario}</span>}
              {l && l !== 'AWL' && <span className="imp-lenguaje">{T.importar.escritoEn(T.importar.lenguajes[l] ?? l)}</span>}
            </h5>
            {b.biblioteca ? <p className="faint">{T.biblioteca.protegido(b.biblioteca)}</p> : b.segmentos.map((s, i) => s.lang === 'AWL' && (
              <div key={s.id} className="imp-seg">
                <div className="imp-seg-titulo">{T.seg.segmento(i + 1)}{s.titulo ? `: ${s.titulo}` : ''}</div>
                {s.comentario && <div className="imp-seg-com faint">{s.comentario}</div>}
                {s.awl.trim() ? <AwlHighlight code={s.awl} /> : null}
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}
