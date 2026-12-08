import React, { useMemo, useRef, useState } from 'react';
import { Bloque, Kpi, fmt } from '../ui.jsx';
import { seleccionarSoportes, mesLargo, NOMBRE_SUB } from '../lib/soportes.js';
import { resumenVerificacion, ESTADOS } from '../lib/verificacion.js';
import { leerArchivos, porVerificar, corregirPagina, lectorDe } from '../lib/procesar.js';
import { paginasDePdf } from '../lib/pdfwork.js';
import { ROLES_EVIDENCIA } from '../lib/classify.js';

function descargar(nombre, contenido) {
  const url = URL.createObjectURL(new Blob([contenido], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csv = (filas) => '﻿' + filas.map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');

// Verificación de los soportes de un sector, mes y subcomponente: relee cada página con un
// segundo lector y compara tres filtros (conteo automático, lectura, verificación).
export default function Verificacion({ registros, sector, mes, sesion, recargar }) {
  const [sub, setSub] = useState('');
  const [ver, setVer] = useState('discrepancias');
  const [progreso, setProgreso] = useState(null);
  const [msg, setMsg] = useState(null);
  const [grande, setGrande] = useState(null);
  const cancelar = useRef(false);
  const dlg = useRef(null);

  const seleccion = useMemo(() => seleccionarSoportes(registros, { sector, mes, sub: sub || null })
    .filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre)), [registros, sector, mes, sub]);
  const res = useMemo(() => resumenVerificacion(seleccion), [seleccion]);
  const pendientes = useMemo(() => porVerificar(seleccion), [seleccion]);
  const sinZip = seleccion.filter((r) => !lectorDe(r.fp) && (r.estado !== 'leido' || r.lectura?.paginas?.some((p) => p.fuente === 'ia' && !p.verificacion && !Number.isFinite(p.corregido)))).length;
  const soloAuto = seleccion.filter((r) => !r.lectura?.paginas?.some((p) => p.fuente === 'ia'));
  const asistAuto = soloAuto.reduce((n, r) => n + (r.manual?.registros ?? r.conteo?.total ?? 0), 0);
  const alcance = `${sub ? `${NOMBRE_SUB[sub]} · ` : ''}${sector === 'Todos' ? 'todos los sectores' : sector} · ${mesLargo(mes)}`;
  const enCurso = progreso?.enCurso;

  async function verificar() {
    cancelar.current = false; setMsg(null);
    setProgreso({ enCurso: true, hechos: 0, archivos: pendientes.length, paginas: 0, verificadas: 0, discrepancias: 0, errores: 0 });
    try {
      const r = await leerArchivos(pendientes, { verificarTodo: true, concurrencia: 4, onProgreso: (p) => setProgreso({ ...p, enCurso: true }), cancelado: () => cancelar.current });
      setProgreso({ ...r, enCurso: false });
    } catch (e) {
      setMsg({ tipo: 'error', texto: e.status === 401 ? 'La sesión venció. Vuelve a abrirla en Archivos y carga.' : e.message });
      setProgreso((p) => ({ ...p, enCurso: false }));
    } finally { await recargar(); }
  }

  async function verGrande(rec, i) {
    setGrande({ rec, i, src: null, cargando: true });
    setTimeout(() => dlg.current?.showModal(), 0);
    const lector = lectorDe(rec.fp);
    if (!lector) { setGrande({ rec, i, src: rec.lectura.paginas.find((p) => p.i === i)?.miniatura, aviso: 'Carga el ZIP en esta sesión para verla en alta resolución.' }); return; }
    const { paginas } = await paginasDePdf(await lector(), { solo: new Set([i]) });
    setGrande({ rec, i, src: paginas[0]?.b64 ? `data:image/jpeg;base64,${paginas[0].b64}` : null });
  }

  function exportar() {
    const filas = [['Archivo', 'Ruta', 'Subcomponente', 'Tema', 'Sector', 'Página', 'Conteo automático', 'Lectura IA', 'Verificación IA', 'Número final', 'Estado', 'Dudas del verificador']];
    for (const x of res.paginas) filas.push([x.rec.nombre, x.rec.paths[0], x.rec.clas.sub, x.rec.clas.tema, x.rec.clas.sectores.join(' + '), x.p.i, x.cv ?? '', x.ia ?? '', x.ver ?? '', x.final, ESTADOS[x.estado].texto, x.p.verificacion?.dudas || '']);
    for (const r of soloAuto) filas.push([r.nombre, r.paths[0], r.clas.sub, r.clas.tema, r.clas.sectores.join(' + '), 'todas', r.conteo?.total ?? '', '', '', r.manual?.registros ?? r.conteo?.total ?? '', r.manual ? 'Corregida a mano' : 'Solo conteo automático', '']);
    descargar(`Informe de verificacion ${alcance.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()}.csv`, csv(filas));
  }

  const visibles = res.paginas
    .filter((x) => ver === 'todas' || (ver === 'discrepancias' ? x.estado === 'discrepancia' : ver === 'corregidas' ? ['corregida', 'mayoria', 'manual'].includes(x.estado) : ['porVerificar', 'unaLectura'].includes(x.estado)))
    .sort((a, b) => (a.estado === 'discrepancia' ? 0 : 1) - (b.estado === 'discrepancia' ? 0 : 1) || a.rec.nombre.localeCompare(b.rec.nombre) || a.p.i - b.p.i);
  const diferencia = res.final - res.antes;

  return (
    <>
      <Bloque titulo="Verificación de soportes" id="verificacion" nota={alcance}>
        <p className="nota">Cada página de una lista de asistencia pasa por tres filtros independientes: <strong>1)</strong> el conteo automático de filas (sin IA), <strong>2)</strong> la lectura con IA que transcribe nombres, documentos y casas, y <strong>3)</strong> una verificación con otro modelo y otra instrucción que solo cuenta, fila por fila y dos veces. El número final es el que respaldan al menos dos filtros; si los tres difieren, la página queda en <em>Discrepancia</em> para que la mires y escribas el número real.</p>
        <div className="btn-fila" style={{ alignItems: 'flex-end' }}>
          <label className="campo">Subcomponente
            <select value={sub} onChange={(e) => setSub(e.target.value)}>
              <option value="">Todos</option>
              <option value="8.1">8.1 Socialización y sensibilización</option>
              <option value="8.2">8.2 Capacitación</option>
              <option value="8.3">8.3 Divulgación</option>
            </select>
          </label>
          {sesion.sesion ? (
            <button className="btn" type="button" disabled={enCurso || !pendientes.length} onClick={verificar}>
              {pendientes.length ? `Verificar ${fmt(pendientes.length)} archivos` : 'Todo verificado'}
            </button>
          ) : <a className="btn sec" href="#/archivos">Abrir sesión de IA en Archivos y carga</a>}
          {enCurso && <button className="btn peligro" type="button" onClick={() => { cancelar.current = true; }}>Detener al terminar la página</button>}
          <button className="btn sec" type="button" onClick={exportar} disabled={!seleccion.length}>Exportar informe (CSV)</button>
        </div>
        {sinZip > 0 && <p className="nota">{fmt(sinZip)} archivos de esta selección no tienen su ZIP cargado en esta sesión: cárgalo en Archivos y carga para verificarlos.</p>}
        {msg && <p className={`aviso-caja ${msg.tipo}`} role="status">{msg.texto}</p>}
        {progreso && (
          <div aria-live="polite">
            <div className="progreso" aria-hidden="true"><span style={{ transform: `scaleX(${progreso.archivos ? Math.min(1, progreso.hechos / progreso.archivos) : 0})` }} /></div>
            <p className="nota">{fmt(progreso.hechos)} de {fmt(progreso.archivos)} archivos · {fmt(progreso.verificadas)} páginas verificadas · {fmt(progreso.discrepancias)} discrepancias · {fmt(progreso.errores)} con error · {progreso.actual || (progreso.enCurso ? '' : 'Terminado')}</p>
          </div>
        )}
      </Bloque>

      <div className="rejilla">
        <Kpi titulo="Filas reportadas antes de verificar" valor={res.antes} nota={`${fmt(res.paginas.length)} páginas leídas con IA`} origen="encontrado" />
        <Kpi titulo="Filas después de verificar" valor={res.final} nota={diferencia === 0 ? 'Sin diferencia' : `${diferencia > 0 ? '+' : ''}${fmt(diferencia)} frente a lo reportado`} origen="calculado" oscuro />
        <Kpi titulo="Páginas con triple filtro" valor={res.triple + res.manuales} nota={`${fmt(res.doble)} con doble filtro (automático y lectura coinciden)`} origen="calculado" />
        <Kpi titulo="Discrepancias por revisar" valor={res.discrepancias} nota={`${fmt(res.porVerificar)} páginas aún sin tercer filtro`} origen="calculado" />
      </div>
      {soloAuto.length > 0 && <p className="aviso-caja aviso">{fmt(soloAuto.length)} archivos de esta selección solo tienen el conteo automático ({fmt(asistAuto)} filas): no se han leído con IA, así que no están verificados. Con “Verificar” se leen y se verifican.</p>}

      <Bloque titulo="Páginas" id="paginas-verificacion" nota="Filas por página: antes de quitar personas repetidas">
        <div className="btn-fila" role="group" aria-label="Qué páginas mostrar">
          {[['discrepancias', `Discrepancias (${res.discrepancias})`], ['corregidas', 'Corregidas'], ['pendientes', `Sin tercer filtro (${res.porVerificar})`], ['todas', `Todas (${res.paginas.length})`]].map(([k, l]) => (
            <button key={k} type="button" className="pastilla" aria-pressed={ver === k} onClick={() => setVer(k)}>{l}</button>
          ))}
        </div>
        <div className="tabla-caja" style={{ maxHeight: 640, overflowY: 'auto' }}>
          <table>
            <thead><tr><th>Página</th><th>Archivo</th><th className="n">Automático</th><th className="n">Lectura</th><th className="n">Verificación</th><th className="n">Final</th><th>Estado</th><th>Número real</th></tr></thead>
            <tbody>
              {visibles.slice(0, 400).map((x) => (
                <tr key={`${x.rec.fp}-${x.p.i}`}>
                  <td>
                    <button type="button" className="miniatura" onClick={() => verGrande(x.rec, x.p.i)} aria-label={`Ver página ${x.p.i} de ${x.rec.nombre}`}>
                      {x.p.miniatura ? <img src={x.p.miniatura} alt="" width="96" /> : `Pág. ${x.p.i}`}
                    </button>
                  </td>
                  <td style={{ maxWidth: 300 }} title={x.rec.paths[0]}>{x.rec.nombre} · pág. {x.p.i}<br /><span className="nota">{x.rec.clas.tema} · {x.rec.clas.sectores.join(' + ')}</span>{x.p.verificacion?.dudas && <><br /><span className="nota">Verificador: {x.p.verificacion.dudas}</span></>}</td>
                  <td className="n">{fmt(x.cv)}</td>
                  <td className="n">{fmt(x.ia)}</td>
                  <td className="n">{fmt(x.ver)}</td>
                  <td className="n"><strong>{fmt(x.final)}</strong></td>
                  <td><span className={`chip ${ESTADOS[x.estado].tono}`} title={ESTADOS[x.estado].ayuda}>{ESTADOS[x.estado].texto}</span></td>
                  <td>
                    <form className="btn-fila" onSubmit={async (e) => { e.preventDefault(); await corregirPagina(x.rec, x.p.i, e.currentTarget.elements.n.value); await recargar(); }}>
                      <label className="sr" htmlFor={`v-${x.rec.fp}-${x.p.i}`}>Número real de asistentes en la página {x.p.i} de {x.rec.nombre}</label>
                      <input id={`v-${x.rec.fp}-${x.p.i}`} name="n" type="number" min="0" max="80" defaultValue={x.p.corregido ?? ''} placeholder={String(x.final)} />
                      <button className="btn sec" type="submit">Guardar</button>
                    </form>
                  </td>
                </tr>
              ))}
              {!visibles.length && <tr><td colSpan={8}>{res.paginas.length ? 'No hay páginas en este grupo.' : 'Aún no hay páginas leídas con IA en esta selección. Usa “Verificar”.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </Bloque>

      <dialog ref={dlg} onClose={() => setGrande(null)} aria-labelledby="dlg-v" className="dialogo-grande">
        {grande && (
          <>
            <div className="dialogo-cab">
              <h2 id="dlg-v" style={{ fontSize: 17 }}>{grande.rec.nombre} · página {grande.i}</h2>
              <button className="btn sec" type="button" onClick={() => dlg.current.close()}>Cerrar</button>
            </div>
            <div className="dialogo-cuerpo">
              {grande.aviso && <p className="nota">{grande.aviso}</p>}
              {grande.src ? <img src={grande.src} alt={`Página ${grande.i} de ${grande.rec.nombre}`} style={{ width: '100%', height: 'auto' }} /> : <p className="nota">Abriendo la página…</p>}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
