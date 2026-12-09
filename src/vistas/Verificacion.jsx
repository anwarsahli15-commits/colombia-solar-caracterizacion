import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bloque, Kpi, fmt } from '../ui.jsx';
import { seleccionarSoportes, mesLargo, NOMBRE_SUB } from '../lib/soportes.js';
import { resumenAuditoria, relacionesDuplicado, ESTADOS, A_REVISAR } from '../lib/auditoria.js';
import { controlesIntegridad } from '../lib/integridad.js';
import { revisarPagina, anularRevision, decidirDuplicado, marcarNoLista, lectorDe } from '../lib/procesar.js';
import { paginasDePdf } from '../lib/pdfwork.js';
import { fechaFinal } from '../lib/modelo.js';
import { ROLES_EVIDENCIA } from '../lib/classify.js';

function descargar(nombre, contenido) {
  const url = URL.createObjectURL(new Blob([contenido], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csv = (filas) => '﻿' + filas.map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
const pct = (c) => (c === null || c === undefined ? '—' : `${Math.round(c * 100)} %`);
const recordar = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } return v || ''; };

const COLOR_FILA = { L: '#1f8a4c', D: '#c27c0e', F: '#8a3ffc', N: '#d02c2f', X: '#8792a2' };
const NOMBRE_FILA = { L: 'llena (los dos métodos)', D: 'dudosa (un solo método)', F: 'firma sin nombre', N: 'no se pudo leer', X: 'encabezado impreso' };
const MOTIVOS = ['Conté las filas de la página', 'Confirmo el conteo automático', 'Fila tachada o repetida', 'Firma sin nombre ni documento', 'Escritura fuera de la tabla', 'Hoja ilegible', 'Otro'];

// Dibuja la página como la analizó el motor (girada y enderezada) y encima las filas detectadas.
function dibujar(canvas, img, p, mostrarFilas) {
  const geo = p.geo;
  const Wo = p.origen?.ancho || img.naturalWidth, Ho = p.origen?.alto || img.naturalHeight;
  const W = geo?.W || Wo, H = geo?.H || Ho, s = 1.5;
  canvas.width = Math.round(W * s); canvas.height = Math.round(H * s);
  const x = canvas.getContext('2d');
  x.setTransform(s, 0, 0, s, 0, 0);
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  const inv = !!geo?.invertida; // hoja al revés: se muestra derecha, con las mismas filas
  x.save();
  if (inv) { x.translate(W, H); x.rotate(Math.PI); }
  x.save();
  if (geo) {
    x.translate(W / 2, H / 2); x.rotate(((geo.ang || 0) * Math.PI) / 180); x.translate(-W / 2, -H / 2);
    if (geo.rot) { x.translate(0, Wo); x.rotate(-Math.PI / 2); }
  }
  x.drawImage(img, 0, 0, Wo, Ho);
  x.restore();
  if (!mostrarFilas || !geo?.filas) { x.restore(); return; }
  for (const f of geo.filas) {
    const c = COLOR_FILA[f.e];
    if (!c) continue;
    x.globalAlpha = f.e === 'L' ? 0.1 : 0.2; x.fillStyle = c; x.fillRect(geo.x0, f.a + 1, geo.x1 - geo.x0, f.b - f.a - 2);
    x.globalAlpha = 0.9; x.strokeStyle = c; x.lineWidth = f.e === 'L' ? 1 : 2.5; x.strokeRect(geo.x0, f.a + 1, geo.x1 - geo.x0, f.b - f.a - 2);
  }
  x.globalAlpha = 1;
  x.restore();
  let n = 0;
  x.font = 'bold 13px Urbanist, sans-serif';
  x.textAlign = 'right';
  const orden = [...geo.filas].sort((u, v) => (inv ? v.a - u.a : u.a - v.a));
  for (const f of orden) {
    if (f.e !== 'L' && f.e !== 'D') continue;
    n++;
    const xm = inv ? W - geo.x1 - 6 : geo.x0 - 6, ym = inv ? H - (f.a + f.b) / 2 : (f.a + f.b) / 2;
    x.fillStyle = COLOR_FILA[f.e]; x.fillText(String(n), Math.max(16, xm), ym + 5);
  }
}

export function Visor({ x, alto }) {
  const lienzo = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [filas, setFilas] = useState(true);
  const [fuente, setFuente] = useState(null);
  const clave = `${x.rec.fp}#${x.p.i}`;

  useEffect(() => {
    let vivo = true;
    setZoom(1);
    const usar = (src, aviso) => { if (vivo) setFuente({ src, aviso }); };
    if (x.p.vista) usar(x.p.vista);
    else {
      usar(x.p.mini, 'Vista reducida: vuelve a cargar el ZIP de este archivo para verla completa.');
      const lector = lectorDe(x.rec.fp);
      if (lector) lector().then((b) => paginasDePdf(b, { solo: new Set([x.p.i]), ancho: 1400 }))
        .then(({ paginas }) => paginas[0]?.b64 && usar(`data:image/jpeg;base64,${paginas[0].b64}`))
        .catch(() => usar(x.p.mini, 'No se pudo abrir la página completa.'));
    }
    return () => { vivo = false; };
  }, [clave]);

  useEffect(() => {
    if (!fuente?.src || !lienzo.current) return;
    const img = new Image();
    img.onload = () => lienzo.current && dibujar(lienzo.current, img, x.p, filas);
    img.src = fuente.src;
  }, [fuente, filas, clave]);

  return (
    <div className="visor">
      <div className="visor-barra" role="toolbar" aria-label="Controles de la imagen">
        <button type="button" className="btn sec" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Reducir">−</button>
        <span className="nota" aria-live="polite">{Math.round(zoom * 100)} %</span>
        <button type="button" className="btn sec" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label="Ampliar">+</button>
        <button type="button" className="btn sec" onClick={() => setZoom(1)}>Ajustar</button>
        <label className="casilla"><input type="checkbox" checked={filas} onChange={(e) => setFilas(e.target.checked)} /> Marcar filas detectadas</label>
      </div>
      <div className="visor-marco" style={{ maxHeight: alto }}>
        <canvas ref={lienzo} style={{ width: `${zoom * 100}%` }} aria-label={`Página ${x.p.i} de ${x.rec.nombre}`} role="img" />
      </div>
      {fuente?.aviso && <p className="nota">{fuente.aviso}</p>}
      {filas && x.p.geo && (
        <p className="leyenda-filas">{Object.entries(NOMBRE_FILA).map(([k, v]) => <span key={k}><i style={{ background: COLOR_FILA[k] }} />{v}</span>)}</p>
      )}
      {!x.p.geo && <p className="nota">Esta página no tiene filas marcadas: no se encontró una tabla regular.</p>}
    </div>
  );
}

// Revisión en línea, una página a la vez: imagen original con las filas detectadas, datos del
// motor y la decisión humana (número, motivo, observación), con historial.
export function Revisor({ paginas, recargar, responsable, inicio = 0, registros, rel, fijas = false, alCambiar }) {
  const [idx, setIdx] = useState(inicio);
  const [guardando, setGuardando] = useState(false);
  const [motivo, setMotivo] = useState(MOTIVOS[0]);
  const [obs, setObs] = useState('');
  const entrada = useRef(null);
  const n = paginas.length;
  const k = Math.min(idx, Math.max(0, n - 1));
  const x = paginas[k];
  const claveX = x ? `${x.rec.fp}#${x.p.i}` : '';
  useEffect(() => { setIdx(inicio); }, [inicio]);
  useEffect(() => { if (entrada.current) entrada.current.value = ''; setObs(''); setMotivo(MOTIVOS[0]); alCambiar?.(k); }, [claveX]);
  if (!n) return <p className="aviso-caja ok">No hay páginas en este grupo.</p>;

  const datos = () => ({ motivo, observacion: obs, responsable });
  // En una lista que se achica al revisar (Por revisar) se queda en el mismo lugar; en un archivo
  // completo (todas las páginas siguen ahí) pasa a la siguiente.
  async function hecho() { await recargar(); setGuardando(false); if (fijas) setIdx(Math.min(n - 1, k + 1)); else if (k >= n - 1) setIdx(Math.max(0, n - 2)); }
  async function noLista() { setGuardando(true); await marcarNoLista(x.rec.fp, x.p.i, x.final, { ...datos(), motivo: 'No es lista de asistencia' }); await hecho(); }
  async function guardar(e) {
    e.preventDefault();
    const v = entrada.current.value;
    if (v === '') { entrada.current.focus(); return; }
    setGuardando(true);
    await revisarPagina(x.rec.fp, x.p.i, v, x.final, datos());
    await hecho();
  }
  async function confirmar() { setGuardando(true); await revisarPagina(x.rec.fp, x.p.i, x.final, x.final, { ...datos(), motivo: 'Confirmo el conteo automático' }); await hecho(); }
  async function duplicado(dec) { setGuardando(true); await decidirDuplicado(x.rec.fp, x.p.i, dec, datos()); await hecho(); }
  async function anular() { setGuardando(true); await anularRevision(x.rec.fp, x.p.i, datos()); await hecho(); }
  const origen = rel?.get(claveX)?.origen;
  const recOrigen = origen ? registros.find((r) => r.fp === origen.slice(0, origen.lastIndexOf('#'))) : null;
  const pOrigen = recOrigen?.conteo?.paginas?.find((q) => `${recOrigen.fp}#${q.i}` === origen);
  const esDup = x.estado === 'posibleDuplicado' || x.estado === 'duplicado';
  const hist = x.p.historial || [];

  return (
    <div className="revisor">
      <div>
        <Visor x={x} alto="78vh" />
        {pOrigen && (
          <div className="comparar">
            <p className="nota"><strong>Página con la que se compara:</strong> {x.de}</p>
            <img src={pOrigen.vista || pOrigen.mini} alt={`Página parecida: ${x.de}`} />
          </div>
        )}
      </div>
      <aside className="revisor-panel" aria-label="Decisión sobre la página">
        <p className="nota">Página {k + 1} de {n} en este grupo</p>
        <h3 className="revisor-titulo">{x.rec.nombre}<br /><span className="nota">página {x.p.i} · {x.rec.clas.tema} · {x.rec.clas.sectores.join(' + ')}</span></h3>
        <p><span className={`chip ${ESTADOS[x.estado].tono}`} title={ESTADOS[x.estado].ayuda}>{ESTADOS[x.estado].texto}</span></p>
        {x.motivo && <p className="nota">{x.estado === 'revisada' ? 'Motivo' : 'Por qué'}: {x.motivo}.</p>}
        <dl className="revisor-datos">
          <div><dt>Método A · tinta</dt><dd>{fmt(x.A)}</dd></div>
          <div><dt>Método B · letra</dt><dd>{fmt(x.B)}</dd></div>
          <div><dt>{x.estado === 'revisada' ? 'Valor fijado' : 'Se cuenta ahora'}</dt><dd><strong>{fmt(x.final)}</strong></dd></div>
          <div><dt>Confianza</dt><dd>{pct(x.confianza)}</dd></div>
          {x.p.filasImpresas > 0 && <div><dt>Filas impresas</dt><dd>{fmt(x.p.filasImpresas)}</dd></div>}
          {Number.isFinite(x.p.calidad) && <div><dt>Calidad imagen</dt><dd>{pct(x.p.calidad)}</dd></div>}
        </dl>
        {esDup ? (
          <div className="btn-fila">
            <button className="btn" type="button" disabled={guardando} onClick={() => duplicado('si')}>Es la misma hoja: no sumar</button>
            <button className="btn sec" type="button" disabled={guardando} onClick={() => duplicado('no')}>No es la misma hoja: sumar</button>
          </div>
        ) : (
          <form onSubmit={guardar} className="revisor-form">
            <label className="campo" htmlFor="revisor-n">¿Cuántos asistentes hay en esta página?
              <input id="revisor-n" ref={entrada} type="number" min="0" max="80" inputMode="numeric" placeholder={String(x.final)} />
            </label>
            <label className="campo">Motivo
              <select value={motivo} onChange={(e) => setMotivo(e.target.value)}>{MOTIVOS.map((m) => <option key={m}>{m}</option>)}</select>
            </label>
            <label className="campo">Observación (opcional)
              <textarea rows="2" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500} />
            </label>
            <div className="btn-fila">
              <button className="btn" type="submit" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar y seguir'}</button>
              {x.estado !== 'revisada' && !(x.estado === 'sinLista' && x.humano) && <button className="btn sec" type="button" disabled={guardando} onClick={confirmar}>Confirmar {fmt(x.final)}</button>}
            </div>
            {!(x.estado === 'sinLista' && x.humano) && (
              <button className="btn sec" type="button" disabled={guardando} onClick={noLista} title="Acta, foto, encuesta o formato: la página vale 0 y sale de la revisión">No es lista de asistencia</button>
            )}
          </form>
        )}
        <div className="btn-fila">
          <button className="btn sec" type="button" onClick={() => setIdx(Math.max(0, k - 1))} disabled={k === 0}>Anterior</button>
          <button className="btn sec" type="button" onClick={() => setIdx(Math.min(n - 1, k + 1))} disabled={k >= n - 1}>Siguiente</button>
          {(x.estado === 'revisada' || (x.estado === 'sinLista' && x.humano)) && <button className="btn peligro" type="button" disabled={guardando} onClick={anular}>Quitar mi valor</button>}
        </div>
        {hist.length > 0 && (
          <details className="historial">
            <summary>Historial de esta página ({hist.length})</summary>
            <ol>{[...hist].reverse().map((h, i) => (
              <li key={i}><span className="nota">{new Date(h.fecha).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}{h.responsable ? ` · ${h.responsable}` : ''}</span><br />
                {h.tipo === 'duplicado' ? `Duplicado: ${h.despues}` : h.tipo === 'anulación' ? `Quitó el valor ${fmt(h.antes)}` : h.tipo === 'no es lista' ? `No es lista de asistencia (antes ${fmt(h.antes)})` : `Conteo: ${fmt(h.antes)} → ${fmt(h.despues)}`}{h.motivo ? ` · ${h.motivo}` : ''}{h.observacion ? ` · “${h.observacion}”` : ''}</li>
            ))}</ol>
          </details>
        )}
        <p className="nota">Cuenta las filas con nombre o documento escritos. Una firma sola no es un asistente. Escribe 0 si la página no tiene asistentes.</p>
      </aside>
    </div>
  );
}

const GRUPOS = [
  ['revisar', 'Por revisar', (x) => A_REVISAR.has(x.estado)],
  ['verificada', 'Verificadas', (x) => x.estado === 'verificada'],
  ['revisada', 'Revisadas', (x) => x.estado === 'revisada'],
  ['duplicados', 'Duplicados', (x) => x.estado === 'duplicado' || x.estado === 'posibleDuplicado'],
  ['sinLista', 'Sin lista', (x) => x.estado === 'sinLista'],
  ['todas', 'Todas', () => true],
];

export default function Verificacion({ registros, sector, mes, recargar }) {
  const [sub, setSub] = useState('');
  const [ver, setVer] = useState('revisar');
  const [modo, setModo] = useState('revisor');
  const [inicio, setInicio] = useState(0);
  const [responsable, setResponsable] = useState(() => recordar('c8-responsable'));

  const validos = useMemo(() => registros.filter((r) => r.clas && r.clas.rol !== 'basura'), [registros]);
  const rel = useMemo(() => relacionesDuplicado(validos, fechaFinal), [validos]);
  const seleccion = useMemo(() => seleccionarSoportes(registros, { sector, mes, sub: sub || null })
    .filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && !/Encuesta iconogr/i.test(r.clas.tema)), [registros, sector, mes, sub]);
  const res = useMemo(() => resumenAuditoria(seleccion, rel), [seleccion, rel]);
  const integridad = useMemo(() => controlesIntegridad(registros, sector, mes), [registros, sector, mes]);
  const sinContar = seleccion.filter((r) => !r.conteo && !r.manual).length;
  const conError = seleccion.filter((r) => r.conteo?.error).length;
  const alcance = `${sub ? `${NOMBRE_SUB[sub]} · ` : ''}${sector === 'Todos' ? 'todos los sectores' : sector} · ${mesLargo(mes)}`;
  const totalManual = seleccion.filter((r) => r.manual).reduce((n, r) => n + r.manual.registros, 0);
  const grupo = GRUPOS.find((g) => g[0] === ver);
  const visibles = res.paginas.filter(grupo[2]).sort((a, b) => a.rec.nombre.localeCompare(b.rec.nombre) || a.p.i - b.p.i);
  const pe = res.porEstado;

  function exportar() {
    const filas = [['Archivo', 'Ruta', 'Subcomponente', 'Tema', 'Sector', 'Fecha', 'Página', 'Método A (tinta)', 'Método B (letra)', 'Filas leídas por la app', 'Número final', 'Estado', 'Confianza', 'Calidad imagen', 'Filas dudosas', 'Firmas sin nombre', 'Filas no leídas', 'Motivo', 'Valor original', 'Valor revisado', 'Revisado el', 'Revisado por', 'Observación', 'Cambios en historial']];
    for (const x of res.paginas) {
      const rv = x.p.revision;
      filas.push([x.rec.nombre, x.rec.paths[0], x.rec.clas.sub, x.rec.clas.tema, x.rec.clas.sectores.join(' + '), fechaFinal(x.rec) || '', x.p.i, x.A, x.B, x.leidas, x.final,
        ESTADOS[x.estado].texto, x.confianza ?? '', x.p.calidad ?? '', x.p.filasDudosas || 0, x.p.filasSoloFirma || 0, x.p.filasNoLeidas || 0, x.motivo || '',
        x.p.historial?.find((h) => h.tipo === 'conteo')?.antes ?? '', rv?.valor ?? x.p.corregido ?? '', rv?.fecha || '', rv?.responsable || '', rv?.observacion || '', x.p.historial?.length || 0]);
    }
    for (const r of seleccion.filter((r) => r.manual)) filas.push([r.nombre, r.paths[0], r.clas.sub, r.clas.tema, r.clas.sectores.join(' + '), fechaFinal(r) || '', 'todas', '', '', '', r.manual.registros, 'Archivo corregido a mano']);
    descargar(`Auditoria de conteo ${alcance.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()}.csv`, csv(filas));
  }

  return (
    <>
      <Bloque titulo="Verificación de soportes" id="verificacion" nota={alcance}>
        <p className="nota">Cada página de las listas se audita sola al cargar los ZIP, sin IA. El motor cuenta las filas con dos métodos (A: tinta en nombre o documento; B: trazos de letra a mano, quitando lo impreso) y además revisa que la tabla se haya leído completa, que no haya filas dudosas ni firmas sin nombre y que la imagen sea buena. Solo entonces la página queda <em>Verificada automáticamente</em>. Todo lo demás llega aquí para que una persona lo mire: su decisión queda guardada con fecha, motivo e historial.</p>
        <div className="btn-fila" style={{ alignItems: 'flex-end' }}>
          <label className="campo">Subcomponente
            <select value={sub} onChange={(e) => setSub(e.target.value)}>
              <option value="">Todos</option>
              <option value="8.1">8.1 Socialización y sensibilización</option>
              <option value="8.2">8.2 Capacitación</option>
              <option value="8.3">8.3 Divulgación</option>
            </select>
          </label>
          <label className="campo">Quién revisa (opcional)
            <input type="text" value={responsable} maxLength={80} placeholder="Nombre para el historial" onChange={(e) => { setResponsable(e.target.value); recordar('c8-responsable', e.target.value); }} />
          </label>
          <button className="btn sec" type="button" onClick={exportar} disabled={!seleccion.length}>Exportar auditoría (CSV)</button>
        </div>
        {sinContar > 0 && <p className="aviso-caja aviso">{fmt(sinContar)} listas de esta selección aún no están contadas: carga su ZIP en Archivos y carga.</p>}
        {conError > 0 && <p className="aviso-caja error">{conError === 1 ? '1 lista no se pudo abrir: no se cuenta como cero, queda pendiente' : `${fmt(conError)} listas no se pudieron abrir: no se cuentan como cero, quedan pendientes`} (ver alertas).</p>}
      </Bloque>

      <div className="rejilla">
        <Kpi titulo="Filas en la selección" valor={res.total + totalManual} nota={`${fmt(res.filasVerificadas)} verificadas · ${fmt(res.filasProvisionales)} provisionales`} origen="calculado" oscuro />
        <Kpi titulo="Páginas verificadas" valor={res.verificadas} nota={`${fmt(pe.verificada.paginas)} automáticamente · ${fmt(pe.revisada.paginas)} por una persona`} origen="calculado" />
        <Kpi titulo="Páginas por revisar" valor={res.aRevisar} nota={`${fmt(pe.pendiente.paginas)} pendientes · ${fmt(pe.parcial.paginas)} parciales · ${fmt(pe.noVerificable.paginas)} no verificables · ${fmt(pe.error.paginas)} con error`} origen="calculado" />
        <Kpi titulo="Hojas duplicadas" valor={pe.duplicado.paginas + pe.posibleDuplicado.paginas} nota={`${fmt(pe.duplicado.paginas)} confirmadas · ${fmt(pe.posibleDuplicado.paginas)} posibles (${fmt(pe.posibleDuplicado.leidas)} filas no sumadas)`} origen="calculado" />
      </div>

      <Bloque titulo="Controles de integridad" id="integridad" nota={integridad.ok ? 'Todos los totales cuadran' : 'Hay totales que no cuadran'}>
        <ul className="controles">
          {integridad.controles.map((c) => <li key={c.id}><span className={`chip ${c.ok ? 'ok' : 'error'}`}>{c.ok ? 'Cumple' : 'No cumple'}</span> <strong>{c.nombre}</strong> <span className="nota">· {c.detalle}</span></li>)}
        </ul>
      </Bloque>

      <Bloque titulo="Páginas" id="paginas-verificacion" nota="Filas por página, antes de quitar personas repetidas">
        <div className="btn-fila" role="group" aria-label="Qué páginas mostrar">
          {GRUPOS.map(([k, l, f]) => (
            <button key={k} type="button" className="pastilla" aria-pressed={ver === k} onClick={() => { setVer(k); setInicio(0); setModo(k === 'revisar' ? 'revisor' : 'tabla'); }}>{l} ({res.paginas.filter(f).length})</button>
          ))}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn sec" onClick={() => setModo(modo === 'revisor' ? 'tabla' : 'revisor')}>{modo === 'revisor' ? 'Ver como tabla' : 'Revisar una a una'}</button>
        </div>
        {modo === 'revisor' ? (
          <Revisor paginas={visibles} recargar={recargar} responsable={responsable} inicio={inicio} registros={validos} rel={rel} />
        ) : (
          <div className="tabla-caja" style={{ maxHeight: 680, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>Página</th><th>Archivo</th><th className="n">A</th><th className="n">B</th><th className="n">Final</th><th className="n">Confianza</th><th>Estado</th><th><span className="sr">Acción</span></th></tr></thead>
              <tbody>
                {visibles.slice(0, 400).map((x, i) => (
                  <tr key={`${x.rec.fp}-${x.p.i}`}>
                    <td>{x.p.mini ? <img src={x.p.mini} alt="" width="80" /> : `Pág. ${x.p.i}`}</td>
                    <td style={{ maxWidth: 320 }} title={x.rec.paths[0]}>{x.rec.nombre} · pág. {x.p.i}<br /><span className="nota">{x.rec.clas.tema} · {x.rec.clas.sectores.join(' + ')}{x.motivo ? ` · ${x.motivo}` : ''}</span></td>
                    <td className="n">{fmt(x.A)}</td>
                    <td className="n">{fmt(x.B)}</td>
                    <td className="n"><strong>{fmt(x.final)}</strong></td>
                    <td className="n">{pct(x.confianza)}</td>
                    <td><span className={`chip ${ESTADOS[x.estado].tono}`} title={ESTADOS[x.estado].ayuda}>{ESTADOS[x.estado].corto}</span></td>
                    <td><button type="button" className="btn sec" onClick={() => { setInicio(i); setModo('revisor'); }}>Ver</button></td>
                  </tr>
                ))}
                {!visibles.length && <tr><td colSpan={8}>{res.paginas.length ? 'No hay páginas en este grupo.' : 'Aún no hay listas contadas en esta selección.'}</td></tr>}
              </tbody>
            </table>
            {visibles.length > 400 && <p className="nota">Se muestran 400 de {fmt(visibles.length)}; elige un sector, mes o subcomponente para acotar.</p>}
          </div>
        )}
      </Bloque>
    </>
  );
}
