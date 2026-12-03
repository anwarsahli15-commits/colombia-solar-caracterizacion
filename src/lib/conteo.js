// Conteo automático de filas diligenciadas en planillas de asistencia escaneadas, sin IA.
// Detecta la tabla (líneas horizontales y verticales), endereza la página (90° y ±3°),
// descarta el encabezado impreso y cuenta las filas con escritura a mano.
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
export function contarFilasPagina(imageData, { renglones = false, pagina = 1 } = {}) {
  let img = mascara(imageData);
  const blanco = img.blanco; // fracción de papel blanco: alta en formatos, baja en fotos de personas
  // Fotografía del evento (personas, salón): casi sin papel blanco. Las listas escaneadas o
  // fotografiadas tienen más de 0,8; las fotos de registro, menos de 0,55. No son asistentes.
  if (blanco < 0.55) return { filas: 0, tabla: false, foto: true, blanco };
  let imgFinal = null;
  let linFinal = null;
  // En los registros de recepción la página 1 es el acta (formulario): ahí se exige la tabla completa.
  const respaldo = () => {
    if (!(renglones && blanco > 0.8 && imgFinal)) return { filas: 0, tabla: false, blanco };
    const r = contarRejilla(imgFinal, linFinal, { exigirColumnas: pagina === 1 });
    return { filas: r.filas, tabla: false, estimado: true, revisar: !!r.revisar, blanco };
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
    const celda = [];
    for (let c = 1; c < bordes.length; c++) {
      if (bordes[c] - 4 <= bordes[c - 1] + 5) continue;
      celdas++;
      const v = mediaRect(img, bordes[c - 1] + 5, y0, bordes[c] - 4, y1);
      celda.push(v);
      if (v > 0.006) conTinta++;
    }
    const frac = celdas ? conTinta / celdas : 0;
    const noCol = noIzq || noDer;
    const tintaNo = noCol && noCol[1] - noCol[0] > 12 ? mediaRect(img, noCol[0] + 5, y0, noCol[1] - 4, y1) : -1;
    medidas.push({ tinta, frac, tintaNo, celda, a, b });
  }
  if (medidas.length < 5) return respaldo();
  // Encabezado impreso: "No." en negrilla con mucha más tinta que el número de la fila siguiente.
  if (medidas.length > 1 && medidas[0].tintaNo > 0.14 && medidas[0].tintaNo > 1.6 * Math.max(medidas[1].tintaNo, 0.01)) medidas.shift();
  // Registro de recepción: 10 renglones por hoja; si aparecen 11 bandas, la primera es el encabezado.
  else if (renglones && medidas.length === 11) medidas.shift();
  // Barra de encabezado impresa (relleno oscuro): no es escritura. Si aparece en medio de la
  // tabla hay dos listas en la misma imagen (p. ej., la misma hoja fotografiada dos veces).
  let revisar = false;
  const oscura = (x) => x.tinta > 0.4;
  medidas.forEach((x, i) => { if (oscura(x) && i > 0 && i < medidas.length - 1) revisar = true; });
  // Una fila cuenta solo si tiene escritura en las celdas junto a "No." (nombre o documento):
  // la tinta que solo aparece en firma/correo suele venir de la fila de arriba, de un doblez o del borde.
  const clave = (x) => {
    const c = x.celda || [];
    const par = noDer ? c.slice(-3) : c.slice(0, 3);
    return par.length ? Math.max(...par) : 1;
  };
  const llena = medidas.map((x) => !oscura(x) && clave(x) > 0.03 && (x.tinta > 0.05 || (x.tinta > 0.02 && x.frac < 0.6)));
  const filas = llena.filter(Boolean).length;
  // Filas llenas separadas por 2 o más vacías: algo raro (lista partida, marcas sueltas): se revisa.
  let ultima = -1;
  llena.forEach((v, i) => { if (v) { if (ultima >= 0 && i - ultima > 2) revisar = true; ultima = i; } });
  // Filas altas (formatos de recepción con renglones dobles): la escritura cruza las líneas,
  // así que se toma el mayor entre filas con tinta y renglones de escritura.
  if (renglones && p > 0.035 * H) {
    const nr = contarRejilla(img, L).filas || 0;
    if (nr > filas && nr <= medidas.length) return { filas: nr, filasImpresas: medidas.length, tabla: true, estimado: true, revisar, giro: mejor.rot, angulo: mejor.a, blanco };
  }
  return { filas, filasImpresas: medidas.length, tabla: true, revisar, giro: mejor.rot, angulo: mejor.a, blanco, detalle: medidas, cols: { x0, x1, vs, noIzq, noDer, W } };
}
