// Recorre las páginas de un PDF. Las que traen texto digital son actas (se leen sin imagen);
// las escaneadas se rasterizan y se cuentan (conteo.js en un Web Worker). Ver contarPdf.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { detectFecha, norm } from './classify.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ANCHO_OBJETIVO = 1600; // px: suficiente para leer letra a mano sin pasar 4 MB

// Huella perceptual (dHash 9x8) para detectar páginas escaneadas dos veces.
function dHash(canvas) {
  const c = document.createElement('canvas');
  c.width = 9; c.height = 8;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(canvas, 0, 0, 9, 8);
  const d = x.getImageData(0, 0, 9, 8).data;
  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let i = 0; i < 8; i++) {
      const a = (y * 9 + i) * 4;
      const b = a + 4;
      const la = d[a] * 0.3 + d[a + 1] * 0.59 + d[a + 2] * 0.11;
      const lb = d[b] * 0.3 + d[b + 1] * 0.59 + d[b + 2] * 0.11;
      bits += la > lb ? '1' : '0';
    }
  }
  return bits;
}
const distancia = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };

// Busca la fecha del encabezado de un acta digital ("Fecha ... 26 junio 2026").
export function fechaDeTexto(texto) {
  const t = norm(texto);
  const i = t.indexOf('FECHA');
  if (i >= 0) {
    const d = detectFecha(t.slice(i, i + 160));
    if (d) return d;
  }
  const cod = t.match(/\b(20\d{6})-[A-Z0-9]+-[A-Z]+\d*/);
  if (cod) return detectFecha(cod[0]);
  return null;
}

// Devuelve [{ i, tipo:'texto', texto, fecha } | { i, tipo:'imagen', b64, hash, duplicadaDe }]
export async function paginasDePdf(blob, { cancelado, ancho = ANCHO_OBJETIVO, solo = null } = {}) {
  const datos = new Uint8Array(await blob.arrayBuffer());
  const tarea = pdfjs.getDocument({ data: datos, isEvalSupported: false, wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`, useWasm: true });
  const doc = await tarea.promise;
  const numPaginas = doc.numPages;
  const salida = [];
  const hashes = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      if (cancelado?.()) break;
      if (solo && !solo.has(i)) continue;
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const texto = tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
      if (texto.length > 250) {
        salida.push({ i, tipo: 'texto', texto: texto.slice(0, 4000), fecha: fechaDeTexto(texto) });
        page.cleanup();
        continue;
      }
      const v1 = page.getViewport({ scale: 1 });
      const escala = Math.min(4, ancho / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale: escala });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
      const hash = dHash(canvas);
      const previa = hashes.findIndex((h) => distancia(h, hash) <= 3);
      hashes.push(hash);
      let calidad = 0.78;
      let b64 = canvas.toDataURL('image/jpeg', calidad).split(',')[1];
      while (b64.length > 3_600_000 && calidad > 0.4) {
        calidad -= 0.15;
        b64 = canvas.toDataURL('image/jpeg', calidad).split(',')[1];
      }
      salida.push({ i, tipo: 'imagen', b64, hash, duplicadaDe: previa >= 0 ? previa + 1 : null, miniatura: miniatura(canvas) });
      canvas.width = 0; canvas.height = 0;
      page.cleanup();
    }
  } finally {
    await tarea.destroy();
  }
  return { numPaginas, paginas: salida };
}

function miniatura(canvas, lado = 360) {
  const c = document.createElement('canvas');
  const k = lado / Math.max(canvas.width, canvas.height);
  c.width = Math.round(canvas.width * k);
  c.height = Math.round(canvas.height * k);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', lado < 360 ? 0.55 : 0.6);
}

// Conteo automático (sin IA): cuenta filas diligenciadas de cada página escaneada.
const LADO_CONTEO = 1400;

// El conteo corre en un Web Worker; si el navegador no lo permite, en el hilo principal.
let trabajador = null;
let pendientes = new Map();
let siguienteId = 1;
function obtenerTrabajador() {
  if (trabajador !== null) return trabajador;
  try {
    trabajador = new Worker(new URL('./conteoWorker.js', import.meta.url), { type: 'module' });
    trabajador.onmessage = (e) => {
      const pend = pendientes.get(e.data.id);
      if (!pend) return;
      pendientes.delete(e.data.id);
      if (e.data.error) pend.reject(new Error(e.data.error)); else pend.resolve(e.data.r);
    };
    trabajador.onerror = () => { // el worker no pudo arrancar: se sigue sin él
      for (const p of pendientes.values()) p.reject(new Error('worker'));
      pendientes = new Map();
      trabajador = false;
    };
  } catch { trabajador = false; }
  return trabajador;
}
async function contarImagen(imageData, opciones) {
  const w = obtenerTrabajador();
  if (w) {
    try {
      const id = siguienteId++;
      const copia = imageData.data.slice().buffer; // el original se sigue usando (huellas)
      return await new Promise((resolve, reject) => {
        pendientes.set(id, { resolve, reject });
        w.postMessage({ id, buffer: copia, width: imageData.width, height: imageData.height, opciones }, [copia]);
      });
    } catch (e) {
      if (e.message !== 'worker') throw e;
    }
  }
  const { contarFilasPagina } = await import('./conteo.js');
  const { detalle, cols, llena, llenaB, yTabla, ...ligero } = contarFilasPagina(imageData, opciones);
  return ligero;
}

// Huella criptográfica (SHA-256) de la imagen reducida a 256 px en gris: dos páginas con la misma
// huella tienen exactamente el mismo contenido (duplicado confirmado).
async function huellaContenido(canvas) {
  const c = document.createElement('canvas');
  const k = 256 / Math.max(canvas.width, canvas.height);
  c.width = Math.max(1, Math.round(canvas.width * k));
  c.height = Math.max(1, Math.round(canvas.height * k));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(canvas, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  const g = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114) >> 2;
  if (!globalThis.crypto?.subtle) return null;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', g));
  return Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function contarPdf(blob, { cancelado, renglones = false, todasLasVistas = false } = {}) {
  const datos = new Uint8Array(await blob.arrayBuffer());
  const tarea = pdfjs.getDocument({ data: datos, isEvalSupported: false, wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`, useWasm: true });
  const doc = await tarea.promise;
  const numPaginas = doc.numPages;
  const paginas = [];
  let fechaContenido = null;
  try {
    for (let i = 1; i <= numPaginas; i++) {
      if (cancelado?.()) break;
      // Cada página por separado: si una falla, se registra el error y se sigue con las demás.
      let canvas = null;
      try {
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        const texto = tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
        const esTexto = texto.length > 250;
        if (esTexto) {
          const f = fechaDeTexto(texto);
          if (f && !fechaContenido) fechaContenido = f;
          if (!todasLasVistas) {
            paginas.push({ i, texto: true, filas: 0 });
            page.cleanup();
            continue;
          }
        }
        const v1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(3, LADO_CONTEO / Math.max(v1.width, v1.height)) });
        canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
        page.cleanup();
        if (esTexto) { // acta digital de una capacitación: solo se guarda la imagen para revisarla
          paginas.push({ i, texto: true, filas: 0, vista: canvas.toDataURL('image/jpeg', 0.62), mini: miniatura(canvas, 300) });
          continue;
        }
        const hash = dHash(canvas);
        const hc = await huellaContenido(canvas);
        const r = await contarImagen(ctx.getImageData(0, 0, canvas.width, canvas.height), { renglones, pagina: i });
        const pag = {
          i, filas: r.filas, filasA: r.filasA ?? r.filas, filasB: r.filasB ?? r.filas, coinciden: r.coinciden ?? null,
          tabla: !!r.tabla, estimado: !!r.estimado, revisar: !!r.revisar, motivos: r.motivos || [], dosTablas: !!r.dosTablas, foto: !!r.foto,
          filasImpresas: r.filasImpresas || 0, giro: r.giro || 0, blanco: Math.round((r.blanco || 0) * 100) / 100,
          calidad: Number.isFinite(r.calidad) ? Math.round(r.calidad * 100) / 100 : null,
          filasDudosas: r.filasDudosas || 0, filasSoloFirma: r.filasSoloFirma || 0, filasNoLeidas: r.filasNoLeidas || 0,
          huella: r.huella || '', geo: r.geo || null, perfil: r.perfil || null, perfilEnc: r.perfilEnc || null, irregularidad: r.irregularidad ?? null,
          ...(r.formulario ? { formulario: true } : {}), ...(r.zonaFoto ? { zonaFoto: Math.round(r.zonaFoto * 100) / 100 } : {}),
          h: hash, hc, mini: miniatura(canvas, 300),
          origen: { ancho: canvas.width, alto: canvas.height },
          ...(renglones ? { formato: 'registro' } : {}),
        };
        // La imagen completa (1400 px) se guarda para auditar en línea toda página con filas o con dudas.
        if (todasLasVistas || pag.filas > 0 || pag.revisar || pag.coinciden === false || pag.dosTablas || (!pag.tabla && !pag.foto && pag.blanco > 0.55)) {
          pag.vista = canvas.toDataURL('image/jpeg', 0.62);
        }
        paginas.push(pag);
      } catch (e) {
        paginas.push({ i, error: String(e?.message || e).slice(0, 200), filas: 0 });
      } finally {
        if (canvas) { canvas.width = 0; canvas.height = 0; }
      }
    }
  } finally {
    await tarea.destroy();
  }
  return { numPaginas, paginas, total: paginas.reduce((n, p) => n + (p.filas || 0), 0), fechaContenido, completo: paginas.length === numPaginas };
}
