// Utilidades de servidor: sesión firmada en cookie HttpOnly, límite de peticiones y
// validación de entorno. Este archivo empieza por "_" para que Vercel no lo publique como ruta.
import crypto from 'node:crypto';

const COOKIE = 'c8_sesion';
const DURACION_S = 12 * 60 * 60; // 12 horas

// Falla si falta una variable requerida: nunca hay valores de respaldo en el código.
export function entorno() {
  const faltan = ['ANTHROPIC_API_KEY', 'APP_ACCESS_KEY', 'SESSION_SECRET'].filter((k) => !process.env[k]);
  return { ok: faltan.length === 0, faltan };
}

function firmar(valor) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(valor).digest('base64url');
}

export function igualSeguro(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function crearCookieSesion() {
  const exp = String(Math.floor(Date.now() / 1000) + DURACION_S);
  const valor = `${exp}.${firmar(exp)}`;
  return `${COOKIE}=${valor}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DURACION_S}`;
}

export function borrarCookieSesion() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function sesionValida(req) {
  if (!process.env.SESSION_SECRET) return false;
  const raw = req.headers.cookie || '';
  const m = raw.split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  if (!m) return false;
  const [exp, firma] = m.slice(COOKIE.length + 1).split('.');
  if (!exp || !firma) return false;
  if (Number(exp) < Date.now() / 1000) return false;
  return igualSeguro(firma, firmar(exp));
}

// Límite de peticiones en memoria. Es por instancia de función: frena abusos simples,
// no reemplaza un límite global (ver README).
const cubetas = new Map();
export function limitar(req, clave, max, ventanaMs) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'desconocida';
  const k = `${clave}:${ip}`;
  const ahora = Date.now();
  const c = cubetas.get(k) || { n: 0, desde: ahora };
  if (ahora - c.desde > ventanaMs) { c.n = 0; c.desde = ahora; }
  c.n += 1;
  cubetas.set(k, c);
  if (cubetas.size > 5000) cubetas.clear();
  return c.n <= max;
}

export function soloMismoOrigen(req) {
  const origen = req.headers.origin;
  if (!origen) return true; // peticiones del mismo origen sin cabecera Origin (GET)
  try {
    return new URL(origen).host === req.headers.host;
  } catch {
    return false;
  }
}

export function json(res, status, data) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).send(JSON.stringify(data));
}
