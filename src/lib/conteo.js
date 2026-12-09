// Conteo automático de filas diligenciadas en planillas de asistencia escaneadas, sin IA y gratis.
// Sigue el mismo método con el que una persona revisa una planilla:
//   1. ¿Es una lista? Las páginas con texto digital son actas; las fotos (poco papel blanco) no son listas.
//   2. Ubica la tabla, endereza la página (90° y ±8°) y encuentra la columna "No.".
//   3. Descarta el encabezado impreso (títulos de columna, barra oscura, fila más alta).
//   4. Lee fila por fila, dos veces y con dos criterios distintos:
//        A · ¿hay tinta en nombre o documento? (cantidad de tinta en las celdas)
//        B · ¿hay LETRA a mano? (trazos con altura de letra, después de borrar lo impreso igual en todas las filas)
//      Si A y B coinciden, el número queda verificado; si no, se toma el menor y la página se marca para revisar.
//   5. Revisa lo raro: filas llenas separadas por varias vacías, dos tablas en la misma imagen,
//      la misma hoja escaneada dos veces.
// Validado con las actas del 7, 8 y 9 de julio de 7 de Abril: 108/109, 61/61 y 88/88 filas.

const UMBRAL_TINTA = 150; // gris < 150 = tinta

// Umbral adaptativo: compara cada píxel con el promedio de su vecindario (31 px), para que
// las fotos de planillas con sombras o líneas grises también se lean.
export function mascara(imageData) {
  const { data, width: W, height: H } = imageData;
  const g = new Float32Array(W * H);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114;
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let fila = 0;
    for (let x = 0; x < W; x++) { fila += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + fila; }
  }
  const r = 15;
  const m = new Uint8Array(W * H);
  const ml = new Uint8Array(W * H); // máscara sensible para líneas grises claras
  let blancos = 0;
  for (let i = 0; i < g.length; i++) if (g[i] > 200) blancos++;
  for (let y = 0; y < H; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(W, x + r + 1);
      const suma = I[yb * (W + 1) + xb] - I[ya * (W + 1) + xb] - I[yb * (W + 1) + xa] + I[ya * (W + 1) + xa];
      const media = suma / ((yb - ya) * (xb - xa));
      const v = g[y * W + x];
      m[y * W + x] = v < UMBRAL_TINTA || (v < media * 0.82 && v < 215) ? 1 : 0;
      ml[y * W + x] = m[y * W + x] || (v < media * 0.9 && v < 235) ? 1 : 0;
    }
  }
  return { m, ml, W, H, blanco: blancos / g.length };
}

// Gira 90° (sentido antihorario, como PIL rotate(90, expand)).
function rotar90({ m, W, H }) {
  const o = new Uint8Array(W * H);
  // nueva imagen: ancho H, alto W. Punto (x,y) -> (y, W-1-x)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) o[(W - 1 - x) * H + y] = 1;
  return { m: o, W: H, H: W };
}

// Puntaje de alineación horizontal para un ángulo: suma de cuadrados de la proyección por filas.
function puntaje(puntos, cx, cy, H, ang) {
  const t = (ang * Math.PI) / 180;
  const s = Math.sin(t), c = Math.cos(t);
  const hist = new Float64Array(H + 200);
  for (let i = 0; i < puntos.length; i += 2) {
    const y = Math.round((puntos[i] - cx) * s + (puntos[i + 1] - cy) * c + cy) + 100;
    if (y >= 0 && y < hist.length) hist[y]++;
  }
  let sc = 0;
  for (let i = 0; i < hist.length; i++) sc += hist[i] * hist[i];
  return sc;
}

function puntosDe({ m, W, H }, paso = 2) {
  const p = [];
  for (let y = 0; y < H; y += paso) for (let x = 0; x < W; x += paso) if (m[y * W + x]) p.push(x, y);
  return p;
}

// Endereza con giro inverso (vecino más cercano), mismo tamaño.
function enderezar({ m, W, H }, ang) {
  if (Math.abs(ang) < 1e-6) return { m, W, H };
  const t = (ang * Math.PI) / 180;
  const s = Math.sin(t), c = Math.cos(t);
  const cx = W / 2, cy = H / 2;
  const o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // la salida (x,y) viene de girar el punto -ang
      const dx = x - cx, dy = y - cy;
      const sx = Math.round(dx * c + dy * s + cx);
      const sy = Math.round(-dx * s + dy * c + cy);
      if (sx >= 0 && sx < W && sy >= 0 && sy < H && m[sy * W + sx]) o[y * W + x] = 1;
    }
  }
  return { m: o, W, H };
}

const mediana = (a) => { const b = [...a].sort((x, y) => x - y); const n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : 0; };
const percentil = (a, q) => { const b = [...a].sort((x, y) => x - y); if (!b.length) return 0; const i = (b.length - 1) * q; const lo = Math.floor(i), hi = Math.ceil(i); return b[lo] + (b[hi] - b[lo]) * (i - lo); };


function agrupar(indices, tolerancia) {
  const g = [];
  for (const v of indices) {
    if (g.length && v - g[g.length - 1][g[g.length - 1].length - 1] <= tolerancia) g[g.length - 1].push(v);
    else g.push([v]);
  }
  return g;
}

function mediaRect(img, x0, y0, x1, y1) {
  const { m, W } = img;
  let n = 0, t = 0;
  for (let y = Math.max(0, y0); y < y1; y++) for (let x = Math.max(0, x0); x < x1; x++) { t += m[y * W + x]; n++; }
  return n ? t / n : 0;
}

// Tinta de escritura en un rectángulo, sin las líneas impresas: se ignoran los tramos horizontales
// más largos que el 35 % del ancho (renglones de la tabla, también cuando cruzan la celda en diagonal
// por una hoja curva) y los verticales más altos que el 80 % (separadores de columna).
function tintaEscrita(img, x0, y0, x1, y1) {
  const { m, W, H } = img;
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(W, Math.round(x1)); y0 = Math.max(0, Math.round(y0)); y1 = Math.min(H, Math.round(y1));
  const w = x1 - x0, h = y1 - y0;
  if (w < 4 || h < 3) return 0;
  const d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!m[(y0 + y) * W + x0 + x]) { x++; continue; }
      let e = x;
      while (e < w && m[(y0 + y) * W + x0 + e]) e++;
      if (e - x <= 0.35 * w) for (let k = x; k < e; k++) d[y * w + k] = 1;
      x = e;
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!d[y * w + x]) { y++; continue; }
      let e = y;
      while (e < h && d[e * w + x]) e++;
      if (e - y > 0.8 * h) for (let k = y; k < e; k++) d[k * w + x] = 0;
      y = e;
    }
  }
  return { d, w, h };
}
const fraccion = (t) => (t && t.d ? t.d.reduce((n, v) => n + v, 0) / t.d.length : 0);

// Tinta que entra a la fila desde la de arriba (rabos de letras, firmas que bajan): componentes que
// tocan el borde superior de la franja. Devuelve la tinta que queda sin ellos.
function sinDerrame(t) {
  if (!t || !t.d) return 0;
  const { d, w, h } = t;
  const v = new Uint8Array(d.length);
  const pila = [];
  const borde = Math.max(1, Math.round(0.15 * h));
  for (let y = 0; y < borde; y++) for (let x = 0; x < w; x++) if (d[y * w + x]) { v[y * w + x] = 1; pila.push(y * w + x); }
  while (pila.length) {
    const k = pila.pop(), y = (k / w) | 0, x = k - y * w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
      const q = yy * w + xx;
      if (d[q] && !v[q]) { v[q] = 1; pila.push(q); }
    }
  }
  let n = 0;
  for (let i = 0; i < d.length; i++) if (d[i] && !v[i]) n++;
  return n / d.length;
}

const TRAMOS = 48;
function perfilTramos(img, x0, x1, y0, y1) {
  const out = [];
  for (let k = 0; k < TRAMOS; k++) {
    const u0 = x0 + ((x1 - x0) * k) / TRAMOS, u1 = x0 + ((x1 - x0) * (k + 1)) / TRAMOS;
    out.push(Math.round(1000 * fraccion(tintaEscrita(img, u0 + 1, y0, u1 - 1, y1))));
  }
  return out;
}

// Zona fotográfica: franja de al menos el 30 % del alto con muchos tonos medios (gris entre 60 y 185).
// Una lista escaneada o fotografiada es papel blanco y tinta: sus franjas no pasan de 0,21; las fotos
// del evento pegadas en una hoja con márgenes blancos superan 0,38 (medido en 415 páginas reales).
export function zonaFoto({ data, width: W, height: H }) {
  const N = 20, mid = new Array(N).fill(0), tot = new Array(N).fill(0);
  for (let y = 0; y < H; y += 3) {
    const s = Math.min(N - 1, Math.floor((y / H) * N));
    for (let x = 0; x < W; x += 3) {
      const i = (y * W + x) * 4;
      const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      tot[s]++;
      if (g > 60 && g < 185) mid[s]++;
    }
  }
  const f = mid.map((v, i) => (tot[i] ? v / tot[i] : 0));
  let mejor = 0;
  for (let i = 0; i + 6 <= N; i++) mejor = Math.max(mejor, f.slice(i, i + 6).reduce((n, v) => n + v, 0) / 6);
  return mejor;
}

// Irregularidad del alto de las filas, sin la tendencia lineal (la perspectiva de una foto agranda
// las filas de abajo de forma pareja; un acta o formulario alterna casillas de alto distinto).
// Listas reales: hasta 0,11. Actas de reunión y encuestas: 0,15 o más.
function irregularidad(alturas) {
  const n = alturas.length;
  if (n < 4) return 0;
  const mx = (n - 1) / 2, my = alturas.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0;
  alturas.forEach((y, x) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; });
  const b = sxy / sxx;
  const r = alturas.reduce((s, y, x) => s + (y - (my + b * (x - mx))) ** 2, 0) / n;
  return Math.sqrt(r) / my;
}

// Respaldo cuando no hay tabla reconocible pero la página es un formato (mucho papel blanco):
// cuenta renglones de escritura (bloques de tinta separados por espacio) bajo el encabezado.
// Segundo método, independiente de la cantidad de tinta: ¿hay ESCRITURA en el recuadro?
// Así lee una persona la planilla: ignora lo que está impreso igual en todas las filas (números,
// líneas, puntos guía) y mira si queda letra a mano. Por eso cada celda se compara con la
// "plantilla" de su columna (lo que se repite en la mayoría de filas) y solo se analiza lo que
// sobra. La letra a mano deja varios trazos separados (letras, palabras) con altura de letra y
// que cruzan muchas veces cada renglón de píxeles; una raya, un doblez, un punto o la tinta que
// baja de la fila de arriba dejan uno o dos trazos largos, planos o diminutos.
const ALTO_CELDA = 20;
function extraerCelda({ m, W }, x0, y0, x1, y1, saltar = []) {
  x0 = Math.max(0, Math.round(x0)); x1 = Math.round(x1);
  const w = Math.max(0, x1 - x0), h = Math.max(1, y1 - y0);
  const d = new Uint8Array(w * ALTO_CELDA);
  for (let yy = 0; yy < ALTO_CELDA; yy++) {
    const y = Math.round(y0 + ((yy + 0.5) * h) / ALTO_CELDA);
    for (let x = 0; x < w; x++) {
      const X = x0 + x;
      if (saltar.some((v) => X >= v - 3 && X <= v + 3)) continue;
      d[yy * w + x] = m[y * W + X];
    }
  }
  return { d, w };
}

// Plantilla de una columna: píxeles con tinta en al menos 3 de cada 4 filas (lo impreso),
// engrosada 1 px para absorber pequeños desplazamientos del escaneo.
function plantilla(celdas, w) {
  const n = celdas.length, cuenta = new Uint16Array(w * ALTO_CELDA);
  for (const c of celdas) for (let i = 0; i < c.length; i++) cuenta[i] += c[i];
  const t = new Uint8Array(w * ALTO_CELDA);
  for (let y = 0; y < ALTO_CELDA; y++) for (let x = 0; x < w; x++) {
    if (cuenta[y * w + x] < 0.75 * n) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < ALTO_CELDA && xx >= 0 && xx < w) t[yy * w + xx] = 1;
    }
  }
  return t;
}

function trazos(sub, w, h = ALTO_CELDA) {
  if (w < 8) return { comps: 0, cruces: 0, tinta: 0, ext: 0 };
  let tinta = 0;
  for (let i = 0; i < sub.length; i++) tinta += sub[i];
  let cruces = 0;
  for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) if (sub[y * w + x] && !sub[y * w + x - 1]) cruces++;
  cruces /= h;
  const visto = new Uint8Array(w * h);
  const pila = [];
  let comps = 0, ext0 = w, ext1 = 0;
  for (let k = 0; k < sub.length; k++) {
    if (!sub[k] || visto[k]) continue;
    let tam = 0, minx = w, maxx = 0, miny = h, maxy = 0;
    pila.push(k); visto[k] = 1;
    while (pila.length) {
      const q = pila.pop(); tam++;
      const qx = q % w, qy = (q - qx) / w;
      if (qx < minx) minx = qx; if (qx > maxx) maxx = qx;
      if (qy < miny) miny = qy; if (qy > maxy) maxy = qy;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = qx + dx, ny = qy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const r = ny * w + nx;
        if (sub[r] && !visto[r]) { visto[r] = 1; pila.push(r); }
      }
    }
    // trazo de letra: con algo de alto (no una raya fina) y que no cruce toda la celda
    if (tam >= 6 && maxx - minx < 0.9 * w && maxy - miny >= 0.25 * h) { comps++; if (minx < ext0) ext0 = minx; if (maxx > ext1) ext1 = maxx; }
  }
  return { comps, cruces, tinta: tinta / (w * h), ext: ext1 > ext0 ? (ext1 - ext0) / w : 0 };
}
const esEscritura = (t) => t.comps >= 3 && t.cruces >= 3.5 && t.ext >= 0.15 && t.tinta >= 0.015;

function contarRenglones({ m, W, H }) {
  const y0 = Math.floor(H * 0.22), y1 = Math.floor(H * 0.95);
  const x0 = Math.floor(W * 0.03), x1 = Math.floor(W * 0.97);
  const prof = new Float64Array(H);
  for (let y = y0; y < y1; y++) { let t = 0; for (let x = x0; x < x1; x++) t += m[y * W + x]; prof[y] = t; }
  const umbral = 0.012 * W;
  const bloques = [];
  let ini = -1, ultimo = -10;
  for (let y = y0; y < y1; y++) {
    if (prof[y] > umbral) { if (ini < 0 || y - ultimo > 3) { if (ini >= 0) bloques.push([ini, ultimo]); ini = y; } ultimo = y; }
  }
  if (ini >= 0) bloques.push([ini, ultimo]);
  // renglones manuscritos: alto entre 14 y 90 px (a 1400 px de lado mayor); descarta líneas de regla
  return bloques.filter(([a, b]) => b - a >= 14 && b - a <= 90).length;
}

// Registros de recepción (renglones altos, líneas finas, escritura que cruza las líneas):
// 1) confirma que la página tiene una rejilla de renglones con paso regular (si no, es otra hoja: 0);
// 2) cuenta los bloques de escritura bajo el encabezado; un bloque alto que ocupa varios renglones
//    se divide por el paso de la rejilla.
export function contarRejilla({ m, W, H }, L, { exigirColumnas = true } = {}) {
  const xa = Math.floor(W * 0.05), xb = Math.floor(W * 0.95);
  const perfil = (mm) => { const p = new Float64Array(H); for (let y = 0; y < H; y++) { let t = 0; for (let x = xa; x < xb; x++) t += mm[y * W + x]; p[y] = t / (xb - xa); } return p; };
  const pl = perfil(L || m);
  // líneas finas: picos angostos que sobresalen de su vecindario
  const picos = [];
  for (let y = 10; y < H - 11; y++) {
    if (pl[y] < pl[y - 1] || pl[y] < pl[y + 1]) continue;
    let izq = 1, der = 1;
    for (let k = 3; k <= 10; k++) { izq = Math.min(izq, pl[y - k]); der = Math.min(der, pl[y + k]); }
    if (pl[y] - Math.max(izq, der) > 0.08) {
      if (picos.length && y - picos[picos.length - 1] <= 6) continue;
      picos.push(y);
    }
  }
  // paso de la rejilla: la serie más larga de picos con separación regular
  let paso = 0, largo = 0, finRejilla = 0;
  for (let i = 0; i < picos.length; i++) {
    for (let j = i + 1; j < picos.length; j++) {
      const d = picos[j] - picos[i];
      if (d < 0.035 * H || d > 0.1 * H) continue;
      let n = 1, y = picos[j];
      while (true) {
        const sig = picos.find((q) => Math.abs(q - (y + d)) <= 0.12 * d);
        if (sig === undefined) break;
        n++; y = sig;
      }
      if (n > largo) { largo = n; paso = d; finRejilla = y; }
    }
  }
  if (largo < 4 || !paso) return { filas: 0, revisar: !exigirColumnas }; // sin rejilla de renglones
  // La tabla del registro tiene columnas que bajan casi toda la hoja; las actas no.
  const LL = L || m;
  const ya = Math.floor(H * 0.2), yb = Math.floor(H * 0.95);
  // Columnas: líneas casi verticales; se prueba una pequeña inclinación porque las fotos
  // de la hoja tienen perspectiva.
  let columnasLargas = 0;
  for (let x = xa; x < xb; x += 2) {
    let mejorT = 0;
    for (let k = -7; k <= 7; k++) {
      const pend = k * 0.01;
      let t = 0;
      for (let y = ya; y < yb; y += 2) {
        const xx = Math.round(x + pend * (y - ya));
        if (xx < 3 || xx >= W - 3) continue;
        const r = y * W + xx;
        if (LL[r] || LL[r - 1] || LL[r + 1] || LL[r - 2] || LL[r + 2]) t++;
      }
      if (t > mejorT) mejorT = t;
    }
    if (mejorT / ((yb - ya) / 2) > 0.45) { columnasLargas++; x += 10; }
  }
  if (columnasLargas < 3 && exigirColumnas) return { filas: 0 };
  const revisar = columnasLargas < 3; // hoja fotografiada con perspectiva: conteo aproximado
  // bloques de escritura bajo el encabezado
  // escritura sin la columna "Nº" (números impresos a la izquierda)
  const pm = new Float64Array(H);
  const xn = Math.floor(W * 0.13);
  for (let y = 0; y < H; y++) { let t = 0; for (let x = xn; x < xb; x++) t += m[y * W + x]; pm[y] = t / (xb - xn); }
  const y0 = Math.floor(H * 0.22), y1 = Math.min(Math.floor(H * 0.96), finRejilla + Math.floor(0.3 * paso));
  const umbral = 0.012;
  const bloques = [];
  let ini = -1, ult = -100;
  for (let y = y0; y < y1; y++) {
    if (pm[y] > umbral) { if (ini < 0 || y - ult > 4) { if (ini >= 0) bloques.push([ini, ult]); ini = y; } ult = y; }
  }
  if (ini >= 0) bloques.push([ini, ult]);
  // unir pedazos de un mismo renglón (nombre escrito en dos líneas) y dividir bloques altos
  const unidos = [];
  for (const bl of bloques) {
    if (bl[1] - bl[0] < 10) continue;
    const prev = unidos[unidos.length - 1];
    if (prev && bl[0] - prev[1] < 0.25 * paso && bl[1] - prev[0] < 0.9 * paso) prev[1] = bl[1];
    else unidos.push([...bl]);
  }
  let filas = 0;
  for (const [a, b] of unidos) {
    const h = b - a;
    if (h < 0.2 * paso) continue;
    filas += Math.max(1, Math.round(h / paso));
  }
  return { filas, revisar };
}

// Analiza una página ya rasterizada (ImageData, lado mayor ~1400 px).
function contarUnaTabla(imageData, { renglones = false, pagina = 1 } = {}) {
  let img = mascara(imageData);
  const blanco = img.blanco; // fracción de papel blanco: alta en formatos, baja en fotos de personas
  // Ruido de la imagen: proporción de píxeles de tinta aislados (granulado, escaneo sucio). En las
  // planillas reales no pasa de 0,02; un escaneo granulado o desenfocado supera 0,05.
  let tintaR = 0, sueltos = 0;
  for (let y = 1; y < img.H - 1; y += 2) for (let x = 1; x < img.W - 1; x += 2) {
    const k = y * img.W + x;
    if (!img.m[k]) continue;
    tintaR++;
    const v = img.m[k - 1] + img.m[k + 1] + img.m[k - img.W] + img.m[k + img.W] + img.m[k - img.W - 1] + img.m[k - img.W + 1] + img.m[k + img.W - 1] + img.m[k + img.W + 1];
    if (v <= 1) sueltos++;
  }
  const ruido = sueltos / Math.max(1, tintaR);
  // Fotografía del evento (personas, salón): casi sin papel blanco. Las listas escaneadas o
  // fotografiadas tienen más de 0,8; las fotos de registro, menos de 0,55. No son asistentes.
  if (blanco < 0.55) return { filas: 0, tabla: false, foto: true, blanco };
  let imgFinal = null;
  let linFinal = null;
  // En los registros de recepción la página 1 es el acta (formulario): ahí se exige la tabla completa.
  const respaldo = () => {
    // Sin tabla: si una franja grande de la página es fotografía, es una foto del evento con márgenes.
    const foto = zonaFoto(imageData);
    if (foto >= 0.3) return { filas: 0, tabla: false, foto: true, zonaFoto: foto, blanco };
    if (!(renglones && blanco > 0.8 && imgFinal)) return { filas: 0, tabla: false, blanco };
    const r = contarRejilla(imgFinal, linFinal, { exigirColumnas: pagina === 1 });
    return { filas: r.filas, tabla: false, estimado: true, revisar: !!r.revisar, motivos: r.revisar ? ['rejilla'] : [], blanco };
  };

  // 1. Orientación (0° o 90°) y enderezado fino (±3°) por máxima nitidez de la proyección horizontal.
  let mejor = null;
  for (const rot of [0, 90]) {
    const base = rot ? rotar90(img) : img;
    const pts = puntosDe(base, 2);
    const cx = base.W / 2, cy = base.H / 2;
    for (let a = -8; a <= 8.001; a += 0.5) {
      const sc = puntaje(pts, cx, cy, base.H, a);
      if (!mejor || sc > mejor.sc) mejor = { sc, rot, a, pts, cx, cy, H: base.H };
    }
  }
  // afinado ±0,5° en pasos de 0,1°
  for (let a = mejor.a - 0.5; a <= mejor.a + 0.501; a += 0.1) {
    const sc = puntaje(mejor.pts, mejor.cx, mejor.cy, mejor.H, a);
    if (sc > mejor.sc) mejor = { ...mejor, sc, a };
  }
  let lin = { m: img.ml, W: img.W, H: img.H };
  if (mejor.rot) { img = rotar90(img); lin = rotar90(lin); }
  img = enderezar(img, mejor.a);
  lin = enderezar(lin, mejor.a);
  const { m, W, H } = img;
  imgFinal = img;
  linFinal = lin.m;
  const L = lin.m; // líneas: máscara sensible; tinta: máscara normal

  // 2. Líneas horizontales.
  const rowfrac = new Float64Array(H);
  for (let y = 0; y < H; y++) { let t = 0; for (let x = 0; x < W; x++) t += L[y * W + x]; rowfrac[y] = t / W; }
  let cand = [];
  for (let y = 0; y < H; y++) if (rowfrac[y] > 0.3) cand.push(y);
  // Tabla pequeña dentro de una página grande (foto de una hoja que ocupa un tercio de la imagen):
  // las líneas no llegan al 30 % del ancho. Se buscan tramos continuos de al menos el 18 % del ancho,
  // que la letra a mano no forma (la escritura deja tramos cortos).
  if (cand.length < 6) {
    cand = [];
    for (let y = 0; y < H; y++) {
      let run = 0, mejorRun = 0, hueco = 0;
      for (let x = 0; x < W; x++) {
        if (L[y * W + x]) { run += 1 + hueco; hueco = 0; if (run > mejorRun) mejorRun = run; }
        else if (run && hueco < 4) hueco++;
        else { run = 0; hueco = 0; }
      }
      if (mejorRun > 0.18 * W) { cand.push(y); rowfrac[y] = Math.max(rowfrac[y], mejorRun / W); }
    }
  }
  // El borde oscuro del escaneo (primeras y últimas filas de la imagen) no es una línea de la tabla.
  const margen = Math.round(0.015 * H);
  cand = cand.filter((y) => y > margen && y < H - margen);
  if (cand.length < 6) return respaldo();
  const grupos = agrupar(cand, 3);
  let hs = grupos.map((g) => Math.round(g.reduce((s, v) => s + v, 0) / g.length));
  const fuerza = grupos.map((g) => Math.max(...g.map((y) => rowfrac[y])));
  const medF = mediana(fuerza);
  hs = hs.filter((_, i) => fuerza[i] >= 0.7 * medF);
  if (hs.length < 4) return respaldo();

  // 3. Ancho de la tabla.
  const yl = hs[Math.floor(hs.length / 2)];
  let x0 = W, x1 = 0;
  for (let x = 0; x < W; x++) {
    for (let y = Math.max(0, yl - 2); y < Math.min(H, yl + 3); y++) if (L[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; break; }
  }
  const gaps = hs.slice(1).map((v, i) => v - hs[i]).filter((g) => g > 8);
  if (gaps.length < 3) return respaldo();
  const p = mediana(gaps);

  // 4. Completar líneas que no se detectaron (tinta encima, escaneo tenue).
  const lines = [hs[0]];
  for (let i = 1; i < hs.length; i++) {
    const a = hs[i - 1], b = hs[i];
    const n = Math.round((b - a) / p);
    if (n >= 2 && n <= 12 && Math.abs((b - a) / n - p) < 0.25 * p) for (let j = 1; j < n; j++) lines.push(Math.round(a + (j * (b - a)) / n));
    lines.push(b);
  }

  // 4b. Prolongar la rejilla hacia abajo: en fotos las últimas líneas salen más tenues o curvas
  // y el filtro de fuerza las descarta. Se acepta una línea a un paso de la última si cubre al
  // menos el 35 % del ancho de la tabla (no de la página).
  {
    const fracTabla = (y) => { let t = 0; for (let x = x0; x <= x1; x++) t += L[y * W + x]; return t / Math.max(1, x1 - x0 + 1); };
    for (let k = 0; k < 40; k++) {
      const ult = lines[lines.length - 1];
      let mejorY = -1, mejorF = 0;
      for (let y = Math.round(ult + 0.75 * p); y <= Math.min(H - 1, Math.round(ult + 1.3 * p)); y++) {
        const f = Math.max(fracTabla(y), y > 0 ? fracTabla(y - 1) : 0);
        if (f > mejorF) { mejorF = f; mejorY = y; }
      }
      if (mejorY < 0 || mejorF < 0.35) break;
      lines.push(mejorY);
    }
  }

  // 5. Líneas verticales (columnas) dentro de la tabla, con tolerancia de ±2 px.
  const ytop = lines[0], ybot = lines[lines.length - 1];
  const colfrac = new Float64Array(W);
  for (let x = 0; x < W; x++) {
    let t = 0;
    for (let y = ytop; y < ybot; y++) {
      const r = y * W;
      if (L[r + x] || (x > 0 && L[r + x - 1]) || (x > 1 && L[r + x - 2]) || (x < W - 1 && L[r + x + 1]) || (x < W - 2 && L[r + x + 2])) t++;
    }
    colfrac[x] = t / Math.max(1, ybot - ytop);
  }
  const vc = [];
  for (let x = 0; x < W; x++) if (colfrac[x] > 0.55) vc.push(x);
  const vs = agrupar(vc, 6).map((g) => Math.round(g.reduce((s, v) => s + v, 0) / g.length));
  const tw = x1 - x0;
  const vsIn = vs.filter((v) => v > x0 + 12 && v < x1 - 12);
  // Columna "No." angosta a la izquierda o, si la página quedó al revés, a la derecha.
  let xa = x0, xb = x1, noIzq = null, noDer = null;
  // Columna "No.": franja angosta (< 9 % del ancho) desde el borde hasta el primer separador
  // que da paso a la columna ancha del nombre (> 15 %). Puede tener líneas internas (dígitos, marco).
  if (vsIn.length >= 2) {
    const bi = [...vsIn, x1];
    const iz = bi.findIndex((v, k) => k < bi.length - 1 && v - x0 < 0.09 * tw && bi[k + 1] - v > 0.15 * tw);
    const bd = [x0, ...vsIn];
    let de = -1;
    for (let k = bd.length - 1; k >= 1; k--) if (x1 - bd[k] < 0.09 * tw && bd[k] - bd[k - 1] > 0.15 * tw) { de = k; break; }
    if (iz >= 0) { xa = bi[iz]; noIzq = [x0, xa]; }
    else if (de >= 0) { xb = bd[de]; noDer = [xb, x1]; }
    else if (vsIn[0] - x0 < 0.09 * tw) { xa = vsIn[0]; noIzq = [x0, xa]; }
    else if (x1 - vsIn[vsIn.length - 1] < 0.09 * tw) { xb = vsIn[vsIn.length - 1]; noDer = [xb, x1]; }
  }

  // 6. Bandas (filas) cruzadas por separadores de columna: descarta el recuadro del logo.
  const bandas = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1], b = lines[i], h = b - a;
    const yy0 = a + Math.floor(0.15 * h), yy1 = b - Math.floor(0.15 * h);
    let seps = 0;
    for (const v of vs) {
      if (!(v > x0 && v < x1)) continue;
      let filasCon = 0;
      for (let y = yy0; y < yy1; y++) {
        let hay = 0;
        for (let x = Math.max(0, v - 5); x < Math.min(W, v + 6); x++) if (L[y * W + x]) { hay = 1; break; }
        filasCon += hay;
      }
      if (filasCon / Math.max(1, yy1 - yy0) > 0.8) seps++;
    }
    bandas.push({ a, b, h, seps });
  }
  const umbralSep = Math.max(3, 0.6 * percentil(bandas.map((x) => x.seps), 0.75));
  const vsCorte = vs.filter((v) => v > xa && v < xb);
  const medidas = [];
  const descartadas = [];
  for (const { a, b, h, seps } of bandas) {
    if (h < 0.7 * p || h > 1.35 * p || seps < umbralSep) { descartadas.push({ a, b, h }); continue; }
    const y0 = a + Math.floor(0.2 * h), y1 = b - Math.floor(0.2 * h);
    // tinta de la fila sin la columna "No." y sin las líneas verticales
    let t = 0, n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = xa + 4; x < xb - 4; x++) {
        if (vsCorte.some((v) => x >= v - 3 && x <= v + 3)) continue;
        t += m[y * W + x]; n++;
      }
    }
    const tinta = n ? t / n : 0;
    const bordes = [xa, ...vs.filter((v) => v > xa + 10 && v < xb - 10), xb];
    let conTinta = 0, celdas = 0;
    const celda = [];
    for (let c = 1; c < bordes.length; c++) {
      if (bordes[c] - 4 <= bordes[c - 1] + 5) continue;
      celdas++;
      const v = mediaRect(img, bordes[c - 1] + 5, y0, bordes[c] - 4, y1);
      celda.push(v);
      if (v > 0.006) conTinta++;
    }
    const frac = celdas ? conTinta / celdas : 0;
    // Método B: se guarda la franja de nombre y documento (el 40 % de la tabla junto a "No.")
    // para compararla con la plantilla de su columna cuando estén todas las filas. No depende
    // de los separadores de columna, que a veces salen de trazos verticales de la letra.
    const anchoClave = 0.4 * (xb - xa);
    const cel = [noDer ? extraerCelda(img, xb - anchoClave, y0, xb - 5, y1, vsCorte) : extraerCelda(img, xa + 5, y0, xa + anchoClave, y1, vsCorte)];
    const tintaClave = cel[0].d.reduce((n, v) => n + v, 0) / Math.max(1, cel[0].d.length);
    const noCol = noIzq || noDer;
    const tintaNo = noCol && noCol[1] - noCol[0] > 12 ? mediaRect(img, noCol[0] + 5, y0, noCol[1] - 4, y1) : -1;
    // Última columna (firma, o la primera si la hoja quedó al revés): para detectar firmas sin nombre.
    const tintaFirma = celda.length >= 3 ? (noDer ? celda[0] : celda[celda.length - 1]) : 0;
    // La misma celda de firma sin líneas impresas (una línea torcida no es una firma).
    const cFirma = bordes.length >= 4 ? (noDer ? [bordes[0], bordes[1]] : [bordes[bordes.length - 2], bordes[bordes.length - 1]]) : null;
    const firmaT = cFirma ? tintaEscrita(img, cFirma[0] + 5, a + 2, cFirma[1] - 4, b - 1) : null;
    const claveT = noDer ? tintaEscrita(img, xb - anchoClave, a + 2, xb - 5, b - 1) : tintaEscrita(img, xa + 5, a + 2, xa + anchoClave, b - 1);
    // Perfil de tinta de la fila en tramos iguales del ancho de la tabla: sirve para reconocer la
    // misma hoja escaneada dos veces (lo escrito ocupa exactamente los mismos tramos, en el mismo orden).
    const perfil = perfilTramos(img, xa, xb, y0, y1);
    medidas.push({ tinta, frac, tintaNo, celda, a, b, cel, tintaClave, tintaFirma, firmaT, claveT, perfil });
  }
  if (medidas.length < 5) return respaldo();
  // Encabezado impreso: "No." en negrilla con mucha más tinta que el número de la fila siguiente.
  let encabezado = null;
  if (medidas.length > 1 && medidas[0].tintaNo > 0.14 && medidas[0].tintaNo > 1.6 * Math.max(medidas[1].tintaNo, 0.01)) encabezado = medidas.shift();
  // Encabezado más alto que las filas (títulos de columna en dos renglones): también se descarta.
  else if (medidas.length > 4 && (medidas[0].b - medidas[0].a) > 1.2 * mediana(medidas.slice(1).map((x) => x.b - x.a))) encabezado = medidas.shift();
  // Registro de recepción: 10 renglones por hoja; si aparecen 11 bandas, la primera es el encabezado.
  else if (renglones && medidas.length === 11) encabezado = medidas.shift();
  // Barra de encabezado impresa (relleno oscuro): no es escritura. Si aparece en medio de la
  // tabla hay dos listas en la misma imagen (p. ej., la misma hoja fotografiada dos veces).
  let revisar = false;
  const oscura = (x) => x.tinta > 0.4;
  const motivos = [];
  medidas.forEach((x, i) => { if (oscura(x) && i > 0 && i < medidas.length - 1) { revisar = true; if (!motivos.includes('barra')) motivos.push('barra'); } });
  // Una fila cuenta solo si tiene escritura en las celdas junto a "No." (nombre o documento):
  // la tinta que solo aparece en firma/correo suele venir de la fila de arriba, de un doblez o del borde.
  const clave = (x) => {
    const c = x.celda || [];
    const par = noDer ? c.slice(-3) : c.slice(0, 3);
    // también la franja completa de nombre y documento, por si una línea suelta partió la celda
    return Math.max(par.length ? Math.max(...par) : 1, x.tintaClave ?? 0);
  };
  const llena = medidas.map((x) => !oscura(x) && clave(x) > 0.03 && (x.tinta > 0.05 || (x.tinta > 0.02 && x.frac < 0.6)));
  let filas = llena.filter(Boolean).length;
  // Método B: lo que queda de cada celda al quitar la plantilla impresa de su columna.
  const validas = medidas.filter((x) => !oscura(x));
  const ncol = Math.max(0, ...medidas.map((x) => x.cel.length));
  for (const x of medidas) { x.escrita = false; x.tz = []; }
  for (let k = 0; k < ncol; k++) {
    const celdas = validas.map((x) => x.cel[k]).filter(Boolean);
    if (celdas.length < 3) continue;
    const w = celdas[0].w;
    const t = plantilla(celdas.map((c) => c.d), w);
    for (const x of validas) {
      const c = x.cel[k];
      if (!c || c.w !== w) continue;
      const res = new Uint8Array(c.d.length);
      for (let i = 0; i < res.length; i++) res[i] = c.d[i] && !t[i] ? 1 : 0;
      const tz = trazos(res, w);
      x.tz.push(tz);
      if (esEscritura(tz)) x.escrita = true;
    }
  }
  for (const x of medidas) delete x.cel;
  const llenaB = medidas.map((x) => !oscura(x) && x.escrita);
  let filasB = llenaB.filter(Boolean).length;
  // Filas llenas separadas por 2 o más vacías: algo raro (lista partida, marcas sueltas): se revisa.
  let ultima = -1;
  // En los registros de recepción (renglones dobles) los huecos son normales: no se marcan.
  llena.forEach((v, i) => { if (v) { if (!renglones && ultima >= 0 && i - ultima > 2 && !motivos.includes('huecos')) { revisar = true; motivos.push('huecos'); } ultima = i; } });
  // Clasificación de cada fila, como la lee una persona:
  //   L llena (A y B ven escritura) · D dudosa (solo uno de los dos métodos la ve) ·
  //   F firma sin nombre ni documento · V vacía · X barra o encabezado impreso.
  //   Una fila dudosa o con firma sola cuya tinta entra toda desde la fila de arriba (rabos de
  //   letras o la firma de la persona anterior) es una fila vacía.
  const estadoFila = medidas.map((x, i) => {
    if (oscura(x)) return 'X';
    if (llena[i] && llenaB[i]) return 'L';
    const arribaLlena = i > 0 && (llena[i - 1] || llenaB[i - 1]);
    if (llena[i] || llenaB[i]) {
      if (arribaLlena && sinDerrame(x.claveT) < 0.004) return 'V';
      return 'D';
    }
    const firma = fraccion(x.firmaT);
    // Firma sin nombre: tinta en la celda de firma tanto con las líneas como sin ellas (una línea
    // torcida o el borde de la hoja no son firma) y que no baje de la fila de arriba.
    if (x.tintaFirma > 0.05 && firma > 0.03 && x.tintaClave < 0.015 && !(arribaLlena && sinDerrame(x.firmaT) < 0.01)) return 'F';
    return 'V';
  });
  // Lo que se cuenta sigue las filas clasificadas: una dudosa por derrame no suma en ningún método.
  estadoFila.forEach((e, i) => { if (e === 'V') { llena[i] = false; llenaB[i] = false; } });
  filas = llena.filter(Boolean).length;
  filasB = llenaB.filter(Boolean).length;
  // Se resta lo impreso (lo que aparece igual en todas las filas: números, puntos guía) para que el
  // perfil refleje solo lo escrito a mano.
  const base = [];
  for (let k = 0; k < TRAMOS; k++) base.push(mediana(medidas.filter((x) => !oscura(x)).map((x) => x.perfil[k])));
  const perfil = medidas.map((x, i) => (estadoFila[i] === 'L' || estadoFila[i] === 'D' ? x.perfil.map((v, k) => Math.max(0, v - base[k])) : null));
  // Lo escrito arriba de la tabla (fecha, lugar, tema): dos hojas de la misma casa con temas distintos
  // tienen las mismas personas, pero no el mismo tema escrito.
  const techo = (encabezado ? encabezado.a : medidas[0].a);
  const perfilEnc = techo - 2.5 * p > 0 ? perfilTramos(img, x0, x1, Math.round(techo - 2.5 * p), techo - 3) : null;
  for (const x of medidas) { delete x.firmaT; delete x.claveT; }
  const filasDudosas = estadoFila.filter((e) => e === 'D').length;
  const filasSoloFirma = estadoFila.filter((e) => e === 'F').length;
  if (filasSoloFirma && !motivos.includes('firmas')) { revisar = true; motivos.push('firmas'); }
  // Filas de la tabla que no se pudieron leer: bandas descartadas entre la primera y la última leída
  // (renglones fusionados, escritura que tapa la línea). Lo que no se lee no se da por vacío.
  const y0t = medidas[0].a, y1t = medidas[medidas.length - 1].b;
  const noLeidas = descartadas.filter((d) => d.a >= y0t - 2 && d.b <= y1t + 2);
  const filasNoLeidas = noLeidas.reduce((n, d) => n + Math.max(1, Math.round(d.h / p)), 0);
  if (filasNoLeidas && !motivos.includes('noLeidas')) { revisar = true; motivos.push('noLeidas'); }
  // Calidad de la imagen (0 a 1): papel blanco, inclinación, regularidad de las filas.
  const alturas = medidas.map((x) => x.b - x.a);
  const mAlt = alturas.reduce((n, v) => n + v, 0) / alturas.length;
  // Acta, encuesta o formulario con casillas: sin columna "No." y con filas de alto irregular.
  // No es una lista de asistencia (las personas que figuran ahí son responsables o encuestados).
  const irreg = irregularidad(alturas);
  const formulario = !(noIzq || noDer) && irreg >= 0.13 && !renglones;
  const cv = Math.sqrt(alturas.reduce((n, v) => n + (v - mAlt) ** 2, 0) / alturas.length) / Math.max(1, mAlt);
  const calidad = Math.max(0, Math.min(1, 1
    - Math.max(0, 0.82 - blanco) * 1.5
    - (Math.abs(mejor.a) > 3 ? 0.1 : 0)
    - Math.max(0, cv - 0.12) * 2
    - Math.min(0.4, 0.15 * noLeidas.length)
    - Math.min(0.5, Math.max(0, ruido - 0.02) * 8)));
  const geo = {
    W, H, rot: mejor.rot, ang: Math.round(mejor.a * 100) / 100, x0, x1,
    // La columna No. va a la izquierda en los formatos reales: si quedó a la derecha, la hoja
    // está al revés (180°). Solo cambia cómo se muestra; el conteo no depende de esto.
    invertida: !!noDer,
    filas: [
      ...(encabezado ? [{ a: encabezado.a, b: encabezado.b, e: 'X' }] : []),
      ...medidas.map((x, i) => ({ a: x.a, b: x.b, e: estadoFila[i] })),
      ...noLeidas.map((d) => ({ a: d.a, b: d.b, e: 'N' })),
    ],
  };
  const huella = estadoFila.join('');
  // Filas altas (formatos de recepción con renglones dobles): la escritura cruza las líneas,
  // así que se toma el mayor entre filas con tinta y renglones de escritura.
  if (renglones && p > 0.035 * H) {
    const nr = contarRejilla(img, L).filas || 0;
    if (nr > filas && nr <= medidas.length) return { filas: nr, filasB: nr, filasImpresas: medidas.length, tabla: true, estimado: true, revisar, motivos, giro: mejor.rot, angulo: mejor.a, blanco, calidad, ruido, filasDudosas, filasSoloFirma, filasNoLeidas, geo, huella, perfil };
  }
  return { filas, filasB, llena, llenaB, filasImpresas: medidas.length, tabla: true, revisar, motivos, giro: mejor.rot, angulo: mejor.a, blanco, calidad, ruido, filasDudosas, filasSoloFirma, filasNoLeidas, geo, huella, perfil, perfilEnc, irregularidad: Math.round(irreg * 1000) / 1000, ...(formulario ? { formulario: true } : {}), yTabla: [medidas[0].a, medidas[medidas.length - 1].b], detalle: medidas, cols: { x0, x1, vs, noIzq, noDer, W } };
}

// Una página puede traer DOS listas (dos hojas en la misma foto o escaneo). Después de contar la
// tabla principal se busca otra tabla debajo o encima y se suma; la página queda para revisar,
// porque a veces es la misma hoja fotografiada dos veces.
export function contarFilasPagina(imageData, opciones = {}) {
  return acordar(contarDosTablas(imageData, opciones));
}

// Doble lectura de la misma página: método A (cantidad de tinta) y método B (trazos de letra
// sobre la plantilla). Si coinciden, la página queda verificada. Si no, se toma el menor
// (el error típico de ambos es contar de más: una raya, un doblez, un encabezado) y la página
// queda para revisar.
function acordar(r) {
  if (!r.tabla || r.filasB === undefined || r.filasB === null || r.estimado) return { ...r, filasA: r.filas, filasB: r.filas, coinciden: null };
  const A = r.filas, B = r.filasB;
  return { ...r, filasA: A, filasB: B, filas: Math.min(A, B), coinciden: A === B, revisar: r.revisar || A !== B, motivos: [...(r.motivos || []), ...(A !== B ? ['metodos'] : [])] };
}

function contarDosTablas(imageData, opciones = {}) {
  const r = contarUnaTabla(imageData, opciones);
  if (!r.tabla || !r.yTabla || r.giro !== 0 || Math.abs(r.angulo || 0) > 3 || r.estimado) return r;
  const { width: W, height: H, data } = imageData;
  const recorte = (y0, y1) => ({ width: W, height: y1 - y0, data: data.subarray(y0 * W * 4, y1 * W * 4) });
  const zonas = [];
  if (H - r.yTabla[1] > 0.25 * H) zonas.push([Math.min(H - 1, r.yTabla[1] + 8), H]);
  if (r.yTabla[0] > 0.4 * H) zonas.push([0, Math.max(1, r.yTabla[0] - 8)]);
  for (const [y0, y1] of zonas) {
    const o = contarUnaTabla(recorte(y0, y1), { ...opciones, pagina: 2 });
    if (o.filasB === undefined) o.filasB = o.filas;
    if (o.tabla && o.filasImpresas >= 5 && o.filas > 0) {
      return {
        ...r, filas: r.filas + o.filas, filasB: (r.filasB ?? r.filas) + (o.filasB ?? o.filas), filasImpresas: r.filasImpresas + o.filasImpresas,
        filasDudosas: (r.filasDudosas || 0) + (o.filasDudosas || 0), filasSoloFirma: (r.filasSoloFirma || 0) + (o.filasSoloFirma || 0),
        filasNoLeidas: (r.filasNoLeidas || 0) + (o.filasNoLeidas || 0), huella: `${r.huella || ''}|${o.huella || ''}`,
        revisar: true, dosTablas: true, motivos: [...new Set([...(r.motivos || []), ...(o.motivos || []), 'dosTablas'])],
      };
    }
  }
  return r;
}
