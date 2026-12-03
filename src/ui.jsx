import React from 'react';

export const fmt = (n) => (n === null || n === undefined || Number.isNaN(n) ? '—' : Number(n).toLocaleString('es-CO'));
export const COLOR_SUB = { '8.1': 'var(--s81)', '8.2': 'var(--s82)', '8.3': 'var(--s83)' };
export const NOMBRE_SUB = { '8.1': 'Socialización y sensibilización', '8.2': 'Capacitación', '8.3': 'Divulgación' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const fechaCorta = (f) => (f ? `${f.slice(8, 10)} ${MESES[+f.slice(5, 7) - 1]}` : 'sin fecha');
export const mesCorto = (m) => (m && m !== 'sin fecha' ? `${MESES[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}` : 'sin fecha');

// Un número con su procedencia. Si falta lectura, nunca se muestra como cero.
export function Kpi({ titulo, valor, nota, origen, pendiente, oscuro, punto, onClick, children }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`kpi${oscuro ? ' oscuro' : ''}${onClick ? ' boton' : ''}`} onClick={onClick} type={onClick ? 'button' : undefined}>
      <span className="kpi-t">{punto && <span className="punto" style={{ background: punto }} aria-hidden="true" />}{titulo}</span>
      {pendiente ? <span className="kpi-n pend">pendiente</span> : <span className="kpi-n">{fmt(valor)}</span>}
      {origen && <span className={`origen ${origen}`}>{origen === 'encontrado' ? 'dato encontrado' : origen === 'calculado' ? 'dato calculado' : 'supuesto'}</span>}
      {nota && <span className="kpi-nota">{nota}</span>}
      {children}
    </Tag>
  );
}

export function Mini({ items }) {
  return (
    <div className="mini">
      {items.map((it) => (
        <div key={it.l}>
          {it.pend ? <div className="n pend">al leer</div> : <div className="n">{fmt(it.n)}</div>}
          <div className="l">{it.l}</div>
        </div>
      ))}
    </div>
  );
}

// Barras horizontales apiladas por subcomponente.
export function BarrasApiladas({ filas, series = ['8.1', '8.2', '8.3'], etiqueta = 'sector', total = 'total' }) {
  const max = Math.max(1, ...filas.map((f) => f[total]));
  return (
    <div className="barras" role="list">
      {filas.map((f) => (
        <div className="barra-fila" role="listitem" key={f[etiqueta]}
          aria-label={`${f[etiqueta]}: ${f[total]} (${series.map((s) => `${s}: ${f[s] || 0}`).join(', ')})`}>
          <span className="et" title={f[etiqueta]}>{f[etiqueta]}</span>
          <span className="barra-pista" aria-hidden="true">
            {series.map((s) => (f[s] ? <span key={s} className="seg" title={`${s}: ${f[s]}`} style={{ width: `${(f[s] / max) * 100}%`, background: COLOR_SUB[s] }} /> : null))}
          </span>
          <span className="v">{fmt(f[total])}</span>
        </div>
      ))}
    </div>
  );
}

export function BarrasSimples({ filas, color = 'var(--azul-02)' }) {
  const max = Math.max(1, ...filas.map((f) => f.v));
  return (
    <div className="barras" role="list">
      {filas.map((f) => (
        <div className="barra-fila" role="listitem" key={f.k} aria-label={`${f.k}: ${f.v}`}>
          <span className="et" title={f.k}>{f.k}</span>
          <span className="barra-pista" aria-hidden="true"><span className="seg" style={{ width: `${(f.v / max) * 100}%`, background: f.color || color }} /></span>
          <span className="v">{fmt(f.v)}</span>
        </div>
      ))}
    </div>
  );
}

export function Columnas({ filas, onElegir, activo = 'Todos', unidad = 'jornadas' }) {
  const max = Math.max(1, ...filas.map((f) => f.total));
  const Tag = onElegir ? 'button' : 'div';
  return (
    <div>
      <div className="columnas" role={onElegir ? 'group' : 'list'} aria-label={onElegir ? 'Elegir mes' : undefined}>
        {filas.map((f) => (
          <Tag className={`col${onElegir ? ' btn-col' : ''}`} role={onElegir ? undefined : 'listitem'} key={f.mes}
            type={onElegir ? 'button' : undefined} onClick={onElegir ? () => onElegir(f.mes) : undefined}
            aria-pressed={onElegir && activo !== 'Todos' ? activo === f.mes : undefined}
            aria-label={`${mesCorto(f.mes)}: ${f.total} ${unidad}${onElegir ? '. Filtrar por este mes' : ''}`}>
            <span className="v">{fmt(f.total)}</span>
            <span className="pila" aria-hidden="true">
              {['8.1', '8.2', '8.3'].map((s) => (f[s] ? <span key={s} style={{ height: `${(f[s] / max) * 160}px`, background: f.mes === 'sin fecha' ? '#B8C4D4' : COLOR_SUB[s] }} /> : null))}
            </span>
          </Tag>
        ))}
      </div>
      <div className="col-et" aria-hidden="true">{filas.map((f) => <span key={f.mes}>{mesCorto(f.mes)}</span>)}</div>
    </div>
  );
}

export function Leyenda() {
  return (
    <div className="leyenda">
      {['8.1', '8.2', '8.3'].map((s) => <span key={s}><span className="punto" style={{ background: COLOR_SUB[s] }} aria-hidden="true" />{s} {NOMBRE_SUB[s]}</span>)}
    </div>
  );
}

export function Bloque({ titulo, nota, children, acciones, id }) {
  return (
    <section className="bloque" aria-labelledby={id}>
      <div className="bloque-cab">
        <h2 id={id}>{titulo}</h2>
        {nota && <span className="nota">{nota}</span>}
        {acciones}
      </div>
      {children}
    </section>
  );
}

export function SupuestosAlertas({ m, limite }) {
  const alertas = limite ? m.alertas.slice(0, limite) : m.alertas;
  return (
    <Bloque titulo="Supuestos y alertas" id="sup-alertas" nota={`${m.alertas.length} alertas`}>
      <ul className="lista">
        {m.supuestos.map((s) => <li key={s}><strong>Supuesto:</strong> {s}</li>)}
        {alertas.map((a, i) => <li key={i}><span className="chip aviso">{a.tipo}</span> {a.texto}</li>)}
      </ul>
      {limite && m.alertas.length > limite && <a href="#/archivos">Ver las {m.alertas.length} alertas en Archivos</a>}
    </Bloque>
  );
}

export const enmascarar = (doc, ver) => {
  if (!doc) return '—';
  if (ver) return doc;
  return doc.length <= 4 ? '••••' : '••••' + doc.slice(-4);
};
