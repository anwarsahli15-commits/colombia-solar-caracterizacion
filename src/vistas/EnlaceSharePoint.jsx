import React, { useState } from 'react';

// Enlace fijo a la carpeta de SharePoint donde el consorcio deja los ZIP: se guarda en este
// navegador y queda a un clic en la cabecera. Solo se aceptan direcciones https.
const CLAVE = 'c8-sharepoint';
const leer = () => { try { return localStorage.getItem(CLAVE) || ''; } catch { return ''; } };
const escribir = (v) => { try { if (v) localStorage.setItem(CLAVE, v); else localStorage.removeItem(CLAVE); } catch { /* sin almacenamiento */ } };

export function validarEnlace(texto) {
  const t = String(texto || '').trim();
  if (!t) return { ok: true, url: '' };
  let u;
  try { u = new URL(t); } catch { return { ok: false, error: 'No es una dirección web completa (debe empezar por https://).' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'El enlace debe empezar por https://.' };
  const conocido = /(^|\.)sharepoint\.com$|(^|\.)1drv\.ms$|(^|\.)onedrive\.live\.com$/i.test(u.hostname);
  return { ok: true, url: u.href, aviso: conocido ? '' : 'No parece un enlace de SharePoint u OneDrive; se guarda igual.' };
}

export default function EnlaceSharePoint() {
  const [url, setUrl] = useState(leer);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  const [msg, setMsg] = useState('');

  function guardar(e) {
    e.preventDefault();
    const r = validarEnlace(texto);
    if (!r.ok) { setMsg(r.error); return; }
    escribir(r.url); setUrl(r.url); setMsg(r.aviso || ''); setEditando(false);
  }

  if (editando || !url) {
    return (
      <form className="sp-form" onSubmit={guardar} aria-label="Enlace de SharePoint">
        <label className="sr" htmlFor="sp-url">Enlace de SharePoint con los ZIP del consorcio</label>
        <input id="sp-url" type="url" inputMode="url" placeholder="Pega aquí el enlace de SharePoint" value={texto} onChange={(e) => { setTexto(e.target.value); setMsg(''); }} />
        <button className="btn sec" type="submit">{texto.trim() ? 'Guardar enlace' : url ? 'Quitar enlace' : 'Guardar enlace'}</button>
        {url && <button className="btn sec" type="button" onClick={() => { setEditando(false); setMsg(''); }}>Cancelar</button>}
        {msg && <span className="sp-msg" role="status">{msg}</span>}
      </form>
    );
  }
  return (
    <div className="sp-form">
      <a className="btn sec" href={url} target="_blank" rel="noopener noreferrer" title={url}>Descargar de SharePoint ↗</a>
      <button className="btn sec sp-editar" type="button" onClick={() => { setTexto(url); setEditando(true); }} aria-label="Cambiar el enlace de SharePoint">Cambiar enlace</button>
      {msg && <span className="sp-msg" role="status">{msg}</span>}
    </div>
  );
}
