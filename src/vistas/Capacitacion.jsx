import React, { Suspense, lazy, useMemo, useState } from 'react';
import * as db from '../lib/db.js';
import { Kpi, Bloque, Mini, fmt, fechaCorta } from '../ui.jsx';
import { TEMAS_CAP } from '../lib/modelo.js';
import { TablaTemas, ListaJornadas } from './Jornadas.jsx';

const NOMBRE_TEMA = Object.fromEntries(TEMAS_CAP);
const RevisionCapacitacion = lazy(() => import('./RevisionCapacitacion.jsx'));

export default function Capacitacion({ m, recargar, registros = [], sector = 'Todos', mes = 'Todos' }) {
  const cc = m.capacitacion.casa;
  const leido = true;
  const conNombres = cc.casasLista.length > 0;
  const [q, setQ] = useState('');
  const [soloIncompletas, setSoloIncompletas] = useState(false);
  const casas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return cc.casasLista.filter((c) => (!soloIncompletas || c.temas.length < 4)
      && (!t || `${c.sector} ${c.casa} ${c.texto} ${c.personas.join(' ')}`.toLowerCase().includes(t)));
  }, [cc.casasLista, q, soloIncompletas]);
  const grupalTemas = m.temas.filter((t) => t.sub === '8.2' && t.modalidad !== 'casa' && t.modalidad !== 'interna');

  return (
    <>
      <Suspense fallback={<p className="nota">Cargando la revisión de soportes…</p>}>
        <RevisionCapacitacion registros={registros} sector={sector} mes={mes} recargar={recargar} />
      </Suspense>
      <section className="rejilla" aria-label="Capacitación casa a casa">
        <Kpi oscuro titulo="Capacitaciones casa a casa" valor={cc.capacitaciones} pendiente={!leido} origen="calculado"
          nota="Suma de temas recibidos por cada casa (máximo 4 por casa)" />
        <Kpi titulo="Casas capacitadas" valor={cc.casas} origen="calculado" nota={cc.sinNumero ? `${fmt(cc.sinNumero)} sin número de casa (pendiente escribirlo)` : `${fmt(cc.completas)} con los 4 temas`} />
        <Kpi titulo="Jornadas casa a casa" valor={cc.jornadas} origen="encontrado" nota="Sector + fecha con listado de asistencia" />
        <Kpi titulo="Asistentes casa a casa" valor={cc.asistencias} origen="calculado" nota={`${fmt(cc.registros)} filas; las planillas por parejas de temas se cuentan una vez`} />
      </section>

      <Bloque titulo="Casa a casa por sector" id="cc-sector" nota={`${m.soportes.casasCerradas} casas cerradas con registro fotográfico (no son capacitaciones)`}>
        <div className="tabla-caja">
          <table>
            <thead><tr><th>Sector</th><th className="n">Jornadas</th><th className="n">Asistentes</th><th className="n">Casas capacitadas</th><th className="n">Capacitaciones</th><th className="n">Casas con 4 temas</th><th className="n">Jornadas sin contar</th></tr></thead>
            <tbody>
              {cc.porSector.map((s) => (
                <tr key={s.sector}>
                  <th scope="row" className="fila">{s.sector}</th>
                  <td className="n">{fmt(s.jornadas || 0)}</td>
                  <td className="n">{fmt(s.asistencias || 0)}</td>
                  <td className="n">{fmt(s.casas)}</td>
                  <td className="n">{fmt(s.capacitaciones)}</td>
                  <td className="n">{fmt(s.completas)}</td>
                  <td className="n">{s.pendientes ? <span className="chip aviso">{s.pendientes}</span> : '0'}</td>
                </tr>
              ))}
              {!cc.porSector.length && <tr><td colSpan={7}>No hay jornadas casa a casa para este filtro.</td></tr>}
            </tbody>
          </table>
        </div>
      </Bloque>

      <Bloque titulo="Casas sin número de casa" id="cc-sin" nota="Se cuentan como casa capacitada; escribe el número para completar el registro">
        {conNombres ? (
          cc.casasLista.filter((c) => c.sinNumero).length ? (
            <div className="tabla-caja" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>Sector</th><th>Persona</th><th>Documento</th><th>Fecha</th><th>Lista · pág.</th><th>Número de casa</th></tr></thead>
                <tbody>
                  {cc.casasLista.filter((c) => c.sinNumero).flatMap((c) => c.refs.map((ref) => (
                    <tr key={`${ref.fp}-${ref.pagina}-${ref.j}`}>
                      <td>{c.sector}</td>
                      <td>{ref.nombre || '—'}</td>
                      <td className="num">{ref.documento ? `••••${ref.documento.slice(-4)}` : '—'}</td>
                      <td className="num">{c.fechas.map(fechaCorta).join(', ')}</td>
                      <td className="nota">{ref.archivo} · {ref.pagina}</td>
                      <td>
                        <form className="btn-fila" onSubmit={async (e) => { e.preventDefault(); await db.corregirCasa(ref.fp, ref.pagina, ref.j, e.currentTarget.elements.casa.value); await recargar(); }}>
                          <label className="sr" htmlFor={`casa-${ref.fp}-${ref.pagina}-${ref.j}`}>Número de casa de {ref.nombre || 'esta fila'}</label>
                          <input id={`casa-${ref.fp}-${ref.pagina}-${ref.j}`} name="casa" type="text" inputMode="numeric" placeholder="Ej. 104" style={{ width: 110 }} required />
                          <button className="btn sec" type="submit">Guardar</button>
                        </form>
                      </td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          ) : <p className="aviso-caja ok">Todas las casas leídas tienen número.</p>
        ) : (
          <p className="aviso-caja aviso">El tablero cuenta {fmt(cc.casasEstimadas)} casas por filas diligenciadas y auditadas (cada fila es una casa visitada con los 4 temas). El número de casa escrito a mano no se transcribe automáticamente; las hojas repetidas sí se descartan. Las páginas dudosas se revisan en la pestaña <a href="#/verificacion?sub=8.2">Verificación</a>.</p>
        )}
      </Bloque>

      <Bloque titulo="Casas capacitadas" id="cc-casas" nota="Una fila por casa; los temas se unen entre planillas y fechas">
        {!conNombres ? (
          <p className="aviso-caja info">Las casas se cuentan por filas diligenciadas y auditadas: cada fila es una casa visitada con los 4 temas. Las páginas dudosas se revisan en la pestaña Verificación.</p>
        ) : (
          <>
            <div className="btn-fila">
              <label className="campo" style={{ flex: '1 1 260px' }}>Buscar casa, sector o persona
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej. 104, PB1, Rangel" />
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginTop: 22 }}>
                <input type="checkbox" checked={soloIncompletas} onChange={(e) => setSoloIncompletas(e.target.checked)} /> Solo casas con menos de 4 temas
              </label>
            </div>
            <p className="nota">{fmt(casas.length)} de {fmt(cc.casasLista.length)} casas</p>
            <div className="tabla-caja" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>Sector</th><th>Casa</th><th>Temas</th><th className="n">Capacitaciones</th><th>Fechas</th><th>Personas</th></tr></thead>
                <tbody>
                  {casas.slice(0, 800).map((c) => (
                    <tr key={c.clave}>
                      <td>{c.sector}</td>
                      <td className="num" title={c.texto}>{c.casa}</td>
                      <td>{c.temas.map((t) => <span className="chip s82" key={t}>{NOMBRE_TEMA[t]}</span>)}</td>
                      <td className="n">{c.temas.length}</td>
                      <td className="num">{c.fechas.map(fechaCorta).join(', ')}</td>
                      <td>{c.personas.slice(0, 3).join(', ')}{c.personas.length > 3 ? ` +${c.personas.length - 3}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Bloque>

      <Bloque titulo="Capacitaciones grupales" id="cap-grupal" nota="Sesiones por tema en salón o espacio común; Reglas del juego va aparte">
        <Mini items={[
          { l: 'jornadas grupales', n: m.capacitacion.grupal.jornadas },
          { l: 'asistentes', n: m.capacitacion.grupal.asistencias },
          { l: 'asistentes Reglas del juego (E1 + PB2, una vez)', n: m.capacitacion.aparte.asistencias },
        ]} />
        <TablaTemas temas={grupalTemas} conCasas={false} conPersonas={m.hayLecturaIA} />
      </Bloque>

      <Bloque titulo="Detalle de jornadas" id="cap-det">
        <ListaJornadas titulo="Casa a casa" eventos={cc.eventos} />
        <ListaJornadas titulo="Grupales" eventos={m.capacitacion.grupal.eventos} />
        <ListaJornadas titulo="Reglas del juego (aparte)" eventos={m.capacitacion.aparte.eventos} />
      </Bloque>
    </>
  );
}
