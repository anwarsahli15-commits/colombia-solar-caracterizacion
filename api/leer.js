// POST /api/leer  { imagen: <JPEG en base64>, contexto: { tema, sector, fecha } }
// Lee una página escaneada (planilla de asistencia, acta o registro) con la API de Claude.
// La clave de la API vive solo aquí (variable de servidor ANTHROPIC_API_KEY).
import { entorno, sesionValida, limitar, soloMismoOrigen, json } from './_seguridad.js';

export const config = { maxDuration: 60 };

const MAX_B64 = 4_000_000; // ~3 MB de imagen; el límite de cuerpo de Vercel es 4,5 MB

const INSTRUCCIONES = `Eres un digitador cuidadoso del Programa Colombia Solar (GECELCA / Consorcio Energy Solar).
Recibes UNA página escaneada. Puede ser: planilla de asistencia, acta de reunión, acta de entrega de material, informe, formato de evaluación, foto u otra cosa.

Devuelve SOLO un objeto JSON válido, sin texto antes ni después, con esta forma:
{
  "tipo": "planilla_asistencia" | "acta" | "registro_entrega" | "evaluacion" | "foto" | "otro",
  "fecha": "AAAA-MM-DD" o null,
  "zona": texto o null,
  "hora": texto o null,
  "temas": { "principios": bool, "componentes": bool, "riesgos": bool, "uso_eficiente": bool },
  "tema_texto": texto o null,
  "filas_impresas": número de filas numeradas impresas en la tabla (0 si no hay tabla),
  "filas": [ { "n": número o null, "nombre": texto o null, "documento": texto o null, "telefono": texto o null, "casa": texto o null, "firma": bool } ],
  "girada": bool,
  "duplicada_aviso": texto o null,
  "notas": texto corto o null
}

Reglas:
- "filas" incluye SOLO las filas diligenciadas: con nombre o con número de documento. Una fila que solo tiene el número impreso NO se incluye.
- Transcribe lo que ves; no inventes. Si una parte es ilegible escribe lo que se lea y marca con "?" (ej. "Mar?a"). Si no hay nada, null.
- "documento": solo dígitos, sin puntos ni espacios ni "CC".
- "casa": copia la dirección o número de casa tal cual (ej. "Casa 104", "Mz 3 casa 12", "CS 77").
- "temas": los 4 temas de capacitación son 1) Principios de la energía, 2) Componentes del sistema instalado, 3) Identificación de riesgos eléctricos básicos y protocolos de actuación, 4) Uso eficiente de la energía. Márcalos true si la casilla tiene X o si el texto "Tema:" los menciona. Si la página no trata temas de capacitación, todos false.
- "fecha": la fecha escrita en el documento (encabezado "Fecha"), no inventes el año: si no aparece usa 2026.
- "girada": true si la página está rotada 90° o 180°.
- "tipo": "foto" si es una fotografía de personas o lugares y no un formato.`;

function extraerJSON(texto) {
  const i = texto.indexOf('{');
  const j = texto.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(texto.slice(i, j + 1)); } catch { return null; }
}

const str = (v, max = 160) => (typeof v === 'string' ? v.slice(0, max) : null);
const bool = (v) => v === true;

// Respuesta con campos explícitos: nada de lo que devuelva el modelo pasa sin filtrar.
function limpiar(r) {
  const t = r?.temas || {};
  const filas = Array.isArray(r?.filas) ? r.filas.slice(0, 60) : [];
  return {
    tipo: ['planilla_asistencia', 'acta', 'registro_entrega', 'evaluacion', 'foto', 'otro'].includes(r?.tipo) ? r.tipo : 'otro',
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(r?.fecha || '') ? r.fecha : null,
    zona: str(r?.zona), hora: str(r?.hora, 40),
    temas: { principios: bool(t.principios), componentes: bool(t.componentes), riesgos: bool(t.riesgos), uso_eficiente: bool(t.uso_eficiente) },
    tema_texto: str(r?.tema_texto, 300),
    filas_impresas: Number.isFinite(r?.filas_impresas) ? Math.max(0, Math.min(80, Math.round(r.filas_impresas))) : 0,
    filas: filas.map((f) => ({
      n: Number.isFinite(f?.n) ? Math.round(f.n) : null,
      nombre: str(f?.nombre, 120), documento: str(f?.documento, 20)?.replace(/[^\d?]/g, '') || null,
      telefono: str(f?.telefono, 40), casa: str(f?.casa, 80), firma: bool(f?.firma),
    })).filter((f) => f.nombre || f.documento),
    girada: bool(r?.girada),
    notas: str(r?.notas, 300),
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido.' });
  if (!soloMismoOrigen(req)) return json(res, 403, { error: 'Origen no permitido.' });
  const env = entorno();
  if (!env.ok) return json(res, 503, { error: 'La lectura con IA no está configurada en el servidor.' });
  if (!sesionValida(req)) return json(res, 401, { error: 'Sesión vencida. Vuelve a ingresar la clave de acceso.' });
  if (!limitar(req, 'leer', 90, 60 * 1000)) return json(res, 429, { error: 'Demasiadas páginas por minuto. Espera un momento.' });

  const imagen = req.body?.imagen;
  if (typeof imagen !== 'string' || imagen.length < 1000 || imagen.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(imagen.slice(0, 200))) {
    return json(res, 400, { error: 'Imagen no válida.' });
  }
  const ctx = req.body?.contexto || {};
  const pista = `Contexto de la carpeta (puede estar mal; manda lo escrito en la página): actividad "${str(ctx.tema, 80) || '?'}", sector "${str(ctx.sector, 40) || '?'}", fecha según carpeta ${str(ctx.fecha, 12) || '?'}.`;

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', // escaner:ignorar nombre de modelo público, no es un secreto
        max_tokens: 4000,
        system: INSTRUCCIONES,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imagen } },
            { type: 'text', text: pista + '\nDevuelve solo el JSON.' },
          ],
        }],
      }),
    });
    if (!r.ok) {
      const cuerpo = (await r.text()).slice(0, 300);
      console.error('anthropic', r.status, cuerpo);
      // Errores que no se arreglan reintentando: se avisan de una vez y el navegador detiene la lectura.
      if (/credit balance/i.test(cuerpo)) return json(res, 402, { error: 'La cuenta de la API de Anthropic no tiene saldo. Recarga créditos en console.anthropic.com (Plans & Billing) y vuelve a leer.' });
      if (r.status === 401 || r.status === 403) return json(res, 402, { error: 'La clave ANTHROPIC_API_KEY configurada en Vercel no es válida o no tiene permiso.' });
      if (r.status === 400 || r.status === 404) return json(res, 400, { error: 'La API rechazó la página (imagen o modelo no válido).' });
      return json(res, 502, { error: r.status === 429 || r.status === 529 ? 'La API de IA está saturada; se reintentará.' : 'No se pudo leer la página.' });
    }
    const data = await r.json();
    const texto = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    const parsed = extraerJSON(texto);
    if (!parsed) return json(res, 502, { error: 'La respuesta de la IA no fue JSON.' });
    return json(res, 200, { pagina: limpiar(parsed), uso: { entrada: data.usage?.input_tokens || 0, salida: data.usage?.output_tokens || 0 } });
  } catch (e) {
    console.error('leer', e?.message);
    return json(res, 500, { error: 'Error interno al leer la página.' });
  }
}
