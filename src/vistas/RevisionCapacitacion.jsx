import React, { useMemo, useState } from 'react';
import { Bloque, Kpi, fmt, fechaCorta } from '../ui.jsx';
import { seleccionarSoportes } from '../lib/soportes.js';
import { evaluarPagina, relacionesDuplicado, ESTADOS, A_REVISAR, CUENTAN } from '../lib/auditoria.js';
import { revisarArchivo } from '../lib/procesar.js';
import { fechaFinal } from '../lib/modelo.js';
import { ROLES_EVIDENCIA } from '../lib/classify.js';
import { Revisor } from './Verificacion.jsx';

// Revisión de los soportes de capacitación (8.2), archivo por archivo. Es el punto más crítico del
// componente: aquí cualquier PDF se abre en línea con todas sus páginas, se corrige el número de
// cualquier página y el archivo completo se aprueba o se deja con observaciones. Cada decisión
// queda con fecha, responsable y motivo.

const recordar = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } return v || ''; };

const ESTADO_ARCHIVO = {
  aprobado: { texto: 'Aprobado', tono: 'ok' },
  observado: { texto: 'Con observaciones', tono: 'error' },
  sinRevisar: { texto: 'Sin revisar', tono: 'aviso' },
};

function resumenArchivo(rec, rel) {
  const paginas = (rec.conteo?.paginas || []).map((p) => ({ p, e: evaluarPagina(rec, p, rel) }));
  const evaluadas = paginas.filter((x) => x.e).map((x) => ({ rec, p: x.p, ...x.e }));
  const total = evaluadas.reduce((n, x) => n + (CUENTAN.has(x.estado) ? x.final : 0), 0);
  const porRevisar = evaluadas.filter((x) => A_REVISAR.has(x.estado)).length;
  const bloquean = evaluadas.filter((x) => x.estado === 'posibleDuplicado' || x.estado === 'error').length;
  const estado = rec.aprobacion?.estado === 'aprobado' ? 'aprobado' : rec.aprobacion?.estado === 'observado' ? 'observado' : 'sinRevisar';
  // Una aprobación anterior a un cambio posterior en las páginas se muestra igual, pero si después
  // aparecen páginas por revisar el archivo vuelve a "Sin revisar".
  const vigente = estado === 'aprobado' && porRevisar > 0 ? 'sinRevisar' : estado;
  return { rec, paginas, evaluadas, total, porRevisar, bloquean, estado: vigente, numPaginas: rec.conteo?.numPaginas || paginas.length };
}

function ArchivoAbierto({ a, registros, rel, recargar, responsable, cerrar }) {
  const [sel, setSel] = useState(() => Math.max(0, a.evaluadas.findIndex((x) => A_REVISAR.has(x.estado))));
  const [obs, setObs] = useState(a.rec.aprobacion?.estado === 'observado' ? a.rec.aprobacion.observacion : '');
  const [guardando, setGuardando] = useState(false);
  const [verTexto, setVerTexto] = useState(null);
  const { rec } = a;

  async function decidir(decision) {
    if (decision === 'observado' && !obs.trim()) { document.getElementById('cap-obs')?.focus(); return; }
    setGuardando(true);
    const paginas = a.evaluadas.filter((x) => CUENTAN.has(x.estado)).map((x) => ({ i: x.p.i, valor: x.final }));
    await revisarArchivo(rec.fp, decision, paginas, { observacion: obs, responsable, total: a.total });
    await recargar();
    setGuardando(false);
  }

  const textoSel = verTexto !== null ? a.paginas.find((x) => x.p.i === verTexto)?.p : null;
  return (
    <section className="cap-abierto" aria-label={`Revisión de ${rec.nombre}`}>
      <div className="cap-cab">
        <div>
          <h3>{rec.nombre}</h3>
          <p className="nota">{rec.clas.tema} · {rec.clas.sectores.join(' + ')} · {fechaCorta(fechaFinal(rec))} · {fmt(a.numPaginas)} páginas · <span title={rec.paths.join('\n')}>{rec.paths[0]}</span></p>
        </div>
        <button className="btn sec" type="button" onClick={cerrar}>Cerrar archivo</button>
      </div>

      <div className="cap-tira" role="list" aria-label="Páginas del PDF">
        {a.paginas.map(({ p, e }) => {
          const idx = e ? a.evaluadas.findIndex((x) => x.p.i === p.i) : -1;
          const activo = e ? idx === sel && verTexto === null : verTexto === p.i;
          return (
            <button key={p.i} type="button" role="listitem" className="cap-pag" aria-pressed={activo}
              onClick={() => { if (e) { setSel(idx); setVerTexto(null); } else setVerTexto(p.i); }}>
              {p.mini ? <img src={p.mini} alt="" /> : <span className="cap-sin">Pág. {p.i}</span>}
              <span className="cap-pag-txt">Pág. {p.i} · {e ? <><strong>{fmt(e.final)}</strong> <span className={`chip ${ESTADOS[e.estado].tono}`}>{ESTADOS[e.estado].corto}</span></> : p.error ? 'error' : 'acta digital'}</span>
            </button>
          );
        })}
      </div>

      {textoSel ? (
        <div className="cap-texto">
          {textoSel.vista ? <img src={textoSel.vista} alt={`Página ${textoSel.i}: acta con texto digital`} /> : <p className="aviso-caja info">Página {textoSel.i}: acta con texto digital. No tiene lista que contar; vuelve a cargar el ZIP para verla en grande.</p>}
        </div>
      ) : a.evaluadas.length ? (
        <Revisor key={rec.fp} paginas={a.evaluadas} recargar={recargar} responsable={responsable} inicio={sel} registros={registros} rel={rel} fijas alCambiar={setSel} />
      ) : (
        <p className="aviso-caja aviso">{rec.conteo?.error ? `Este PDF no se pudo abrir: ${rec.conteo.error}. Descárgalo de SharePoint y revísalo a mano.` : 'Este archivo no tiene páginas con imagen para revisar.'}</p>
      )}

      <div className="cap-decision">
        <div>
          <p className="cap-total">Asistentes en este archivo: <strong>{fmt(a.total)}</strong></p>
          <p className="nota">{a.porRevisar ? `${fmt(a.porRevisar)} página(s) todavía por revisar.` : 'Ninguna página pendiente.'}
            {rec.aprobacion ? ` Última decisión: ${ESTADO_ARCHIVO[rec.aprobacion.estado]?.texto || rec.aprobacion.estado} el ${new Date(rec.aprobacion.fecha).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}${rec.aprobacion.responsable ? ` por ${rec.aprobacion.responsable}` : ''}.` : ''}</p>
        </div>
        <label className="campo" style={{ flex: '1 1 280px' }}>Observación del archivo
          <textarea id="cap-obs" rows="2" maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Qué está mal (obligatoria para marcar con observaciones)" />
        </label>
        <div className="btn-fila">
          <button className="btn" type="button" disabled={guardando || a.bloquean > 0} onClick={() => decidir('aprobado')}
            title={a.bloquean ? 'Primero decide los posibles duplicados y revisa las páginas con error' : 'Confirma el número de todas las páginas de este archivo'}>
            Aprobar archivo: está bien ({fmt(a.total)})
          </button>
          <button className="btn peligro" type="button" disabled={guardando} onClick={() => decidir('observado')}>No está bien: dejar observación</button>
        </div>
        {a.bloquean > 0 && <p className="nota">Para aprobar, primero decide {fmt(a.bloquean)} página(s) con posible duplicado o error.</p>}
      </div>
    </section>
  );
}

export default function RevisionCapacitacion({ registros, sector, mes, recargar }) {
  const [filtro, setFiltro] = useState('sinRevisar');
  const [abierto, setAbierto] = useState(null);
  const [q, setQ] = useState('');
  const [responsable, setResponsable] = useState(() => recordar('c8-responsable'));
  const validos = useMemo(() => registros.filter((r) => r.clas && r.clas.rol !== 'basura'), [registros]);
  const rel = useMemo(() => relacionesDuplicado(validos, fechaFinal), [validos]);
  const archivos = useMemo(() => seleccionarSoportes(registros, { sector, mes, sub: '8.2' })
    .filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre))
    .map((r) => resumenArchivo(r, rel))
    .sort((x, y) => (fechaFinal(x.rec) || '').localeCompare(fechaFinal(y.rec) || '') || x.rec.nombre.localeCompare(y.rec.nombre)), [registros, sector, mes, rel]);
  const cuenta = (k) => archivos.filter((a) => a.estado === k).length;
  const t = q.trim().toLowerCase();
  const visibles = archivos.filter((a) => (filtro === 'todos' || a.estado === filtro)
    && (!t || `${a.rec.nombre} ${a.rec.clas.tema} ${a.rec.clas.sectores.join(' ')}`.toLowerCase().includes(t)));
  const sel = abierto ? archivos.find((a) => a.rec.fp === abierto) : null;
  const totalAprobado = archivos.filter((a) => a.estado === 'aprobado').reduce((n, a) => n + a.total, 0);
  const total = archivos.reduce((n, a) => n + a.total, 0);

  return (
    <Bloque titulo="Revisión de soportes de capacitación" id="cap-revision"
      nota="Regla estricta: una página de capacitación solo se verifica sola con confianza ≥ 95 % e imagen buena; el archivo queda aprobado solo cuando una persona lo revisa">
      <div className="rejilla">
        <Kpi oscuro titulo="Asistentes aprobados por una persona" valor={totalAprobado} nota={`de ${fmt(total)} contados en capacitación`} origen="calculado" />
        <Kpi titulo="Archivos aprobados" valor={cuenta('aprobado')} nota={`de ${fmt(archivos.length)} PDF de capacitación`} origen="calculado" />
        <Kpi titulo="Con observaciones" valor={cuenta('observado')} nota="Revisados y con algo por corregir" origen="calculado" />
        <Kpi titulo="Sin revisar" valor={cuenta('sinRevisar')} nota="Incluye los que tienen páginas nuevas por revisar" origen="calculado" />
      </div>
      <div className="btn-fila" style={{ alignItems: 'flex-end' }}>
        {[['sinRevisar', 'Sin revisar'], ['observado', 'Con observaciones'], ['aprobado', 'Aprobados'], ['todos', 'Todos']].map(([k, l]) => (
          <button key={k} type="button" className="pastilla" aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{l} ({k === 'todos' ? archivos.length : cuenta(k)})</button>
        ))}
        <label className="campo" style={{ flex: '1 1 220px' }}>Buscar archivo
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tema, sector o nombre" />
        </label>
        <label className="campo">Quién revisa
          <input type="text" value={responsable} maxLength={80} placeholder="Nombre para el historial" onChange={(e) => { setResponsable(e.target.value); recordar('c8-responsable', e.target.value); }} />
        </label>
      </div>

      {sel && <ArchivoAbierto key={sel.rec.fp} a={sel} registros={validos} rel={rel} recargar={recargar} responsable={responsable} cerrar={() => setAbierto(null)} />}

      <div className="tabla-caja" style={{ maxHeight: 560, overflowY: 'auto' }}>
        <table>
          <thead><tr><th>Archivo</th><th>Fecha</th><th className="n">Páginas</th><th className="n">Asistentes</th><th>Lectura automática</th><th>Revisión humana</th><th><span className="sr">Acción</span></th></tr></thead>
          <tbody>
            {visibles.map((a) => {
              const ea = ESTADO_ARCHIVO[a.estado];
              return (
                <tr key={a.rec.fp} aria-current={abierto === a.rec.fp ? 'true' : undefined}>
                  <td style={{ maxWidth: 340 }}>{a.rec.nombre}<br /><span className="nota">{a.rec.clas.tema} · {a.rec.clas.sectores.join(' + ')}</span></td>
                  <td className="num">{fechaCorta(fechaFinal(a.rec))}</td>
                  <td className="n">{fmt(a.numPaginas)}</td>
                  <td className="n"><strong>{a.rec.conteo ? fmt(a.total) : '—'}</strong></td>
                  <td>{!a.rec.conteo ? <span className="chip aviso">Sin contar</span> : a.rec.conteo.error ? <span className="chip error">Error</span> : a.porRevisar ? <span className="chip error">{fmt(a.porRevisar)} por revisar</span> : <span className="chip ok">Sin pendientes</span>}</td>
                  <td><span className={`chip ${ea.tono}`}>{ea.texto}</span>{a.rec.aprobacion?.observacion && a.estado === 'observado' ? <><br /><span className="nota">“{a.rec.aprobacion.observacion}”</span></> : null}</td>
                  <td><button type="button" className="btn sec" onClick={() => { setAbierto(a.rec.fp); setTimeout(() => document.getElementById('cap-revision')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>Abrir</button></td>
                </tr>
              );
            })}
            {!visibles.length && <tr><td colSpan={7}>{archivos.length ? 'No hay archivos en este grupo.' : 'No hay PDF de capacitación para este filtro: carga los ZIP en Archivos y carga.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="nota">Las imágenes de todas las páginas de capacitación se guardan en este navegador al contar, para poder revisarlas en cualquier momento sin volver a cargar el ZIP. Aprobar un archivo fija como revisado el número de cada página; las páginas con posible duplicado o error se deciden antes.</p>
    </Bloque>
  );
}
