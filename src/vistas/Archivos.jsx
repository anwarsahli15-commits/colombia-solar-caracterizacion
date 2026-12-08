import React, { useMemo, useRef, useState } from 'react';
import { Bloque, fmt, fechaCorta } from '../ui.jsx';
import { cargarFuentes, guardarManual } from '../lib/procesar.js';
import { ROLES_EVIDENCIA } from '../lib/classify.js';
import { fechaFinal, totalConteo } from '../lib/modelo.js';
import { resumenAuditoria } from '../lib/auditoria.js';
import * as db from '../lib/db.js';

const ESTADO_CHIP = { leido: 'ok', parcial: 'aviso', error: 'error', clasificado: '' };

function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csv = (filas) => '﻿' + filas.map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');

export default function Archivos({ registros, recargar, m, conteo, contarPendientes }) {
  const [arrastre, setArrastre] = useState(false);
  const [carga, setCarga] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState(null);
  const [filtro, setFiltro] = useState({ q: '', estado: /revisar=1/.test(window.location.hash) ? 'revisar' : 'evidencia' });
  const cancelar = useRef(false);

  const auditoria = useMemo(() => resumenAuditoria(registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && !/Encuesta iconogr/i.test(r.clas.tema)), m.repetidas), [registros, m.repetidas]);
  const sinContar = registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && !r.conteo && !r.manual && !r.lectura).length;

  async function procesar(files) {
    if (!files.length || ocupado) return;
    setOcupado(true); setMsg(null); cancelar.current = false;
    try {
      const r = await cargarFuentes(files, { onProgreso: (p) => setCarga({ ...p, enCurso: true }), cancelado: () => cancelar.current });
      setCarga({ ...r, enCurso: false });
      await recargar();
      contarPendientes(); // cuenta solo los asistentes de las listas nuevas
    } catch (e) {
      setMsg({ tipo: 'error', texto: `No se pudo procesar: ${e.message}` });
    } finally { setOcupado(false); }
  }

  const visibles = useMemo(() => {
    const q = filtro.q.trim().toLowerCase();
    return registros.filter((r) => {
      if (filtro.estado === 'evidencia' && !ROLES_EVIDENCIA.has(r.clas.rol)) return false;
      if (filtro.estado === 'sinleer' && !(ROLES_EVIDENCIA.has(r.clas.rol) && r.estado !== 'leido')) return false;
      if (filtro.estado === 'leidos' && r.estado !== 'leido') return false;
      if (filtro.estado === 'repetidos' && r.paths.length < 2) return false;
      if (filtro.estado === 'revisar' && !m.porCorregir.includes(r.fp)) return false;
      return !q || `${r.paths.join(' ')} ${r.clas.tema} ${r.clas.sectores.join(' ')}`.toLowerCase().includes(q);
    }).sort((a, b) => a.paths[0].localeCompare(b.paths[0]));
  }, [registros, filtro, m.porCorregir]);

  function exportarAsistentes() {
    const filas = [['Subcomponente', 'Tema', 'Sector', 'Fecha', 'Nombre', 'Documento', 'Teléfono', 'Casa / dirección', 'Temas (n)', 'Archivo', 'Página']];
    for (const ev of m.todosEventos) for (const f of ev.filas) filas.push([ev.sub, ev.tema, ev.sectores.join(' + '), ev.fecha, f.nombre, f.documento, f.telefono, f.casa, f.temas.length, f.archivo, f.pagina]);
    descargar('Asistentes Componente 8.csv', csv(filas), 'text/csv;charset=utf-8');
  }
  function exportarJornadas() {
    const filas = [['Subcomponente', 'Código', 'Tema', 'Modalidad', 'Sectores', 'Fecha', 'Etiquetas', 'Filas', 'Asistentes', 'Personas únicas (IA)', 'Casas (IA)', 'Archivos', 'Estado']];
    for (const ev of m.todosEventos) filas.push([ev.sub, ev.codigo, ev.tema, ev.modalidad || '', ev.sectores.join(' + '), ev.fecha || 'sin fecha', [...ev.etiquetas].join(', '), ev.registros, ev.asistencias, ev.personas.size, ev.casas.size, ev.archivos.map((r) => r.paths[0]).join(' | '), ev.pendientes ? 'sin contar' : 'contada']);
    descargar('Jornadas Componente 8.csv', csv(filas), 'text/csv;charset=utf-8');
  }
  async function exportarRespaldo() {
    descargar(`Respaldo tablero Componente 8 ${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await db.exportar()), 'application/json');
  }
  async function importarRespaldo(file) {
    try {
      const n = await db.importar(JSON.parse(await file.text()));
      setMsg({ tipo: 'ok', texto: `Respaldo importado: ${n} archivos nuevos o con más lectura.` });
      await recargar();
    } catch (e) { setMsg({ tipo: 'error', texto: e.message }); }
  }
  async function borrar() {
    if (!window.confirm('¿Borrar todos los archivos registrados y sus lecturas de este navegador? Exporta un respaldo antes si lo necesitas.')) return;
    await db.borrarTodo();
    await recargar();
  }


  return (
    <>
      {msg && <p className={`aviso-caja ${msg.tipo}`} role="status">{msg.texto}</p>}

      <Bloque titulo="1. Cargar los ZIP del consorcio" id="carga" nota="Se leen archivo por archivo: sirven ZIP de más de 1 GB">
        <div className={`zona-carga${arrastre ? ' activa' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setArrastre(true); }} onDragLeave={() => setArrastre(false)}
          onDrop={(e) => { e.preventDefault(); setArrastre(false); procesar([...e.dataTransfer.files]); }}>
          <p style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>Arrastra aquí los ZIP de OneDrive</p>
          <p className="nota">Los archivos no salen de tu computador al cargarlos. Cada archivo se identifica por su huella (CRC + tamaño): si ya se usó, no se vuelve a contar.</p>
          <div className="btn-fila" style={{ justifyContent: 'center' }}>
            <label className="btn">Elegir ZIP<input className="sr" type="file" accept=".zip" multiple disabled={ocupado} onChange={(e) => { procesar([...e.target.files]); e.target.value = ''; }} /></label>
            <label className="btn sec">Elegir carpeta descomprimida<input className="sr" type="file" webkitdirectory="" directory="" multiple disabled={ocupado} onChange={(e) => { procesar([...e.target.files]); e.target.value = ''; }} /></label>
          </div>
        </div>
        {carga && (
          <div aria-live="polite" className="nota">
            {carga.enCurso ? <p>Procesando… {fmt(carga.vistos)} archivos · {carga.actual}</p> : (
              <p className="aviso-caja ok">Carga terminada: {fmt(carga.vistos)} archivos revisados · {fmt(carga.nuevos)} nuevos · {fmt(carga.yaRegistrados)} ya registrados ({fmt(carga.yaLeidos)} ya leídos, no se vuelven a contar) · {fmt(carga.repetidosEnCarga)} repetidos dentro de los ZIP.</p>
            )}
            {carga.avisos?.length > 0 && <ul className="lista">{carga.avisos.slice(0, 10).map((a, i) => <li key={i}>{a}</li>)}</ul>}
            {carga.enCurso && <button className="btn peligro" type="button" onClick={() => { cancelar.current = true; }}>Detener</button>}
          </div>
        )}
      </Bloque>

      <Bloque titulo="2. Asistentes y auditoría" id="conteo" nota="Se cuentan y auditan solos al cargar los ZIP, en este computador y sin costo">
        <p className="nota">Cada lista de asistencia (actas, listados e informes) se revisa página por página en este computador, sin IA: se ubica la tabla, se endereza la página si viene girada, se descarta el encabezado y se cuentan las filas dos veces con criterios distintos (tinta en nombre o documento, y trazos de letra a mano). Si los dos conteos coinciden, la página queda verificada; si no, queda para revisar en la pestaña <a href="#/verificacion">Verificación</a>, donde ves la página y escribes el número real. Las hojas escaneadas dos veces se cuentan una vez.</p>
        {conteo?.enCurso ? (
          <div aria-live="polite">
            <div className="progreso" aria-hidden="true"><span style={{ transform: `scaleX(${conteo.archivos ? conteo.hechos / conteo.archivos : 0})` }} /></div>
            <p className="nota">Contando: {fmt(conteo.hechos)} de {fmt(conteo.archivos)} listas · {fmt(conteo.filas)} filas · {conteo.actual}</p>
          </div>
        ) : (
          <>
            <p className="aviso-caja ok">{fmt(registros.filter((r) => r.conteo).length)} listas contadas · {fmt(m.total.asistencias)} asistentes en el tablero{sinContar ? ` · ${fmt(sinContar)} listas sin contar (carga su ZIP)` : ''}.</p>
            {auditoria.paginas.length > 0 && (
              <p className={`aviso-caja ${auditoria.aRevisar ? 'aviso' : 'ok'}`}>Auditoría automática: {fmt(auditoria.porEstado.verificada.paginas)} páginas verificadas automáticamente y {fmt(auditoria.porEstado.revisada.paginas)} por una persona ({fmt(auditoria.filasVerificadas)} filas){auditoria.porEstado.duplicado.paginas ? ` · ${fmt(auditoria.porEstado.duplicado.paginas)} hojas duplicadas no sumadas` : ''} · {auditoria.aRevisar ? <><strong>{fmt(auditoria.aRevisar)} páginas por revisar</strong> ({fmt(auditoria.filasProvisionales)} filas provisionales) en <a href="#/verificacion">Verificación</a></> : 'ninguna página por revisar'}.</p>
            )}
          </>
        )}
      </Bloque>

      <Bloque titulo="3. Archivos registrados" id="registro" nota={`${fmt(registros.length)} archivos únicos · ${fmt(m.resumenArchivos.leidos)} leídos`}
        acciones={<div className="btn-fila">
          <button className="btn sec" type="button" onClick={exportarJornadas} disabled={!registros.length}>Exportar jornadas (CSV)</button>
          <button className="btn sec" type="button" onClick={exportarAsistentes} disabled={!registros.length}>Exportar asistentes (CSV)</button>
        </div>}>
        <div className="btn-fila" style={{ alignItems: 'flex-end' }}>
          <label className="campo" style={{ flex: '1 1 260px' }}>Buscar
            <input type="search" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} placeholder="Nombre, carpeta, tema o sector" />
          </label>
          <label className="campo">Mostrar
            <select value={filtro.estado} onChange={(e) => setFiltro({ ...filtro, estado: e.target.value })}>
              <option value="evidencia">Evidencias (actas, listados, informes)</option>
              <option value="revisar">Para revisar conteo ({m.porCorregir.length})</option>
              <option value="sinleer">Evidencias sin leer</option>
              <option value="leidos">Leídos</option>
              <option value="repetidos">Repetidos en varias carpetas</option>
              <option value="todos">Todos los archivos</option>
            </select>
          </label>
        </div>
        <div className="tabla-caja" style={{ maxHeight: 560, overflowY: 'auto' }}>
          <table>
            <thead><tr><th>Archivo</th><th>Sub.</th><th>Tema</th><th>Sector</th><th>Fecha</th><th>Tipo</th><th>Estado</th><th className="n">Asistentes</th><th>Corregir</th></tr></thead>
            <tbody>
              {visibles.slice(0, 600).map((r) => {
                const filas = r.lectura?.paginas?.reduce((n, p) => n + (p.filas?.length || 0), 0);
                const evid = ROLES_EVIDENCIA.has(r.clas.rol);
                return (
                  <tr key={r.fp}>
                    <td title={r.paths.join('\n')} style={{ maxWidth: 320 }}>{r.nombre}{r.paths.length > 1 && <span className="chip aviso">×{r.paths.length}</span>}</td>
                    <td>{r.clas.sub ? <span className={`chip s${r.clas.sub.replace('.', '')}`}>{r.clas.sub}</span> : '—'}</td>
                    <td>{r.clas.tema}</td>
                    <td>{r.clas.sectores.join(' + ')}</td>
                    <td className="num">{fechaCorta(fechaFinal(r))}</td>
                    <td>{r.clas.rol}</td>
                    <td><span className={`chip ${ESTADO_CHIP[r.estado] || ''}`}>{r.estado}</span></td>
                    <td className="n">{r.manual ? `${fmt(r.manual.registros)} (corregido)` : r.lectura ? fmt(filas) : r.conteo ? fmt(totalConteo(r, m.repetidas)) : evid && /\.pdf$/i.test(r.nombre) ? 'sin contar' : '—'}</td>
                    <td>
                      {evid ? (
                        <form className="btn-fila" onSubmit={async (e) => { e.preventDefault(); const v = e.currentTarget.elements.n.value; if (v === '') { await guardarManual(r, null); } else { await guardarManual(r, v); } await recargar(); }}>
                          <label className="sr" htmlFor={`m-${r.fp}`}>Corregir número de asistentes de {r.nombre}</label>
                          <input id={`m-${r.fp}`} name="n" type="number" min="0" defaultValue={r.manual?.registros ?? ''} placeholder={r.conteo ? String(totalConteo(r, m.repetidas)) : 'filas'} />
                          <button className="btn sec" type="submit">Guardar</button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {!visibles.length && <tr><td colSpan={9}>No hay archivos con este filtro.</td></tr>}
            </tbody>
          </table>
        </div>
        {visibles.length > 600 && <p className="nota">Se muestran 600 de {fmt(visibles.length)}; usa la búsqueda para acotar.</p>}
      </Bloque>

      <div className="dos">
        <Bloque titulo="Respaldo" id="respaldo" nota="Los datos viven en este navegador">
          <p className="nota">Exporta el respaldo para pasar lo leído a otro computador o compartirlo. Al importarlo, los archivos ya registrados no se duplican. El respaldo contiene nombres y documentos de beneficiarios: guárdalo solo en carpetas de GECELCA.</p>
          <div className="btn-fila">
            <button className="btn" type="button" onClick={exportarRespaldo} disabled={!registros.length}>Exportar respaldo</button>
            <label className="btn sec">Importar respaldo<input className="sr" type="file" accept=".json,application/json" onChange={(e) => { if (e.target.files[0]) importarRespaldo(e.target.files[0]); e.target.value = ''; }} /></label>
            <button className="btn peligro" type="button" onClick={borrar} disabled={!registros.length}>Borrar datos de este navegador</button>
          </div>
        </Bloque>
        <Bloque titulo="Todas las alertas" id="todas-alertas" nota={`${m.alertas.length}`}>
          <ul className="lista" style={{ maxHeight: 320, overflowY: 'auto' }}>
            {m.alertas.map((a, i) => <li key={i}><span className="chip aviso">{a.tipo}</span> {a.texto}</li>)}
            {!m.alertas.length && <li>Sin alertas.</li>}
          </ul>
        </Bloque>
      </div>

    </>
  );
}
