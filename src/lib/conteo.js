// Conteo automático de filas diligenciadas en planillas de asistencia escaneadas, sin IA.
// Detecta la tabla (líneas horizontales y verticales), endereza la página (90° y ±3°),
// descarta el encabezado impreso y cuenta las filas con escritura a mano.
// Validado con las actas del 7, 8 y 9 de julio de 7 de Abril: 108/109, 61/61 y 88/88 filas.

const UMBRAL_TINTA = 150; // gris < 150 = tinta

// Umbral adaptativo: compara cada píxel con el promedio de su vecindario (31 px), para que
// las fotos de planillas con sombras o líneas grises también se lean.
function mascara(imageData) {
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

// Respaldo cuando no hay tabla reconocible pero la página es un formato (mucho papel blanco):
// cuenta renglones de escritura (bloques de tinta separados por espacio) bajo el encabezado.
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

// Analiza una página ya rasterizada (ImageData, lado mayor ~1400 px).
export function contarFilasPagina(imageData, { renglones = false } = {}) {
  let img = mascara(imageData);
  const blanco = img.blanco; // fracción de papel blanco: alta en formatos, baja en fotos de personas
  let imgFinal = null;
  const respaldo = () => (renglones && blanco > 0.8 && imgFinal
    ? { filas: contarRenglones(imgFinal), tabla: false, estimado: true, blanco }
    : { filas: 0, tabla: false, blanco });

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
  const L = lin.m; // líneas: máscara sensible; tinta: máscara normal

  // 2. Líneas horizontales.
  const rowfrac = new Float64Array(H);
  for (let y = 0; y < H; y++) { let t = 0; for (let x = 0; x < W; x++) t += L[y * W + x]; rowfrac[y] = t / W; }
  const cand = [];
  for (let y = 0; y < H; y++) if (rowfrac[y] > 0.3) cand.push(y);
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
  if (vsIn.length >= 2) {
    if (vsIn[0] - x0 < 0.09 * tw) { xa = vsIn[0]; noIzq = [x0, xa]; }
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
  for (const { a, b, h, seps } of bandas) {
    if (h < 0.7 * p || h > 1.35 * p || seps < umbralSep) continue;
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
    for (let c = 1; c < bordes.length; c++) {
      if (bordes[c] - 4 <= bordes[c - 1] + 5) continue;
      celdas++;
      if (mediaRect(img, bordes[c - 1] + 5, y0, bordes[c] - 4, y1) > 0.006) conTinta++;
    }
    const frac = celdas ? conTinta / celdas : 0;
    const noCol = noIzq || noDer;
    const tintaNo = noCol && noCol[1] - noCol[0] > 12 ? mediaRect(img, noCol[0] + 5, y0, noCol[1] - 4, y1) : -1;
    medidas.push({ tinta, frac, tintaNo });
  }
  if (medidas.length < 5) return respaldo();
  // Encabezado impreso: "No." en negrilla con mucha más tinta que el número de la fila siguiente.
  if (medidas.length > 1 && medidas[0].tintaNo > 0.14 && medidas[0].tintaNo > 1.6 * Math.max(medidas[1].tintaNo, 0.01)) medidas.shift();
  const filas = medidas.filter((x) => x.tinta > 0.05 || (x.tinta > 0.02 && x.frac < 0.6)).length;
  // Filas altas (formatos de recepción con renglones dobles): la escritura cruza las líneas,
  // así que se toma el mayor entre filas con tinta y renglones de escritura.
  if (renglones && p > 0.035 * H) {
    const nr = contarRenglones(img);
    if (nr > filas && nr <= medidas.length) return { filas: nr, filasImpresas: medidas.length, tabla: true, estimado: true, giro: mejor.rot, angulo: mejor.a, blanco };
  }
  return { filas, filasImpresas: medidas.length, tabla: true, giro: mejor.rot, angulo: mejor.a, blanco };
}
