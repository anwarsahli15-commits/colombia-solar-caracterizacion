import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bloque, Kpi, fmt } from '../ui.jsx';
import { seleccionarSoportes, mesLargo, NOMBRE_SUB } from '../lib/soportes.js';
import { resumenAuditoria, paginasRepetidas, ESTADOS } from '../lib/auditoria.js';
import { corregirPagina, lectorDe } from '../lib/procesar.js';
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

// Revisión en línea: muestra la página dudosa en grande, sin descargar nada, y al lado la casilla
// para escribir cuántos usuarios tiene. Guardar pasa a la siguiente.
function Revisor({ paginas, recargar }) {
  const [idx, setIdx] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [img, setImg] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const entrada = useRef(null);
  const n = paginas.length;
  const k = Math.min(idx, Math.max(0, n - 1));
  const x = paginas[k];
  const clave = x ? `${x.rec.fp}#${x.p.i}` : '';

  useEffect(() => {
    if (!x) return undefined;
    let vivo = true;
    setZoom(false);
    if (x.p.vista) setImg({ src: x.p.vista });
    else {
      setImg({ src: x.p.mini, cargando: true });
      const lector = lectorDe(x.rec.fp);
      if (!lector) setImg({ src: x.p.mini, aviso: 'Vista reducida: vuelve a cargar el ZIP de este archivo (Archivos y carga) para verla completa.' });
      else lector().then((b) => paginasDePdf(b, { solo: new Set([x.p.i]), ancho: 1800 })).then(({ paginas: pg }) => {
        if (vivo) setImg({ src: pg[0]?.b64 ? `data:image/jpeg;base64,${pg[0].b64}` : x.p.mini });
      }).catch(() => vivo && setImg({ src: x.p.mini, aviso: 'No se pudo abrir la página completa.' }));
    }
    setTimeout(() => { if (entrada.current) { entrada.current.value = ''; entrada.current.focus(); } }, 0);
    return () => { vivo = false; };
  }, [clave]);

  if (!n) return <p className="aviso-caja ok">No hay páginas por revisar en esta selección.</p>;

  async function guardar(e) {
    e.preventDefault();
    const v = entrada.current.value;
    if (v === '') { entrada.current.focus(); return; }
    setGuardando(true);
    await corregirPagina(x.rec, x.p.i, v);
    await recargar(); // la página pasa a "Corregida" y sale de la lista: queda a la vista la siguiente
    setGuardando(false);
    if (k >= n - 1) setIdx(Math.max(0, n - 2));
  }
  async function abrirPdf() {
    const lector = lectorDe(x.rec.fp);
    if (!lector) return;
    const url = URL.createObjectURL(new Blob([await lector()], { type: 'application/pdf' }));
    window.open(`${url}#page=${x.p.i}`, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  return (
    <div className="revisor">
      <div className="revisor-hoja">
        <div className={`revisor-marco${zoom ? ' zoom' : ''}`}>
          {img?.src
            ? <img src={img.src} alt={`Página ${x.p.i} de ${x.rec.nombre}`} onClick={() => setZoom(!zoom)} title={zoom ? 'Clic para ajustar al ancho' : 'Clic para ampliar'} />
            : <p className="nota">Abriendo la página…</p>}
        </div>
        {img?.aviso && <p className="nota">{img.aviso}</p>}
      </div>
      <aside className="revisor-panel" aria-label="Número de usuarios de la página">
        <p className="nota">Página por revisar {k + 1} de {n}</p>
        <h3 className="revisor-titulo">{x.rec.nombre}<br /><span className="nota">página {x.p.i} · {x.rec.clas.tema} · {x.rec.clas.sectores.join(' + ')}</span></h3>
        {x.motivo && <p className="nota">Por qué revisar: {x.motivo}.</p>}
        <dl className="revisor-datos">
          <div><dt>Método A · tinta</dt><dd>{fmt(x.A)}</dd></div>
          <div><dt>Método B · letra</dt><dd>{fmt(x.B)}</dd></div>
          <div><dt>Se cuenta ahora</dt><dd><strong>{fmt(x.final)}</strong></dd></div>
          {x.p.filasImpresas > 0 && <div><dt>Filas impresas</dt><dd>{fmt(x.p.filasImpresas)}</dd></div>}
        </dl>
        <form onSubmit={guardar} className="revisor-form">
          <label className="campo" htmlFor="revisor-n">¿Cuántos usuarios hay en esta página?
            <input id="revisor-n" ref={entrada} type="number" min="0" max="80" inputMode="numeric" placeholder={String(x.final)} required />
          </label>
          <button className="btn" type="submit" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar y seguir'}</button>
        </form>
        <div className="btn-fila">
          <button className="btn sec" type="button" onClick={() => setIdx(Math.max(0, k - 1))} disabled={k === 0}>Anterior</button>
          <button className="btn sec" type="button" onClick={() => setIdx(Math.min(n - 1, k + 1))} disabled={k >= n - 1}>Saltar</button>
          <button className="btn sec" type="button" onClick={() => setZoom(!zoom)}>{zoom ? 'Ajustar' : 'Ampliar'}</button>
        </div>
        {lectorDe(x.rec.fp) && <button className="btn sec" type="button" onClick={abrirPdf} style={{ marginTop: 8 }}>Ver el PDF completo</button>}
        <p className="nota">Cuenta las filas con nombre o documento escritos. Escribe 0 si la página no tiene asistentes. Enter guarda.</p>
      </aside>
    </div>
  );
}

// Auditoría de los soportes de un sector, mes y subcomponente. Todo se calcula en este navegador:
// cada página ya viene contada con dos métodos al cargar el ZIP; aquí se ve cuáles coinciden,
// cuáles hay que mirar, y se escribe el número real de las dudosas.
export default function Verificacion({ registros, sector, mes, recargar }) {
  const [sub, setSub] = useState('');
  const [ver, setVer] = useState('revisar');
  const [grande, setGrande] = useState(null);
  const dlg = useRef(null);

  const repetidas = useMemo(() => paginasRepetidas(registros.filter((r) => r.clas && r.clas.rol !== 'basura'), fechaFinal), [registros]);
  const seleccion = useMemo(() => seleccionarSoportes(registros, { sector, mes, sub: sub || null })
    .filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre) && !/Encuesta iconogr/i.test(r.clas.tema)), [registros, sector, mes, sub]);
  const res = useMemo(() => resumenAuditoria(seleccion, repetidas), [seleccion, repetidas]);
  const sinContar = seleccion.filter((r) => !r.conteo && !r.manual).length;
  const alcance = `${sub ? `${NOMBRE_SUB[sub]} · ` : ''}${sector === 'Todos' ? 'todos los sectores' : sector} · ${mesLargo(mes)}`;
  const totalManual = seleccion.filter((r) => r.manual).reduce((n, r) => n + r.manual.registros, 0);

  async function verGrande(rec, i, mini) {
    setGrande({ rec, i, src: mini, cargando: true });
    setTimeout(() => dlg.current?.showModal(), 0);
    const lector = lectorDe(rec.fp);
    if (!lector) { setGrande({ rec, i, src: mini, aviso: 'Vista reducida: carga el ZIP en esta sesión (Archivos y carga) para verla en alta resolución.' }); return; }
    try {
      const { paginas } = await paginasDePdf(await lector(), { solo: new Set([i]), ancho: 2000 });
      setGrande({ rec, i, src: paginas[0]?.b64 ? `data:image/jpeg;base64,${paginas[0].b64}` : mini });
    } catch { setGrande({ rec, i, src: mini, aviso: 'No se pudo abrir en alta resolución.' }); }
  }

  function exportar() {
    const filas = [['Archivo', 'Ruta', 'Subcomponente', 'Tema', 'Sector', 'Página', 'Método A (tinta)', 'Método B (letra)', 'Número final', 'Estado', 'Detalle']];
    for (const x of res.paginas) filas.push([x.rec.nombre, x.rec.paths[0], x.rec.clas.sub, x.rec.clas.tema, x.rec.clas.sectores.join(' + '), x.p.i, x.A, x.B, x.final, ESTADOS[x.estado].texto, x.de ? `Repite ${x.de}` : x.motivo || '']);
    for (const r of seleccion.filter((r) => r.manual)) filas.push([r.nombre, r.paths[0], r.clas.sub, r.clas.tema, r.clas.sectores.join(' + '), 'todas', '', '', r.manual.registros, 'Archivo corregido a mano', '']);
    descargar(`Auditoria de conteo ${alcance.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()}.csv`, csv(filas));
  }

  const grupos = {
    revisar: (x) => x.estado === 'revisar',
    verificada: (x) => x.estado === 'verificada',
    corregida: (x) => x.estado === 'corregida',
    otras: (x) => ['unMetodo', 'repetida', 'sinLista'].includes(x.estado),
    todas: () => true,
  };
  const visibles = res.paginas.filter(grupos[ver]).sort((a, b) => a.rec.nombre.localeCompare(b.rec.nombre) || a.p.i - b.p.i);
  const total = res.total + totalManual;

  return (
    <>
      <Bloque titulo="Verificación de soportes" id="verificacion" nota={alcance}>
        <p className="nota">Al cargar los ZIP, cada página de las listas se audita sola, sin IA y sin costo, como la revisaría una persona: <strong>1)</strong> decide si es una lista (las fotos del evento y las actas de texto no cuentan), <strong>2)</strong> ubica la tabla y quita el encabezado impreso, <strong>3)</strong> cuenta las filas dos veces con criterios distintos —<em>A</em>: tinta en nombre o documento; <em>B</em>: trazos de letra a mano, después de borrar lo que está impreso igual en todas las filas— y <strong>4)</strong> revisa lo raro: dos listas en la misma imagen, filas sueltas lejos del resto y la misma hoja repetida en el mismo archivo o en otro de la misma jornada. Si A y B coinciden, la página queda <em>Verificada</em>; si no, se usa el menor y queda en <em>Revisar</em> para que la mires y escribas el número real.</p>
        <div className="btn-fila" style={{ alignItems: 'flex-end' }}>
          <label className="campo">Subcomponente
            <select value={sub} onChange={(e) => setSub(e.target.value)}>
              <option value="">Todos</option>
              <option value="8.1">8.1 Socialización y sensibilización</option>
              <option value="8.2">8.2 Capacitación</option>
              <option value="8.3">8.3 Divulgación</option>
            </select>
          </label>
          <button className="btn sec" type="button" onClick={exportar} disabled={!seleccion.length}>Exportar auditoría (CSV)</button>
        </div>
        {sinContar > 0 && <p className="aviso-caja aviso">{fmt(sinContar)} listas de esta selección aún no están contadas: carga su ZIP en Archivos y carga y se cuentan y auditan solas.</p>}
      </Bloque>

      <div className="rejilla">
        <Kpi titulo="Filas contadas en la selección" valor={total} nota={`${fmt(res.paginas.length)} páginas · ${fmt(seleccion.length)} listas`} origen="calculado" oscuro />
        <Kpi titulo="Verificadas por los dos métodos" valor={res.filasVerificadas} nota={`${fmt(res.verificadas)} páginas en las que A y B coinciden`} origen="calculado" />
        <Kpi titulo="Por revisar" valor={res.revisar} nota={res.revisar ? `${fmt(res.filasRevisar)} filas en páginas dudosas: míralas y escribe el número real` : 'Ninguna página dudosa'} origen="calculado" />
        <Kpi titulo="Corregidas a mano" valor={res.corregidas + res.manuales} nota={`${fmt(res.repetidas)} hojas repetidas descartadas`} origen="encontrado" />
      </div>

      <Bloque titulo={ver === 'revisar' ? 'Revisar páginas' : 'Páginas'} id="paginas-verificacion" nota="Filas por página, antes de quitar personas repetidas">
        <div className="btn-fila" role="group" aria-label="Qué páginas mostrar">
          {[['revisar', `Por revisar (${res.revisar})`], ['verificada', `Verificadas (${res.verificadas})`], ['corregida', `Corregidas (${res.corregidas})`], ['otras', 'Otras'], ['todas', `Todas (${res.paginas.length})`]].map(([k, l]) => (
            <button key={k} type="button" className="pastilla" aria-pressed={ver === k} onClick={() => setVer(k)}>{l}</button>
          ))}
        </div>
        {ver === 'revisar' ? <Revisor paginas={visibles} recargar={recargar} /> : (
        <div className="tabla-caja" style={{ maxHeight: 680, overflowY: 'auto' }}>
          <table>
            <thead><tr><th>Página</th><th>Archivo</th><th className="n">A · tinta</th><th className="n">B · letra</th><th className="n">Final</th><th>Estado</th><th>Número real</th></tr></thead>
            <tbody>
              {visibles.slice(0, 400).map((x) => (
                <tr key={`${x.rec.fp}-${x.p.i}`}>
                  <td>
                    <button type="button" className="miniatura" onClick={() => verGrande(x.rec, x.p.i, x.p.mini)} aria-label={`Ver página ${x.p.i} de ${x.rec.nombre}`}>
                      {x.p.mini ? <img src={x.p.mini} alt="" width="96" /> : `Pág. ${x.p.i}`}
                    </button>
                  </td>
                  <td style={{ maxWidth: 320 }} title={x.rec.paths[0]}>
                    {x.rec.nombre} · pág. {x.p.i}<br />
                    <span className="nota">{x.rec.clas.tema} · {x.rec.clas.sectores.join(' + ')}{x.p.filasImpresas ? ` · ${x.p.filasImpresas} filas impresas` : ''}</span>
                    {x.de && <><br /><span className="nota">Repite {x.de}</span></>}
                    {x.motivo && <><br /><span className="nota">Por qué revisar: {x.motivo}.</span></>}
                  </td>
                  <td className="n">{fmt(x.A)}</td>
                  <td className="n">{fmt(x.B)}</td>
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
              {!visibles.length && <tr><td colSpan={7}>{res.paginas.length ? 'No hay páginas en este grupo.' : 'Aún no hay listas contadas en esta selección.'}</td></tr>}
            </tbody>
          </table>
        </div>
        )}
        {ver !== 'revisar' && visibles.length > 400 && <p className="nota">Se muestran 400 de {fmt(visibles.length)}; elige un sector, mes o subcomponente para acotar.</p>}
        {ver !== 'revisar' && <p className="nota">Para quitar una corrección, borra el número y pulsa Guardar.</p>}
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
