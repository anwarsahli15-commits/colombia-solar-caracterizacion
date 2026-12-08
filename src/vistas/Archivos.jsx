import React, { useMemo, useRef, useState } from 'react';
import { Bloque, fmt, fechaCorta, enmascarar } from '../ui.jsx';
import { cargarFuentes, porLeer, leerArchivos, guardarManual, hayContenido } from '../lib/procesar.js';
import { abrirSesion, cerrarSesion } from '../lib/servidor.js';
import { ROLES_EVIDENCIA } from '../lib/classify.js';
import { fechaFinal, totalConteo } from '../lib/modelo.js';
import { filasDePagina, evaluarPagina, ESTADOS } from '../lib/verificacion.js';
import * as db from '../lib/db.js';

const ESTADO_CHIP = { leido: 'ok', parcial: 'aviso', error: 'error', clasificado: '' };

function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csv = (filas) => '﻿' + filas.map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');

export default function Archivos({ registros, recargar, sesion, setSesion, m, conteo, contarPendientes }) {
  const [arrastre, setArrastre] = useState(false);
  const [carga, setCarga] = useState(null);
  const [lectura, setLectura] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [clave, setClave] = useState('');
  const [msg, setMsg] = useState(null);
  const [alcance, setAlcance] = useState('todos');
  const [filtro, setFiltro] = useState({ q: '', estado: /revisar=1/.test(window.location.hash) ? 'revisar' : 'evidencia' });
  const [verRec, setVerRec] = useState(null);
  const cancelar = useRef(false);
  const dlg = useRef(null);

  const candidatos = useMemo(() => porLeer(registros, alcance), [registros, alcance, carga]);
  const sinContenido = registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && r.estado !== 'leido' && !hayContenido(r.fp)).length;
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

  async function leer() {
    setOcupado(true); setMsg(null); cancelar.current = false;
    try {
      const r = await leerArchivos(candidatos, { onProgreso: (p) => setLectura({ ...p, enCurso: true }), cancelado: () => cancelar.current });
      setLectura({ ...r, enCurso: false });
    } catch (e) {
      setMsg({ tipo: 'error', texto: e.status === 401 ? 'La sesión venció. Vuelve a ingresar la clave de acceso.' : e.message });
      if (e.status === 401) setSesion((s) => ({ ...s, sesion: false }));
    } finally { setOcupado(false); await recargar(); }
  }

  async function entrar(e) {
    e.preventDefault();
    const r = await abrirSesion(clave);
    setClave('');
    if (r.ok) { setSesion((s) => ({ ...s, sesion: true })); setMsg({ tipo: 'ok', texto: 'Sesión abierta por 12 horas.' }); }
    else setMsg({ tipo: 'error', texto: r.data?.error || 'No se pudo abrir la sesión.' });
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
  function abrir(r) { setVerRec(r); setTimeout(() => dlg.current?.showModal(), 0); }

  const pct = (a, b) => (b ? Math.min(1, a / b) : 0);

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

      <Bloque titulo="2. Asistentes" id="conteo" nota="Se cuentan solos al cargar los ZIP, en este computador y sin costo">
        <p className="nota">Cada lista de asistencia (actas, listados e informes) se revisa página por página: se ubica la tabla, se endereza la página si viene girada, se descarta el encabezado y se cuentan las filas con nombre o documento escritos. Las páginas escaneadas dos veces se cuentan una vez. Si un número no te cuadra, corrígelo en la tabla de abajo con “Corregir”.</p>
        {conteo?.enCurso ? (
          <div aria-live="polite">
            <div className="progreso" aria-hidden="true"><span style={{ transform: `scaleX(${conteo.archivos ? conteo.hechos / conteo.archivos : 0})` }} /></div>
            <p className="nota">Contando: {fmt(conteo.hechos)} de {fmt(conteo.archivos)} listas · {fmt(conteo.filas)} filas · {conteo.actual}</p>
          </div>
        ) : (
          <p className="aviso-caja ok">{fmt(registros.filter((r) => r.conteo).length)} listas contadas · {fmt(m.total.asistencias)} asistentes en el tablero{sinContar ? ` · ${fmt(sinContar)} listas sin contar (carga su ZIP)` : ''}.</p>
        )}
      </Bloque>

      <Bloque titulo="3. Leer nombres: personas repetidas y números de casa" id="lectura" nota="Lee nombre, documento y casa de cada fila con IA">
        <p className="nota">Con los nombres leídos, el tablero no cuenta dos veces a una persona que aparece repetida en la misma lista; en casa a casa cuenta cada casa una sola vez (aunque la visiten en otra jornada) y deja marcadas las casas sin número para que escribas el número en 8.2 Capacitación.</p>
        {(sesion.sinServidor || !sesion.configurado) && <p className="aviso-caja aviso">Falta activarla: necesita la clave de la API de Claude en Vercel (variables ANTHROPIC_API_KEY, APP_ACCESS_KEY y SESSION_SECRET). Mientras tanto los asistentes se cuentan por filas, sin detectar repetidos.</p>}
        {sesion.configurado && !sesion.sesion && (
          <form onSubmit={entrar} className="btn-fila" style={{ alignItems: 'flex-end' }}>
            <input type="text" name="username" autoComplete="username" value="tablero-componente-8" readOnly hidden />
            <label className="campo">Clave de acceso
              <input type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} required />
            </label>
            <button className="btn" type="submit">Abrir sesión</button>
          </form>
        )}
        {sesion.sesion && (
          <>
            <div className="btn-fila" style={{ alignItems: 'flex-end' }}>
              <label className="campo">Qué leer
                <select value={alcance} onChange={(e) => setAlcance(e.target.value)}>
                  <option value="casa">Capacitación casa a casa</option>
                  <option value="8.2">8.2 Capacitación (todo)</option>
                  <option value="8.1">8.1 Socialización y sensibilización</option>
                  <option value="8.3">8.3 Divulgación</option>
                  <option value="todos">Todo lo pendiente</option>
                </select>
              </label>
              <button className="btn" type="button" disabled={ocupado || !candidatos.length} onClick={leer}>Leer y verificar {fmt(candidatos.length)} archivos</button>
              {ocupado && lectura?.enCurso && <button className="btn peligro" type="button" onClick={() => { cancelar.current = true; }}>Detener al terminar la página</button>}
              <button className="btn sec" type="button" onClick={async () => { await cerrarSesion(); setSesion((s) => ({ ...s, sesion: false })); }}>Cerrar sesión</button>
            </div>
            <p className="nota">Cada página escaneada es una consulta a la IA. Si su número no coincide con el conteo automático, se verifica sola con un segundo lector (tercer filtro); para verificar todo un sector o mes usa la pestaña Verificación. Las páginas con texto digital se leen sin IA y las escaneadas dos veces se omiten. Lo ya leído queda guardado y no se repite.</p>
          </>
        )}
        {sinContenido > 0 && <p className="nota">{fmt(sinContenido)} archivos sin leer no tienen su ZIP cargado en esta sesión: vuelve a cargar el ZIP para leerlos.</p>}
        {lectura && (
          <div aria-live="polite">
            <div className="progreso" aria-hidden="true"><span style={{ transform: `scaleX(${pct(lectura.hechos, lectura.archivos)})` }} /></div>
            <p className="nota">{fmt(lectura.hechos)} de {fmt(lectura.archivos)} archivos · {fmt(lectura.paginas)} páginas · {fmt(lectura.paginasIA)} leídas con IA · {fmt(lectura.verificadas)} verificadas · {fmt(lectura.discrepancias)} discrepancias · {fmt(lectura.errores)} con error · {lectura.actual || ''}</p>
          </div>
        )}
      </Bloque>

      <Bloque titulo="4. Archivos registrados" id="registro" nota={`${fmt(registros.length)} archivos únicos · ${fmt(m.resumenArchivos.leidos)} leídos`}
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
                const filas = r.lectura?.paginas?.reduce((n, p) => n + (p.fuente === 'ia' ? filasDePagina(r, p).length : 0), 0);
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
                    <td className="n">{r.manual ? `${fmt(r.manual.registros)} (corregido)` : r.lectura ? fmt(filas) : r.conteo ? fmt(totalConteo(r)) : evid && /\.pdf$/i.test(r.nombre) ? 'sin contar' : '—'}</td>
                    <td>
                      {evid ? (
                        <form className="btn-fila" onSubmit={async (e) => { e.preventDefault(); const v = e.currentTarget.elements.n.value; if (v === '') { await guardarManual(r, null); } else { await guardarManual(r, v); } await recargar(); }}>
                          <label className="sr" htmlFor={`m-${r.fp}`}>Corregir número de asistentes de {r.nombre}</label>
                          <input id={`m-${r.fp}`} name="n" type="number" min="0" defaultValue={r.manual?.registros ?? ''} placeholder={r.conteo ? String(totalConteo(r)) : 'filas'} />
                          <button className="btn sec" type="submit">Guardar</button>
                          {r.lectura && <button className="btn sec" type="button" onClick={() => abrir(r)}>Ver lectura</button>}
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

      <dialog ref={dlg} onClose={() => setVerRec(null)} aria-labelledby="dlg-t">
        {verRec && (
          <>
            <div className="dialogo-cab">
              <h2 id="dlg-t" style={{ fontSize: 17 }}>{verRec.nombre}</h2>
              <button className="btn sec" type="button" onClick={() => dlg.current.close()}>Cerrar</button>
            </div>
            <div className="dialogo-cuerpo">
              <p className="nota">{verRec.paths.join(' · ')}</p>
              <p className="nota">Fecha del contenido: {verRec.lectura.fechaContenido || 'no encontrada'} · Fecha de carpeta: {verRec.clas.fecha || '—'} · {verRec.lectura.numPaginas} páginas</p>
              {verRec.lectura.paginas.map((p) => (
                <div key={p.i} className="dos" style={{ alignItems: 'flex-start' }}>
                  <div style={{ flex: '0 1 200px' }}>
                    {p.miniatura ? <img src={p.miniatura} alt={`Página ${p.i}`} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 6 }} /> : <div className="nota">Página {p.i} con texto digital</div>}
                  </div>
                  <div style={{ flex: '1 1 480px', minWidth: 0 }}>
                    <p><strong>Página {p.i}</strong> · <span className="chip">{p.fuente}</span> {p.tipo && <span className="chip">{p.tipo}</span>} {p.fecha && <span className="chip">{p.fecha}</span>} {p.duplicadaDe && <span className="chip aviso">repite la página {p.duplicadaDe}</span>} {p.girada && <span className="chip aviso">girada</span>}</p>
                    {p.fuente === 'ia' && (() => { const e = evaluarPagina(verRec, p); return <p className="nota">Automático {fmt(e.cv)} · Lectura {fmt(e.ia)} · Verificación {fmt(e.ver)} → <strong>{fmt(e.final)}</strong> <span className={`chip ${ESTADOS[e.estado].tono}`}>{ESTADOS[e.estado].texto}</span></p>; })()}
                    {p.tema_texto && <p className="nota">Tema: {p.tema_texto}</p>}
                    {p.error && <p className="aviso-caja error">{p.error}</p>}
                    {p.filas?.length > 0 && (
                      <div className="tabla-caja">
                        <table>
                          <thead><tr><th>N.º</th><th>Nombre</th><th>Documento</th><th>Casa</th></tr></thead>
                          <tbody>{p.filas.map((f, i) => <tr key={i}><td>{f.n ?? '—'}</td><td>{f.nombre || '—'}</td><td className="num">{enmascarar(f.documento, false)}</td><td>{f.casa || '—'}</td></tr>)}</tbody>
                        </table>
                      </div>
                    )}
                    {p.notas && <p className="nota">{p.notas}</p>}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
