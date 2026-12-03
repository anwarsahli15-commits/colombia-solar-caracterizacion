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
export const guardarVarios = (recs, store = 'archivos') => tx(store, 'readwrite', (s) => { for (const r of recs) s.put(r); });
export const borrarTodo = () => Promise.all([tx('archivos', 'readwrite', (s) => { s.clear(); }), tx('cargas', 'readwrite', (s) => { s.clear(); })]);

export async function exportar() {
  const [archivos, cargas] = await Promise.all([todos('archivos'), todos('cargas')]);
  return { formato: 'tablero-componente-8', version: 1, exportado: new Date().toISOString(), archivos, cargas };
}

export async function importar(obj) {
  if (obj?.formato !== 'tablero-componente-8' || !Array.isArray(obj.archivos)) throw new Error('El archivo no es un respaldo de este tablero.');
  const actuales = new Map((await todos()).map((r) => [r.fp, r]));
  const nuevos = [];
  for (const r of obj.archivos) {
    if (!r || typeof r.fp !== 'string') continue;
    const a = actuales.get(r.fp);
    // Gana el registro con más información leída.
    if (!a || (r.estado === 'leido' && a.estado !== 'leido')) nuevos.push(r);
  }
  await guardarVarios(nuevos);
  return nuevos.length;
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
