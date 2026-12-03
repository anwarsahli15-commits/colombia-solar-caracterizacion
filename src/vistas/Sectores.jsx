import React from 'react';
import { Bloque, BarrasApiladas, Leyenda, fmt, COLOR_SUB } from '../ui.jsx';

export default function Sectores({ m, elegir }) {
  const eventos = m.eventosMes; // todos los sectores, solo el mes elegido
  return (
    <>
      <Bloque titulo="Comparación entre sectores" id="cmp" nota="Jornadas por subcomponente">
        <Leyenda />
        <BarrasApiladas filas={m.sectores} />
      </Bloque>
      <div className="rejilla" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(380px, 100%), 1fr))' }}>
        {m.sectores.map((s) => {
          const evs = eventos.filter((e) => e.sectores.includes(s.sector));
          const temas = {};
          for (const e of evs) {
            const k = `${e.sub}|${e.tema}`;
            if (!temas[k]) temas[k] = { sub: e.sub, tema: e.tema, j: 0, a: 0, leidas: 0 };
            temas[k].j += 1;
            temas[k].a += e.asistencias;
            if (e.registros) temas[k].leidas += 1;
          }
          const filas = Object.values(temas).sort((a, b) => a.sub.localeCompare(b.sub) || b.j - a.j);
          return (
            <section className="bloque" key={s.sector} aria-labelledby={`sec-${s.sector}`}>
              <div className="bloque-cab">
                <h2 id={`sec-${s.sector}`}>{s.sector}</h2>
                <button type="button" className="btn sec" onClick={() => elegir(s.sector)}>Filtrar tablero por {s.sector}</button>
              </div>
              <div className="mini">
                <div><div className="n">{fmt(s.total)}</div><div className="l">jornadas</div></div>
                {['8.1', '8.2', '8.3'].map((k) => <div key={k}><div className="n" style={{ color: k === '8.3' ? '#0E5568' : COLOR_SUB[k] }}>{fmt(s[k])}</div><div className="l">{k}</div></div>)}
                <div>{s.asistencias ? <div className="n">{fmt(s.asistencias)}</div> : <div className="n pend">al leer</div>}<div className="l">asistencias</div></div>
                <div>{s.personas ? <div className="n">{fmt(s.personas)}</div> : <div className="n pend">al leer</div>}<div className="l">personas únicas</div></div>
              </div>
              <div className="tabla-caja">
                <table>
                  <thead><tr><th>Sub.</th><th>Tema</th><th className="n">Jornadas</th><th className="n">Asistencias</th></tr></thead>
                  <tbody>
                    {filas.map((t) => (
                      <tr key={t.sub + t.tema}>
                        <td><span className={`chip s${t.sub.replace('.', '')}`}>{t.sub}</span></td>
                        <td>{t.tema}</td>
                        <td className="n">{fmt(t.j)}</td>
                        <td className="n">{t.leidas ? fmt(t.a) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
