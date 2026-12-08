// Orquesta la carga: recorre ZIP o carpetas archivo por archivo, clasifica, guarda la
// huella de cada archivo; el conteo y su auditoría corren en este navegador, sin IA.
import { classify, ROLES_EVIDENCIA } from './classify.js';
import { recorrerZip, huellaArchivo } from './zipread.js';
import { contarPdf } from './pdfwork.js';
import * as db from './db.js';

// Lectores de contenido de esta sesión (no se guardan: el ZIP vive solo en memoria).
const lectores = new Map();
export const hayContenido = (fp) => lectores.has(fp);

function unirSectores(a, b) {
  const s = [...new Set([...a, ...b])];
  return s.length > 1 ? s.filter((x) => x !== 'Sin sector') : s;
}

export async function cargarFuentes(archivos, { onProgreso, cancelado } = {}) {
  const existentes = new Map((await db.todos()).map((r) => [r.fp, r]));
  const cambiados = new Map();
  const resumen = { fuentes: [], vistos: 0, nuevos: 0, yaRegistrados: 0, yaLeidos: 0, repetidosEnCarga: 0, avisos: [] };
  const vistosEnCarga = new Set();
  const ahora = new Date().toISOString();

  const registrar = async ({ ruta, tam, fp, leerBlob }, fuente) => {
    const c = classify(ruta);
    if (c.rol === 'basura') return;
    resumen.vistos++;
    if (leerBlob) lectores.set(fp, leerBlob);
    if (vistosEnCarga.has(fp)) resumen.repetidosEnCarga++;
    vistosEnCarga.add(fp);
    let r = cambiados.get(fp) || existentes.get(fp);
    if (r) {
      if (!cambiados.has(fp)) { // primera vez en esta carga de un archivo ya registrado antes
        resumen.yaRegistrados++;
        if (r.estado === 'leido') resumen.yaLeidos++;
      }
      if (!r.paths.includes(c.path)) {
        r = { ...r, paths: [...r.paths, c.path], clas: { ...r.clas, sectores: unirSectores(r.clas.sectores, c.sectores) } };
      }
      r = { ...r, ultimaVez: ahora, fuentes: [...new Set([...(r.fuentes || []), fuente])] };
    } else {
      resumen.nuevos++;
      r = { fp, paths: [c.path], nombre: c.nombre, tam, clas: c, estado: 'clasificado', primeraVez: ahora, ultimaVez: ahora, fuentes: [fuente] };
    }
    cambiados.set(fp, r);
    if (cambiados.size % 150 === 0) onProgreso?.({ ...resumen, actual: c.path });
  };

  // Separa ZIP de archivos sueltos (carpeta seleccionada).
  const zips = archivos.filter((f) => /\.zip$/i.test(f.name));
  const sueltos = archivos.filter((f) => !/\.zip$/i.test(f.name));

  for (const z of zips) {
    if (cancelado?.()) break;
    onProgreso?.({ ...resumen, actual: `Abriendo ${z.name} (${(z.size / 1048576).toFixed(0)} MB)` });
    const r = await recorrerZip(z, '', (e) => registrar(e, z.name), { cancelado });
    resumen.avisos.push(...r.avisos);
    resumen.fuentes.push({ nombre: z.name, tam: z.size, modo: r.modo });
  }
  if (sueltos.length) {
    let i = 0;
    for (const f of sueltos) {
      if (cancelado?.()) break;
      const ruta = f.webkitRelativePath || f.name;
      if (i++ % 20 === 0) onProgreso?.({ ...resumen, actual: `Calculando huellas: ${ruta}` });
      const fp = await huellaArchivo(f);
      await registrar({ ruta, tam: f.size, fp, leerBlob: async () => f }, 'carpeta');
    }
    resumen.fuentes.push({ nombre: `${sueltos.length} archivos de carpeta`, tam: sueltos.reduce((n, f) => n + f.size, 0), modo: 'carpeta' });
  }

  await db.guardarVarios([...cambiados.values()]);
  await db.guardar({ fecha: ahora, ...resumen, avisos: resumen.avisos.slice(0, 50) }, 'cargas');
  return resumen;
}

// Corrección a mano del número de asistentes de UNA página (después de mirarla en Verificación).
export async function corregirPagina(rec, i, valor) {
  const paginas = (rec.conteo?.paginas || []).map((p) => {
    if (p.i !== i) return p;
    const { corregido, ...resto } = p;
    return valor === null || valor === '' ? resto : { ...resto, corregido: Math.max(0, Math.min(80, Math.round(Number(valor) || 0))) };
  });
  await db.guardar({ ...rec, conteo: { ...rec.conteo, paginas } });
}

// Conteo manual de registros de un archivo (cuando no hay lectura con IA).
export async function guardarManual(rec, registros) {
  if (registros === null) { const { manual, ...resto } = rec; await db.guardar(resto); return; } // quitar corrección
  const n = Math.max(0, Math.min(5000, Math.round(Number(registros) || 0)));
  await db.guardar({ ...rec, manual: { registros: n, en: new Date().toISOString() } });
}

// Lector del contenido de un archivo cargado en esta sesión (para descargar soportes).
export const lectorDe = (fp) => lectores.get(fp);

// --- Conteo automático de asistentes (sin IA) ---------------------------------
export const VERSION_CONTEO = 6;
export function porContar(registros) {
  return registros.filter((r) => ROLES_EVIDENCIA.has(r.clas.rol) && /\.pdf$/i.test(r.nombre)
    && r.conteo?.v !== VERSION_CONTEO && lectores.has(r.fp));
}

export async function contarArchivos(lista, { onProgreso, cancelado } = {}) {
  const estado = { archivos: lista.length, hechos: 0, filas: 0, errores: 0 };
  for (const rec of lista) {
    if (cancelado?.()) break;
    onProgreso?.({ ...estado, actual: rec.nombre });
    try {
      const blob = await lectores.get(rec.fp)();
      // Registros de recepción (renglones dobles, líneas tenues): se permite contar renglones de escritura.
      const renglones = /Cuidemos nuestro sistema|material pedag/i.test(rec.clas.tema);
      const c = await contarPdf(blob, { cancelado, renglones });
      if (cancelado?.()) break;
      estado.filas += c.total;
      // Las correcciones hechas a mano en páginas se conservan al volver a contar.
      const previas = new Map((rec.conteo?.paginas || []).filter((p) => Number.isFinite(p.corregido)).map((p) => [p.i, p.corregido]));
      c.paginas = c.paginas.map((p) => (previas.has(p.i) ? { ...p, corregido: previas.get(p.i) } : p));
      await db.guardar({ ...rec, conteo: { v: VERSION_CONTEO, ...c, en: new Date().toISOString() } });
    } catch (e) {
      estado.errores++;
      await db.guardar({ ...rec, conteo: { v: VERSION_CONTEO, total: 0, error: e.message, paginas: [], en: new Date().toISOString() } });
    }
    estado.hechos++;
    onProgreso?.({ ...estado, actual: rec.nombre });
  }
  return estado;
}
