import React, { useMemo, useState } from 'react';
import { Kpi, Bloque, Mini, fmt, fechaCorta } from '../ui.jsx';
import { TEMAS_CAP } from '../lib/modelo.js';
import { TablaTemas, ListaJornadas } from './Jornadas.jsx';

const NOMBRE_TEMA = Object.fromEntries(TEMAS_CAP);

export default function Capacitacion({ m }) {
  const cc = m.capacitacion.casa;
  const leido = cc.registros > 0;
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
      <section className="rejilla" aria-label="Capacitación casa a casa">
        <Kpi oscuro titulo="Capacitaciones casa a casa" valor={cc.capacitaciones} pendiente={!leido} origen="calculado"
          nota="Suma de temas recibidos por cada casa (máximo 4 por casa)" />
        <Kpi titulo="Casas capacitadas" valor={cc.casas} pendiente={!leido} origen="calculado" nota={leido ? `${fmt(cc.completas)} con los 4 temas` : 'Se calcula al leer las planillas'} />
        <Kpi titulo="Jornadas casa a casa" valor={cc.jornadas} origen="encontrado" nota="Sector + fecha con listado de asistencia" />
        <Kpi titulo="Personas capacitadas" valor={cc.personas} pendiente={!leido} origen="calculado" nota={leido ? `${fmt(cc.registros)} filas; las planillas por parejas de temas se cuentan una vez` : 'Por número de documento'} />
      </section>

      <Bloque titulo="Casa a casa por sector" id="cc-sector" nota={`${m.soportes.casasCerradas} casas cerradas con registro fotográfico (no son capacitaciones)`}>
        <div className="tabla-caja">
          <table>
            <thead><tr><th>Sector</th><th className="n">Jornadas</th><th className="n">Filas</th><th className="n">Casas capacitadas</th><th className="n">Capacitaciones</th><th className="n">Casas con 4 temas</th><th className="n">Jornadas sin leer</th></tr></thead>
            <tbody>
              {cc.porSector.map((s) => (
                <tr key={s.sector}>
                  <th scope="row" className="fila">{s.sector}</th>
                  <td className="n">{fmt(s.jornadas || 0)}</td>
                  <td className="n">{s.registros ? fmt(s.registros) : '—'}</td>
                  <td className="n">{s.casas ? fmt(s.casas) : '—'}</td>
                  <td className="n">{s.capacitaciones ? fmt(s.capacitaciones) : '—'}</td>
                  <td className="n">{s.casas ? fmt(s.completas) : '—'}</td>
                  <td className="n">{s.pendientes ? <span className="chip aviso">{s.pendientes}</span> : '0'}</td>
                </tr>
              ))}
              {!cc.porSector.length && <tr><td colSpan={7}>No hay jornadas casa a casa para este filtro.</td></tr>}
            </tbody>
          </table>
        </div>
      </Bloque>

      <Bloque titulo="Casas capacitadas" id="cc-casas" nota="Una fila por casa; los temas se unen entre planillas y fechas">
        {!leido ? (
          <p className="aviso-caja info">Las casas salen de la columna “Dirección / No. de casa” de las planillas. Carga los ZIP y lee las planillas en la pestaña Archivos.</p>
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
          { l: 'asistencias', n: m.capacitacion.grupal.asistencias, pend: m.capacitacion.grupal.jornadas > 0 && !m.capacitacion.grupal.registros },
          { l: 'personas únicas', n: m.capacitacion.grupal.personas, pend: m.capacitacion.grupal.jornadas > 0 && !m.capacitacion.grupal.registros },
          { l: 'Reglas del juego (E1 + PB2, una vez)', n: m.capacitacion.aparte.jornadas },
        ]} />
        <TablaTemas temas={grupalTemas} conCasas={false} />
      </Bloque>

      <Bloque titulo="Detalle de jornadas" id="cap-det">
        <ListaJornadas titulo="Casa a casa" eventos={cc.eventos} />
        <ListaJornadas titulo="Grupales" eventos={m.capacitacion.grupal.eventos} />
        <ListaJornadas titulo="Reglas del juego (aparte)" eventos={m.capacitacion.aparte.eventos} />
      </Bloque>
    </>
  );
}
