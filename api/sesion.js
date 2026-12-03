// GET    /api/sesion  → { configurado, sesion }
// POST   /api/sesion  { clave } → abre sesión (cookie HttpOnly)
// DELETE /api/sesion  → cierra sesión
import { entorno, igualSeguro, crearCookieSesion, borrarCookieSesion, sesionValida, limitar, soloMismoOrigen, json } from './_seguridad.js';

export default async function handler(req, res) {
  const env = entorno();
  if (req.method === 'GET') {
    return json(res, 200, { configurado: env.ok, sesion: env.ok && sesionValida(req) });
  }
  if (!soloMismoOrigen(req)) return json(res, 403, { error: 'Origen no permitido.' });

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', borrarCookieSesion());
    return json(res, 200, { sesion: false });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido.' });
  if (!env.ok) return json(res, 503, { error: 'La lectura con IA no está configurada en el servidor.' });
  if (!limitar(req, 'login', 10, 15 * 60 * 1000)) return json(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });

  const clave = typeof req.body?.clave === 'string' ? req.body.clave : '';
  if (clave.length < 1 || clave.length > 200 || !igualSeguro(clave, process.env.APP_ACCESS_KEY)) {
    return json(res, 401, { error: 'Clave de acceso incorrecta.' });
  }
  res.setHeader('Set-Cookie', crearCookieSesion());
  return json(res, 200, { sesion: true });
}
