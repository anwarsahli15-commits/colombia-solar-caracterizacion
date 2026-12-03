import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { construirModelo, ORDEN_SECTORES } from './lib/modelo.js';
import { estadoSesion } from './lib/servidor.js';
import * as db from './lib/db.js';
import Resumen from './vistas/Resumen.jsx';
import SubVista from './vistas/SubVista.jsx';
import Capacitacion from './vistas/Capacitacion.jsx';
import Sectores from './vistas/Sectores.jsx';
const Archivos = lazy(() => import('./vistas/Archivos.jsx')); // carga pdf.js y zip.js solo al usarlos

const TABS = [
  ['resumen', 'Resumen general'],
  ['socializacion', '8.1 Socialización y sensibilización'],
  ['capacitacion', '8.2 Capacitación'],
  ['divulgacion', '8.3 Divulgación'],
  ['sectores', 'Sectores'],
  ['archivos', 'Archivos y carga'],
];

// Pestaña y sector viven en la URL (#/capacitacion?sector=PB1) para compartir y volver.
function leerHash() {
  const [ruta, qs] = window.location.hash.replace(/^#\/?/, '').split('?');
  const p = new URLSearchParams(qs || '');
  return { tab: TABS.some(([k]) => k === ruta) ? ruta : 'resumen', sector: p.get('sector') || 'Todos' };
}

export default function App() {
  const [nav, setNav] = useState(leerHash);
  const [registros, setRegistros] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [sesion, setSesion] = useState({ configurado: false, sesion: false });

  const recargar = useCallback(async () => setRegistros(await db.todos()), []);
  useEffect(() => {
    recargar().finally(() => setCargando(false));
    estadoSesion().then(setSesion);
    const f = () => setNav(leerHash());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, [recargar]);

  const ir = (tab, sector = nav.sector) => {
    window.location.hash = `/${tab}${sector && sector !== 'Todos' ? `?sector=${encodeURIComponent(sector)}` : ''}`;
    window.scrollTo({ top: 0 });
  };
  const m = useMemo(() => construirModelo(registros, nav.sector), [registros, nav.sector]);
  const sectoresDisponibles = ['Todos', ...ORDEN_SECTORES.filter((s) => m.sectores.some((x) => x.sector === s))];
  const ultimo = registros.reduce((a, r) => (r.ultimaVez > a ? r.ultimaVez : a), '');
  const vacio = !cargando && registros.length === 0;

  return (
    <>
      <a className="saltar" href="#contenido">Saltar al contenido</a>
      <header className="cab">
        <div className="cab-in">
          <div className="marca">
            <img src="/logo-gecelca.png" alt="GECELCA" width="150" height="37" />
            <div className="txt">
              <div className="sobre">Programa Colombia Solar · Contrato GGC-2144-2025</div>
              <h1>Componente 8 · Tablero de seguimiento</h1>
            </div>
          </div>
          {nav.tab !== 'archivos' && <a className="btn" href="#/archivos">Cargar ZIP del consorcio</a>}
        </div>
        <nav className="tabs" aria-label="Secciones">
          {TABS.map(([k, l]) => (
            <a key={k} className="tab" href={`#/${k}${nav.sector !== 'Todos' ? `?sector=${encodeURIComponent(nav.sector)}` : ''}`} aria-current={nav.tab === k ? 'page' : undefined}>{l}</a>
          ))}
        </nav>
      </header>

      <main id="contenido" tabIndex={-1}>
        {nav.tab !== 'archivos' && !vacio && (
          <div className="fila-filtros" role="group" aria-label="Filtrar por sector">
            <span className="lbl">Sector</span>
            {sectoresDisponibles.map((s) => (
              <button key={s} type="button" className="pastilla" aria-pressed={nav.sector === s} onClick={() => ir(nav.tab, s)}>{s}</button>
            ))}
            <span className="corte">{registros.length.toLocaleString('es-CO')} archivos únicos{ultimo ? ` · última carga ${new Date(ultimo).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</span>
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

        {!cargando && !vacio && nav.tab === 'resumen' && <Resumen m={m} ir={(t) => ir(t)} />}
        {!cargando && !vacio && nav.tab === 'socializacion' && <SubVista m={m} sub="8.1" />}
        {!cargando && !vacio && nav.tab === 'capacitacion' && <Capacitacion m={m} />}
        {!cargando && !vacio && nav.tab === 'divulgacion' && <SubVista m={m} sub="8.3" />}
        {!cargando && !vacio && nav.tab === 'sectores' && <Sectores m={m} elegir={(s) => ir('resumen', s)} />}
        {!cargando && nav.tab === 'archivos' && (
          <Suspense fallback={<p className="nota">Cargando herramientas de lectura…</p>}>
            <Archivos registros={registros} recargar={recargar} sesion={sesion} setSesion={setSesion} m={m} />
          </Suspense>
        )}
      </main>
      <footer className="pie">
        GECELCA · Gerencia de Sistemas de Gestión. Los datos se guardan solo en este navegador; las planillas se leen en el servidor sin almacenarse. Reglas de conteo: guía de lectura de archivos del programa.
      </footer>
    </>
  );
}
