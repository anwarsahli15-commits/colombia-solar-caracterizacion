// Reglas nuevas: páginas que no son listas, regla estricta de capacitación y la misma hoja dos veces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluarPagina, relacionesDuplicado, parecidoContenido, UMBRAL_CONTENIDO } from '../../src/lib/auditoria.js';
import { contarFilasPagina, zonaFoto } from '../../src/lib/conteo.js';

const pag = (o) => ({ i: 1, filas: 6, filasA: 6, filasB: 6, coinciden: true, tabla: true, revisar: false, motivos: [], filasImpresas: 17, blanco: 0.9, calidad: 1, filasDudosas: 0, filasSoloFirma: 0, filasNoLeidas: 0, ...o });
const rec = (fp, paginas, clas = { sub: '8.1', fecha: '2026-09-10', tema: 'Capacitación casa a casa' }) => ({ fp, nombre: fp + '.pdf', paths: [fp], clas, conteo: { paginas } });

// Perfil sintético de filas: cada fila llena = 24 tramos con tinta donde "se escribió".
function perfilDe(semilla, filas = 6, ruido = 0) {
  let s = semilla;
  const azar = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  return Array.from({ length: 17 }, (_, i) => (i < filas ? Array.from({ length: 24 }, () => Math.max(0, Math.round((azar() < 0.5 ? 120 * azar() : 0) + ruido * (azar() - 0.5)))) : null));
}
function variar(perfil, cuanto, semilla = 7) {
  let s = semilla;
  const azar = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  return perfil.map((f) => (f ? f.map((v) => Math.max(0, Math.round(v * (0.9 + 0.2 * azar()) + cuanto * (azar() - 0.5)))) : null));
}

test('acta o formulario (sin columna No., casillas irregulares): sin lista, no suma', () => {
  const p = pag({ formulario: true });
  const e = evaluarPagina(rec('a', [p]), p);
  assert.equal(e.estado, 'sinLista'); assert.equal(e.final, 0); assert.match(e.motivo, /acta|formulario/);
});
test('una persona marca "no es lista de asistencia": sin lista, vale 0, queda como decisión humana', () => {
  const p = pag({ revision: { valor: 0, noEsLista: true, fecha: 'x' } });
  const e = evaluarPagina(rec('a', [p]), p);
  assert.equal(e.estado, 'sinLista'); assert.equal(e.final, 0); assert.equal(e.humano, true);
});
test('capacitación es más estricta: misma página con calidad 80 % se verifica en 8.1 y no en 8.2', () => {
  const p = pag({ calidad: 0.8 });
  // confianza = 0,9 ≥ 0,85 en 8.1
  assert.equal(evaluarPagina(rec('a', [p]), p).estado, 'verificada');
  const e = evaluarPagina(rec('b', [p], { sub: '8.2', fecha: '2026-09-10' }), p);
  assert.equal(e.estado, 'pendiente'); assert.match(e.motivo, /capacitación/);
});
test('capacitación limpia y con buena imagen: se verifica sola', () => {
  const p = pag();
  assert.equal(evaluarPagina(rec('b', [p], { sub: '8.2', fecha: '2026-09-10' }), p).estado, 'verificada');
});

test('parecido de contenido: la misma hoja escaneada otra vez pasa el umbral', () => {
  const a = perfilDe(11);
  assert.ok(parecidoContenido(a, variar(a, 8)) >= UMBRAL_CONTENIDO);
});
test('parecido de contenido: listas distintas no lo pasan', () => {
  assert.ok(parecidoContenido(perfilDe(11), perfilDe(97)) < UMBRAL_CONTENIDO);
});
test('parecido de contenido: con distinta cantidad de filas (más de una) es 0', () => {
  assert.equal(parecidoContenido(perfilDe(11, 6), perfilDe(11, 3)), 0);
});
test('encabezado escrito distinto (otro tema) descarta el duplicado aunque las filas se parezcan', () => {
  const a = perfilDe(11), encA = Array.from({ length: 24 }, (_, k) => (k % 3 ? 90 : 0)), encB = Array.from({ length: 24 }, (_, k) => (k % 3 ? 0 : 90));
  assert.ok(parecidoContenido(a, variar(a, 8), encA, encB) < UMBRAL_CONTENIDO);
});
test('la misma lista dos veces en el MISMO PDF (otro escaneo): posible duplicado, no suma hasta decidir', () => {
  const a = perfilDe(23);
  const r = rec('lista', [pag({ i: 1, hc: 'h1', perfil: a }), pag({ i: 2, hc: 'h2', perfil: variar(a, 10) })]);
  const rel = relacionesDuplicado([r]);
  const d = rel.get('lista#2');
  assert.equal(d?.tipo, 'probable'); assert.equal(d.mismoArchivo, true);
  const e = evaluarPagina(r, r.conteo.paginas[1], rel);
  assert.equal(e.estado, 'posibleDuplicado'); assert.equal(e.final, 0); assert.match(e.motivo, /mismo PDF/);
});
test('páginas distintas del mismo PDF no se marcan', () => {
  const r = rec('lista', [pag({ i: 1, hc: 'h1', perfil: perfilDe(23) }), pag({ i: 2, hc: 'h2', perfil: perfilDe(51) })]);
  assert.equal(relacionesDuplicado([r]).size, 0);
});
test('encuestas: el formato impreso se parece siempre, no se comparan por contenido', () => {
  const a = perfilDe(23);
  const r = rec('enc', [pag({ i: 1, hc: 'h1', perfil: a }), pag({ i: 2, hc: 'h2', perfil: variar(a, 4) })], { sub: '8.1', fecha: '2026-06-25', tema: 'Encuesta iconográfica' });
  assert.equal(relacionesDuplicado([r]).size, 0);
});

// Imagen RGBA sintética: hoja blanca con una foto (tonos medios con textura) en la mitad de abajo.
function hojaConFoto(W = 700, H = 990) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  let s = 3;
  for (let y = Math.round(H * 0.45); y < H * 0.95; y++) for (let x = 40; x < W - 40; x++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const g = 90 + (s % 80), i = (y * W + x) * 4;
    data[i] = g + 20; data[i + 1] = g; data[i + 2] = g - 20;
  }
  return { data, width: W, height: H };
}
test('foto del evento pegada en una hoja con márgenes blancos: es foto, no lista', () => {
  const img = hojaConFoto();
  assert.ok(zonaFoto(img) >= 0.3);
  const r = contarFilasPagina(img);
  assert.equal(r.foto, true); assert.equal(r.filas, 0);
  const e = evaluarPagina(rec('f', [{ i: 1, ...r }]), { i: 1, ...r });
  assert.equal(e.estado, 'sinLista');
});
