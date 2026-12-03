// Llamadas al servidor propio (/api). La clave de la IA nunca pasa por el navegador.
async function pedir(url, opciones = {}) {
  const r = await fetch(url, { credentials: 'same-origin', ...opciones, headers: { 'content-type': 'application/json', ...(opciones.headers || {}) } });
  let data = {};
  try { data = await r.json(); } catch { /* respuesta vacía */ }
  return { ok: r.ok, status: r.status, data };
}

export async function estadoSesion() {
  try {
    const r = await pedir('/api/sesion');
    return r.ok ? r.data : { configurado: false, sesion: false, sinServidor: true };
  } catch {
    return { configurado: false, sesion: false, sinServidor: true };
  }
}

export const abrirSesion = (clave) => pedir('/api/sesion', { method: 'POST', body: JSON.stringify({ clave }) });
export const cerrarSesion = () => pedir('/api/sesion', { method: 'DELETE' });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Lee una página con reintentos ante saturación (429/502).
export async function leerPagina(b64, contexto) {
  let ultimo;
  for (let intento = 0; intento < 4; intento++) {
    const r = await pedir('/api/leer', { method: 'POST', body: JSON.stringify({ imagen: b64, contexto }) });
    if (r.ok) return r.data;
    ultimo = r;
    if (r.status === 401 || r.status === 400 || r.status === 503) break;
    await espera(2000 * 2 ** intento);
  }
  const e = new Error(ultimo?.data?.error || 'No se pudo leer la página.');
  e.status = ultimo?.status;
  throw e;
}
