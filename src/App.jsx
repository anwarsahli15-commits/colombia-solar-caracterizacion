import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { construirModelo, ORDEN_SECTORES } from './lib/modelo.js';
import * as db from './lib/db.js';
import Resumen from './vistas/Resumen.jsx';
import SubVista from './vistas/SubVista.jsx';
import Capacitacion from './vistas/Capacitacion.jsx';
import Sectores from './vistas/Sectores.jsx';
import BotonSoportes from './vistas/BotonSoportes.jsx';
import EnlaceSharePoint from './vistas/EnlaceSharePoint.jsx';
import { mesLargo } from './lib/soportes.js';
const Archivos = lazy(() => import('./vistas/Archivos.jsx')); // carga pdf.js y zip.js solo al usarlos
const Verificacion = lazy(() => import('./vistas/Verificacion.jsx'));

const TABS = [
  ['resumen', 'Resumen general'],
  ['socializacion', '8.1 Socialización y sensibilización'],
  ['capacitacion', '8.2 Capacitación'],
  ['divulgacion', '8.3 Divulgación'],
  ['sectores', 'Sectores'],
  ['verificacion', 'Verificación'],
  ['archivos', 'Archivos y carga'],
];

// Pestaña y sector viven en la URL (#/capacitacion?sector=PB1) para compartir y volver.
function leerHash() {
  const [ruta, qs] = window.location.hash.replace(/^#\/?/, '').split('?');
  const p = new URLSearchParams(qs || '');
  return { tab: TABS.some(([k]) => k === ruta) ? ruta : 'resumen', sector: p.get('sector') || 'Todos', mes: p.get('mes') || 'Todos' };
}

export default function App() {
  const [nav, setNav] = useState(leerHash);
  const [registros, setRegistros] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [conteo, setConteo] = useState(null);
  const contando = React.useRef(false);

  const recargar = useCallback(async () => setRegistros(await db.todosActualizados()), []);
  useEffect(() => {
    recargar().finally(() => setCargando(false));
    const f = () => setNav(leerHash());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, [recargar]);

  // Cuenta los asistentes de las listas cargadas que aún no tienen conteo. Corre en segundo plano
  // y el tablero se actualiza cada 10 listas.
  const contarPendientes = useCallback(async () => {
    if (contando.current) return;
    contando.current = true;
    try {
      const { porContar, contarArchivos } = await import('./lib/procesar.js');
      const lista = porContar(await db.todos());
      if (!lista.length) return;
      setConteo({ enCurso: true, hechos: 0, archivos: lista.length, filas: 0, actual: '' });
      let ultimo = 0;
      await contarArchivos(lista, {
        onProgreso: (p) => {
          setConteo({ ...p, enCurso: true });
          if (p.hechos - ultimo >= 10) { ultimo = p.hechos; recargar(); }
        },
      });
      setConteo((c) => ({ ...c, enCurso: false }));
      await recargar();
    } finally {
      contando.current = false;
    }
  }, [recargar]);

  const consulta = (sector, mes) => {
    const q = new URLSearchParams();
    if (sector && sector !== 'Todos') q.set('sector', sector);
    if (mes && mes !== 'Todos') q.set('mes', mes);
    const t = q.toString();
    return t ? `?${t}` : '';
  };
  const ir = (tab, sector = nav.sector, mes = nav.mes, arriba = true) => {
    window.location.hash = `/${tab}${consulta(sector, mes)}`;
    if (arriba) window.scrollTo({ top: 0 });
  };
  const m = useMemo(() => construirModelo(registros, nav.sector, nav.mes), [registros, nav.sector, nav.mes]);
  const subDeTab = { socializacion: '8.1', capacitacion: '8.2', divulgacion: '8.3' }[nav.tab] || null;
  const sectoresDisponibles = ['Todos', ...ORDEN_SECTORES.filter((s) => m.sectores.some((x) => x.sector === s))];
  const ultimo = registros.reduce((a, r) => (r.ultimaVez > a ? r.ultimaVez : a), '');
  const vacio = !cargando && registros.length === 0;

  return (
    <>
      <a className="saltar" href="#contenido">Saltar al contenido</a>
      <header className="cab">
        <div className="cab-in">
          <div className="marca">
            <img src={`${import.meta.env.BASE_URL}logo-gecelca.png`} alt="GECELCA" width="150" height="37" />
            <div className="txt">
              <div className="sobre">Programa Colombia Solar · Contrato GGC-2144-2025</div>
              <h1>Componente 8 · Tablero de seguimiento</h1>
            </div>
          </div>
          <div className="cab-acciones">
            <EnlaceSharePoint />
            {nav.tab !== 'archivos' && <a className="btn" href="#/archivos">Cargar ZIP del consorcio</a>}
          </div>
        </div>
        <nav className="tabs" aria-label="Secciones">
          {TABS.map(([k, l]) => (
            <a key={k} className="tab" href={`#/${k}${consulta(nav.sector, nav.mes)}`} aria-current={nav.tab === k ? 'page' : undefined}>{l}</a>
          ))}
        </nav>
      </header>

      <main id="contenido" tabIndex={-1}>
        {nav.tab !== 'archivos' && !vacio && (
          <div className="fila-filtros" role="group" aria-label="Filtrar por sector">
            <span className="lbl">Sector</span>
            {sectoresDisponibles.map((s) => (
              <button key={s} type="button" className="pastilla" aria-pressed={nav.sector === s} onClick={() => ir(nav.tab, s, nav.mes, false)}>{s}</button>
            ))}
            <label className="mes-sel">
              <span className="lbl">Mes</span>
              <select value={nav.mes} onChange={(e) => ir(nav.tab, nav.sector, e.target.value, false)}>
                <option value="Todos">Todos los meses</option>
                {m.mesesDisponibles.map((x) => <option key={x} value={x}>{mesLargo(x).replace(/^./, (c) => c.toUpperCase())}</option>)}
              </select>
            </label>
            <span className="corte">{registros.length.toLocaleString('es-CO')} archivos únicos{ultimo ? ` · última carga ${new Date(ultimo).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</span>
          </div>
        )}

        {conteo?.enCurso && nav.tab !== 'archivos' && (
          <div className="aviso-caja info" role="status">
            Contando asistentes: {conteo.hechos} de {conteo.archivos} listas · {conteo.filas.toLocaleString('es-CO')} filas hasta ahora. Los números se actualizan solos.
            <span className="progreso" style={{ display: 'block', marginTop: 8 }}><span style={{ transform: `scaleX(${conteo.archivos ? conteo.hechos / conteo.archivos : 0})` }} /></span>
          </div>
        )}
        {nav.tab !== 'archivos' && !vacio && !cargando && (
          <div className="fila-filtros">
            <span className="nota">Viendo: <strong>{nav.sector === 'Todos' ? 'todos los sectores' : nav.sector}</strong> · <strong>{mesLargo(nav.mes)}</strong></span>
            <BotonSoportes registros={registros} sector={nav.sector} mes={nav.mes} sub={subDeTab} />
            {nav.tab !== 'verificacion' && <a className="btn sec" href={`#/verificacion${consulta(nav.sector, nav.mes)}`}>Verificar estos números</a>}
          </div>
        )}

        {cargando && <p className="nota">Abriendo los datos guardados en este navegador…</p>}

        {vacio && nav.tab !== 'archivos' && (
          <section className="bloque vacio">
            <h2>Todavía no hay archivos cargados</h2>
            <p>Carga los ZIP que entrega el consorcio. El tablero clasifica cada archivo por subcomponente, tema, sector y fecha, y cuenta las jornadas; luego puede leer las listas de asistencia.</p>
            <a className="btn" href="#/archivos">Ir a cargar los ZIP</a>
          </section>
        )}

        {!cargando && !vacio && nav.tab === 'resumen' && <Resumen m={m} ir={(t) => ir(t)} elegirMes={(x) => ir(nav.tab, nav.sector, x === nav.mes ? 'Todos' : x, false)} />}
        {!cargando && !vacio && nav.tab === 'socializacion' && <SubVista m={m} sub="8.1" elegirMes={(x) => ir(nav.tab, nav.sector, x === nav.mes ? 'Todos' : x, false)} />}
        {!cargando && !vacio && nav.tab === 'capacitacion' && <Capacitacion m={m} recargar={recargar} registros={registros} sector={nav.sector} mes={nav.mes} />}
        {!cargando && !vacio && nav.tab === 'divulgacion' && <SubVista m={m} sub="8.3" elegirMes={(x) => ir(nav.tab, nav.sector, x === nav.mes ? 'Todos' : x, false)} />}
        {!cargando && !vacio && nav.tab === 'sectores' && <Sectores m={m} elegir={(s) => ir('resumen', s)} />}
        {!cargando && !vacio && nav.tab === 'verificacion' && (
          <Suspense fallback={<p className="nota">Cargando verificación…</p>}>
            <Verificacion registros={registros} sector={nav.sector} mes={nav.mes} recargar={recargar} />
          </Suspense>
        )}
        {!cargando && nav.tab === 'archivos' && (
          <Suspense fallback={<p className="nota">Cargando herramientas de lectura…</p>}>
            <Archivos registros={registros} recargar={recargar} m={m} conteo={conteo} contarPendientes={contarPendientes} />
          </Suspense>
        )}
      </main>
      <footer className="pie">
        GECELCA · Gerencia de Sistemas de Gestión. Los datos y las planillas se procesan solo en este navegador, sin IA y sin enviarse a ningún servidor. Reglas de conteo: guía de lectura de archivos del programa.
      </footer>
    </>
  );
}
