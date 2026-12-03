import React, { useState } from 'react';
import { fmt, fechaCorta, enmascarar } from '../ui.jsx';

export function TablaTemas({ temas, conCasas = true }) {
  if (!temas.length) return <p className="nota">No hay jornadas para este filtro.</p>;
  return (
    <div className="tabla-caja">
      <table>
        <caption className="sr">Indicadores por tema</caption>
        <thead>
          <tr>
            <th scope="col">Tema</th><th scope="col">Código</th><th scope="col">Sectores</th>
            <th scope="col" className="n">Jornadas</th><th scope="col" className="n">Filas</th>
            <th scope="col" className="n">Asistencias</th><th scope="col" className="n">Personas únicas</th>
            {conCasas && <th scope="col" className="n">Casas únicas</th>}
            <th scope="col" className="n">Sin leer</th>
          </tr>
        </thead>
        <tbody>
          {temas.map((t) => (
            <tr key={t.sub + t.tema}>
              <th scope="row" className="fila">{t.tema}</th>
              <td>{t.codigo || '—'}</td>
              <td>{t.sectores.map((s) => <span className="chip" key={s}>{s}</span>)}</td>
              <td className="n">{fmt(t.jornadas)}</td>
              <td className="n">{t.registros ? fmt(t.registros) : '—'}</td>
              <td className="n">{t.registros ? fmt(t.asistencias) : '—'}</td>
              <td className="n">{t.registros ? fmt(t.personas) : '—'}</td>
              {conCasas && <td className="n">{t.casas ? fmt(t.casas) : '—'}</td>}
              <td className="n">{t.pendientes ? <span className="chip aviso">{t.pendientes}</span> : '0'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function estadoArchivos(ev) {
  const leidos = ev.archivos.filter((r) => r.estado === 'leido').length;
  if (leidos === ev.archivos.length) return <span className="chip ok">leída</span>;
  if (ev.manual) return <span className="chip">conteo manual</span>;
  if (leidos) return <span className="chip aviso">leída en parte</span>;
  return <span className="chip aviso">sin leer</span>;
}

export function ListaJornadas({ eventos, titulo = 'Jornadas' }) {
  const [verDocs, setVerDocs] = useState(false);
  if (!eventos.length) return null;
  return (
    <details className="jornadas">
      <summary>{titulo} <span className="chip">{eventos.length}</span></summary>
      <div className="cuerpo">
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" checked={verDocs} onChange={(e) => setVerDocs(e.target.checked)} /> Mostrar números de documento completos
        </label>
        {eventos.map((ev) => (
          <details className="jornadas" key={ev.key}>
            <summary>
              <span className="num">{fechaCorta(ev.fecha)}</span>
              <span>{ev.tema}</span>
              {ev.sectores.map((s) => <span className="chip" key={s}>{s}</span>)}
              {[...ev.etiquetas].map((e) => <span className="chip s83" key={e}>{e}</span>)}
              {estadoArchivos(ev)}
              <span className="nota num" style={{ marginLeft: 'auto' }}>{ev.registros ? `${fmt(ev.asistencias)} asistentes · ${fmt(ev.registros)} filas` : `${ev.archivos.length} archivo(s)`}</span>
            </summary>
            <div className="cuerpo">
              <p className="nota">Archivos: {ev.archivos.map((r) => r.paths[0]).join(' · ')}</p>
              {ev.duplicados.length > 0 && <p className="aviso-caja aviso">Personas repetidas el mismo día (se cuentan una vez): {ev.duplicados.join(', ')}</p>}
              {ev.filas.length > 0 && (
                <div className="tabla-caja">
                  <table>
                    <thead><tr><th>Nombre</th><th>Documento</th><th>Casa / dirección</th><th>Temas</th><th>Archivo · pág.</th></tr></thead>
                    <tbody>
                      {ev.filas.map((f, i) => (
                        <tr key={i}>
                          <td>{f.nombre || '—'}</td>
                          <td className="num">{enmascarar(f.documento, verDocs)}</td>
                          <td>{f.casa || '—'}</td>
                          <td>{f.temas.length ? f.temas.length : '—'}</td>
                          <td className="nota">{f.archivo} · {f.pagina}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </details>
        ))}
      </div>
    </details>
  );
}
