// Almacén local (IndexedDB) del navegador. Guarda la huella de cada archivo ya usado,
// su clasificación y lo leído de sus páginas, para no contar dos veces el mismo archivo.
const NOMBRE = 'tablero-componente-8';
const VERSION = 1;

let dbPromise = null;
function abrir() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('archivos')) db.createObjectStore('archivos', { keyPath: 'fp' });
      if (!db.objectStoreNames.contains('cargas')) db.createObjectStore('cargas', { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, modo, fn) {
  return abrir().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, modo);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const todos = (store = 'archivos') => tx(store, 'readonly', (s) => s.getAll());

// Si cambiaron las reglas de clasificación, se reclasifican los registros guardados
// desde sus rutas (sin perder lo leído ni los conteos manuales).
export async function todosActualizados() {
  const { classify, VERSION_CLASIFICACION } = await import('./classify.js');
  const regs = await todos();
  const cambiados = [];
  for (const r of regs) {
    if (r.clas?.v === VERSION_CLASIFICACION) continue;
    const cs = r.paths.map((p) => classify(p));
    const sectores = [...new Set(cs.flatMap((c) => c.sectores))];
    const clas = { ...cs[0], sectores: sectores.length > 1 ? sectores.filter((x) => x !== 'Sin sector') : sectores };
    Object.assign(r, { clas });
    cambiados.push(r);
  }
  if (cambiados.length) await guardarVarios(cambiados);
  return regs;
}
export const guardar = (rec, store = 'archivos') => tx(store, 'readwrite', (s) => { s.put(rec); });

// Lee y escribe un registro en UNA transacción: evita que el conteo en segundo plano y una
// corrección hecha a mano se pisen (cada uno partía de una copia vieja del registro).
export function actualizar(fp, cambio) {
  return abrir().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction('archivos', 'readwrite');
    const s = t.objectStore('archivos');
    let nuevo = null;
    const req = s.get(fp);
    req.onsuccess = () => {
      if (!req.result) return;
      nuevo = cambio(req.result);
      if (nuevo) s.put(nuevo);
    };
    t.oncomplete = () => resolve(nuevo);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
export const guardarVarios = (recs, store = 'archivos') => tx(store, 'readwrite', (s) => { for (const r of recs) s.put(r); });
export const borrarTodo = () => Promise.all([tx('archivos', 'readwrite', (s) => { s.clear(); }), tx('cargas', 'readwrite', (s) => { s.clear(); })]);

// El respaldo lleva todo lo contado, las correcciones y su historial. Las imágenes completas de
// las páginas (vista) no van: pesan mucho y se regeneran al volver a cargar el ZIP.
export async function exportar({ conImagenes = false } = {}) {
  const [archivos, cargas] = await Promise.all([todos('archivos'), todos('cargas')]);
  const limpio = conImagenes ? archivos : archivos.map((r) => (r.conteo?.paginas
    ? { ...r, conteo: { ...r.conteo, paginas: r.conteo.paginas.map(({ vista, ...p }) => p) } } : r));
  return { formato: 'tablero-componente-8', version: 2, exportado: new Date().toISOString(), archivos: limpio, cargas };
}

// Une lo humano de dos versiones de las mismas páginas: decisiones, revisiones e historial.
function unirPaginas(actual = [], otro = []) {
  const deOtro = new Map(otro.map((p) => [p.i, p]));
  return actual.map((p) => {
    const q = deOtro.get(p.i);
    if (!q) return p;
    const hist = [...(p.historial || []), ...(q.historial || [])];
    const unico = [...new Map(hist.map((h) => [`${h.fecha}|${h.tipo}|${h.despues}`, h])).values()].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const masNueva = (x, y) => ((x?.fecha || '') >= (y?.fecha || '') ? x : y);
    const revision = p.revision || q.revision ? masNueva(p.revision, q.revision) : undefined;
    const r = { ...p, historial: unico.length ? unico : undefined };
    if (revision) r.revision = revision;
    if (!p.vista && q.vista) r.vista = q.vista;
    if (q.decisionDuplicado && !p.decisionDuplicado) r.decisionDuplicado = q.decisionDuplicado;
    if (Number.isFinite(q.corregido) && !Number.isFinite(p.corregido)) r.corregido = q.corregido;
    return r;
  });
}

// Importa un respaldo sin perder nada: archivos nuevos entran; en los ya registrados se unen
// rutas, conteos (gana el más reciente) y todas las correcciones humanas con su historial.
export async function importar(obj) {
  if (obj?.formato !== 'tablero-componente-8' || !Array.isArray(obj.archivos)) throw new Error('El archivo no es un respaldo de este tablero.');
  const actuales = new Map((await todos()).map((r) => [r.fp, r]));
  const cambios = [];
  for (const r of obj.archivos) {
    if (!r || typeof r.fp !== 'string' || !Array.isArray(r.paths)) continue;
    const a = actuales.get(r.fp);
    if (!a) { cambios.push(r); continue; }
    const conteoReciente = !a.conteo || (r.conteo && (r.conteo.v || 0) >= (a.conteo.v || 0) && (r.conteo.en || '') > (a.conteo.en || ''));
    const base = conteoReciente && r.conteo ? r.conteo : a.conteo;
    const otro = base === r.conteo ? a.conteo : r.conteo;
    const conteo = base ? { ...base, paginas: unirPaginas(base.paginas, otro?.paginas) } : undefined;
    const manual = [a.manual, r.manual].filter(Boolean).sort((x, y) => (y.en || '').localeCompare(x.en || ''))[0];
    const unido = { ...a, paths: [...new Set([...a.paths, ...r.paths])], conteo, manual, lectura: a.lectura || r.lectura };
    if (JSON.stringify(unido) !== JSON.stringify(a)) cambios.push(unido);
  }
  await guardarVarios(cambios);
  return cambios.length;
}

// Guarda el número de casa escrito a mano para una fila leída sin número.
export async function corregirCasa(fp, pagina, fila, valor) {
  const r = await tx('archivos', 'readonly', (s) => s.get(fp));
  if (!r) return;
  const casasCorregidas = { ...(r.casasCorregidas || {}) };
  const v = String(valor || '').trim().slice(0, 40);
  if (v) casasCorregidas[`${pagina}-${fila}`] = v; else delete casasCorregidas[`${pagina}-${fila}`];
  await guardar({ ...r, casasCorregidas });
}
