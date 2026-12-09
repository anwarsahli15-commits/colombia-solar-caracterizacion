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

// --- Decisiones humanas sobre una página, con historial ---------------------------------
// Cada decisión guarda: fecha y hora, tipo, valor anterior, valor nuevo, motivo, observación y
// responsable (texto libre: el tablero no tiene usuarios). Nada se borra del historial.
const ahoraIso = () => new Date().toISOString();
function conPagina(fp, i, cambio) {
  return db.actualizar(fp, (rec) => {
    if (!rec.conteo?.paginas) return null;
    const paginas = rec.conteo.paginas.map((p) => (p.i === i ? cambio(p) : p));
    return { ...rec, conteo: { ...rec.conteo, paginas } };
  });
}
const entrada = (tipo, antes, despues, { motivo = '', observacion = '', responsable = '' } = {}) => ({
  fecha: ahoraIso(), tipo, antes, despues, motivo: String(motivo).slice(0, 120), observacion: String(observacion).slice(0, 500), responsable: String(responsable).slice(0, 80),
});

// Fija el número real de asistentes de una página (anterior = lo que mostraba la app).
export function revisarPagina(fp, i, valor, anterior, datos = {}) {
  const v = Math.max(0, Math.min(80, Math.round(Number(valor))));
  if (!Number.isFinite(v)) return Promise.resolve(null);
  return conPagina(fp, i, (p) => {
    const { corregido, ...resto } = p;
    return { ...resto, revision: { valor: v, fecha: ahoraIso(), motivo: datos.motivo || '', observacion: datos.observacion || '', responsable: datos.responsable || '' },
      historial: [...(p.historial || []), entrada('conteo', anterior, v, datos)] };
  });
}

// Quita la revisión humana (vuelve el conteo automático); queda en el historial.
export function anularRevision(fp, i, datos = {}) {
  return conPagina(fp, i, (p) => {
    const { corregido, revision, ...resto } = p;
    const antes = revision?.valor ?? corregido ?? null;
    return { ...resto, historial: [...(p.historial || []), entrada('anulación', antes, null, datos)] };
  });
}

// Una persona indica que la página no es una lista de asistencia (acta, foto, formato): vale 0.
export function marcarNoLista(fp, i, anterior, datos = {}) {
  return conPagina(fp, i, (p) => {
    const { corregido, ...resto } = p;
    return { ...resto, revision: { valor: 0, noEsLista: true, fecha: ahoraIso(), motivo: datos.motivo || 'No es lista de asistencia', observacion: datos.observacion || '', responsable: datos.responsable || '' },
      historial: [...(p.historial || []), entrada('no es lista', anterior, 0, { ...datos, motivo: datos.motivo || 'No es lista de asistencia' })] };
  });
}

// Revisión de un archivo completo (capacitaciones). 'aprobado': una persona miró todas las páginas
// y confirma los números (cada página queda como revisada con su valor); 'observado': hay algo mal
// y queda anotado hasta corregirlo. `paginas` = [{ i, valor }] con el número que se ve en pantalla.
export function revisarArchivo(fp, decision, paginas = [], datos = {}) {
  const fecha = ahoraIso();
  return db.actualizar(fp, (rec) => {
    const valores = new Map(paginas.map((x) => [x.i, x.valor]));
    let conteo = rec.conteo;
    if (decision === 'aprobado' && conteo?.paginas) {
      conteo = { ...conteo, paginas: conteo.paginas.map((p) => {
        if (!valores.has(p.i) || p.revision) return p;
        const v = valores.get(p.i);
        return { ...p, revision: { valor: v, fecha, motivo: 'Archivo aprobado: conteo confirmado', observacion: datos.observacion || '', responsable: datos.responsable || '' },
          historial: [...(p.historial || []), entrada('conteo', v, v, { ...datos, motivo: 'Archivo aprobado: conteo confirmado' })] };
      }) };
    }
    const aprobacion = { estado: decision, fecha, observacion: String(datos.observacion || '').slice(0, 500), responsable: String(datos.responsable || '').slice(0, 80), total: datos.total ?? null };
    return { ...rec, conteo, aprobacion, historialAprobacion: [...(rec.historialAprobacion || []), aprobacion] };
  });
}

// Decide si una página parecida a otra es la misma hoja ('si') o no ('no').
export function decidirDuplicado(fp, i, decision, datos = {}) {
  return conPagina(fp, i, (p) => ({ ...p, decisionDuplicado: decision,
    historial: [...(p.historial || []), entrada('duplicado', p.decisionDuplicado || 'sin decidir', decision === 'si' ? 'es la misma hoja' : 'no es la misma hoja', datos)] }));
}

// Compatibilidad: corrección rápida sin motivo (la usa la versión anterior de la pantalla).
export function corregirPagina(rec, i, valor) {
  if (valor === null || valor === '') return anularRevision(rec.fp, i, { motivo: 'corrección borrada' });
  return revisarPagina(rec.fp, i, valor, null, { motivo: 'corrección rápida' });
}

// Conteo manual de registros de un archivo (cuando no hay lectura con IA).
export async function guardarManual(rec, registros) {
  return db.actualizar(rec.fp, (r) => {
    if (registros === null) { const { manual, ...resto } = r; return { ...resto, historialManual: [...(r.historialManual || []), { fecha: ahoraIso(), antes: r.manual?.registros ?? null, despues: null }] }; }
    const n = Math.max(0, Math.min(5000, Math.round(Number(registros) || 0)));
    return { ...r, manual: { registros: n, en: ahoraIso() }, historialManual: [...(r.historialManual || []), { fecha: ahoraIso(), antes: r.manual?.registros ?? null, despues: n }] };
  });
}

// Lector del contenido de un archivo cargado en esta sesión (para descargar soportes).
export const lectorDe = (fp) => lectores.get(fp);

// --- Conteo automático de asistentes (sin IA) ---------------------------------
export const VERSION_CONTEO = 8;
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
      // Capacitaciones: se guarda la imagen de TODAS las páginas para poder revisarlas en cualquier momento.
      const c = await contarPdf(blob, { cancelado, renglones, todasLasVistas: rec.clas.sub === '8.2' });
      if (cancelado?.()) break;
      estado.filas += c.total;
      // Se guarda sobre el registro ACTUAL (no la copia del inicio) y se conserva todo lo humano
      // de cada página: revisión, decisión de duplicado e historial.
      await db.actualizar(rec.fp, (actual) => {
        const humanas = new Map((actual.conteo?.paginas || []).map((p) => [p.i, p]));
        const paginas = c.paginas.map((p) => {
          const h = humanas.get(p.i);
          if (!h) return p;
          const out = { ...p };
          for (const k of ['revision', 'corregido', 'decisionDuplicado', 'historial']) if (h[k] !== undefined) out[k] = h[k];
          return out;
        });
        return { ...actual, conteo: { v: VERSION_CONTEO, ...c, paginas, en: new Date().toISOString() } };
      });
    } catch (e) {
      estado.errores++;
      // El error queda registrado: el archivo cuenta como pendiente, nunca como cero.
      await db.actualizar(rec.fp, (actual) => ({ ...actual, conteo: { v: VERSION_CONTEO, total: 0, error: String(e?.message || e).slice(0, 200), paginas: actual.conteo?.paginas || [], en: new Date().toISOString() } }));
    }
    estado.hechos++;
    onProgreso?.({ ...estado, actual: rec.nombre });
  }
  return estado;
}
