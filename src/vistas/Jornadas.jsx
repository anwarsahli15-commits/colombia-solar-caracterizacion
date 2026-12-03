import React, { useState } from 'react';
import { fmt, fechaCorta, enmascarar } from '../ui.jsx';

export function TablaTemas({ temas, conCasas = true, conPersonas = true }) {
  if (!temas.length) return <p className="nota">No hay jornadas para este filtro.</p>;
  return (
    <div className="tabla-caja">
      <table>
        <caption className="sr">Indicadores por tema</caption>
        <thead>
          <tr>
            <th scope="col">Tema</th><th scope="col">Código</th><th scope="col">Sectores</th>
            <th scope="col" className="n">Jornadas</th><th scope="col" className="n">Filas</th>
            <th scope="col" className="n">Asistentes</th>{conPersonas && <th scope="col" className="n">Personas únicas</th>}
            {conCasas && <th scope="col" className="n">Casas únicas</th>}
            <th scope="col" className="n">Sin contar</th>
          </tr>
        </thead>
        <tbody>
          {temas.map((t) => (
            <tr key={t.sub + t.tema}>
              <th scope="row" className="fila">{t.tema}</th>
              <td>{t.codigo || '—'}</td>
              <td>{t.sectores.map((s) => <span className="chip" key={s}>{s}</span>)}</td>
              <td className="n">{fmt(t.jornadas)}</td>
              <td className="n">{fmt(t.registros)}</td>
              <td className="n">{fmt(t.asistencias)}</td>
              {conPersonas && <td className="n">{t.registros ? fmt(t.personas) : '—'}</td>}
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
  if (ev.pendientes) return <span className="chip aviso">sin contar</span>;
  if (ev.archivos.every((r) => r.estado === 'leido')) return <span className="chip ok">nombres leídos</span>;
  if (ev.manual) return <span className="chip">conteo manual</span>;
  return <span className="chip ok">contada</span>;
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
              <span className="nota num" style={{ marginLeft: 'auto' }}>{`${fmt(ev.asistencias)} asistentes${ev.pareja ? ' (planillas por parejas)' : ''}`}</span>
            </summary>
            <div className="cuerpo">
              <p className="nota">Archivos: {ev.archivos.map((r) => `${r.paths[0]}${r.conteo && !r.lectura ? ` (${r.conteo.total} filas: ${r.conteo.paginas.filter((p) => !p.texto && !p.duplicadaDe).map((p) => p.filas).join(' + ') || 0} por página)` : ''}`).join(' · ')}</p>
              {ev.repetidas?.length > 0 && <p className="aviso-caja aviso">Repetidas en la misma lista (se cuentan una vez): {ev.repetidas.join(', ')}</p>}
              {ev.yaCapacitadas?.length > 0 && <p className="aviso-caja aviso">Ya capacitadas en otra jornada casa a casa (no se vuelven a contar): {ev.yaCapacitadas.join(', ')}</p>}
              {ev.filas.length > 0 && (
                <div className="tabla-caja">
                  <table>
                    <thead><tr><th>Nombre</th><th>Documento</th><th>Casa / dirección</th><th>Temas</th><th>Cuenta</th><th>Archivo · pág.</th></tr></thead>
                    <tbody>
                      {ev.filas.map((f, i) => (
                        <tr key={i}>
                          <td>{f.nombre || '—'}</td>
                          <td className="num">{enmascarar(f.documento, verDocs)}</td>
                          <td>{f.casa || '—'}</td>
                          <td>{f.temas.length ? f.temas.length : '—'}</td>
                          <td>{f.estado ? <span className="chip aviso">{f.estado}</span> : <span className="chip ok">sí</span>}</td>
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
