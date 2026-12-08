// Recorre las páginas de un PDF: las que traen texto se leen directo (actas digitales);
// las escaneadas se convierten en imagen JPEG para leerlas con IA. Detecta páginas repetidas.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { detectFecha, norm } from './classify.js';
import { contarFilasPagina } from './conteo.js';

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

export async function contarPdf(blob, { cancelado, renglones = false } = {}) {
  const datos = new Uint8Array(await blob.arrayBuffer());
  const tarea = pdfjs.getDocument({ data: datos, isEvalSupported: false, wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`, useWasm: true });
  const doc = await tarea.promise;
  const numPaginas = doc.numPages;
  const paginas = [];
  let fechaContenido = null;
  try {
    for (let i = 1; i <= numPaginas; i++) {
      if (cancelado?.()) break;
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const texto = tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
      if (texto.length > 250) {
        const f = fechaDeTexto(texto);
        if (f && !fechaContenido) fechaContenido = f;
        paginas.push({ i, texto: true, filas: 0 });
        page.cleanup();
        continue;
      }
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, LADO_CONTEO / Math.max(v1.width, v1.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
      const hash = dHash(canvas);
      const r = contarFilasPagina(ctx.getImageData(0, 0, canvas.width, canvas.height), { renglones, pagina: i });
      const pag = {
        i, filas: r.filas, filasA: r.filasA ?? r.filas, filasB: r.filasB ?? r.filas, coinciden: r.coinciden ?? null,
        tabla: r.tabla, estimado: !!r.estimado, revisar: !!r.revisar, motivos: r.motivos || [], dosTablas: !!r.dosTablas, foto: !!r.foto,
        filasImpresas: r.filasImpresas || 0, giro: r.giro || 0, blanco: Math.round((r.blanco || 0) * 100) / 100,
        h: hash, mini: miniatura(canvas, 300),
      };
      // Páginas dudosas: se guarda la imagen completa (1400 px) para revisarla en línea en
      // Verificación sin volver a cargar el ZIP ni descargar el PDF.
      const dudosa = r.revisar || r.coinciden === false || r.dosTablas || (!r.tabla && !r.estimado && !r.foto && (r.blanco ?? 1) > 0.55);
      if (dudosa) pag.vista = canvas.toDataURL('image/jpeg', 0.75);
      // La misma hoja escaneada dos veces: misma huella de la página Y mismo conteo con los dos métodos.
      const previa = paginas.find((q) => q.h && !q.duplicadaDe && distancia(q.h, hash) <= 3 && q.filasA === pag.filasA && q.filasB === pag.filasB);
      if (previa) { pag.duplicadaDe = previa.i; pag.filasLeidas = pag.filas; pag.filas = 0; }
      paginas.push(pag);
      canvas.width = 0; canvas.height = 0;
      page.cleanup();
    }
  } finally {
    await tarea.destroy();
  }
  return { numPaginas, paginas, total: paginas.reduce((n, p) => n + p.filas, 0), fechaContenido };
}
