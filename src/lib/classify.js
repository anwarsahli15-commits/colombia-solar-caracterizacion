// Clasificador de rutas de los ZIP del consorcio (Componente 8, Colombia Solar).
// Funciona igual en el navegador y en Node. No lee contenido: solo ruta y nombre.

export const SUBS = {
  '8.1': 'Socialización y sensibilización',
  '8.2': 'Capacitación',
  '8.3': 'Divulgación',
};

// Sube este número cuando cambien las reglas: los registros guardados se reclasifican solos.
export const VERSION_CLASIFICACION = 2;

export const SECTORES = ['PB1', 'PB2', 'Etapa 1', 'Mukura', '7 de Abril', 'VSP general', 'Consorcio'];

const MESES = {
  ENE: 1, ENERO: 1, FEB: 2, FEBRERO: 2, MAR: 3, MARZO: 3, ABR: 4, ABRIL: 4, MAY: 5, MAYO: 5,
  JUN: 6, JUNIO: 6, JUL: 7, JULIO: 7, AGO: 8, AGOSTO: 8, SEP: 9, SEPT: 9, SEPTIEMBRE: 9, SETIEMBRE: 9,
  OCT: 10, OCTUBRE: 10, NOV: 11, NOVIEMBRE: 11, DIC: 12, DICIEMBRE: 12,
};

// Decodifica los escapes "#U00d3" que deja OneDrive y normaliza a NFC (regla G2).
export function fixName(s) {
  return s.replace(/#U([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).normalize('NFC');
}

// Mayúsculas, sin tildes, espacios simples (regla G3).
export function norm(s) {
  return fixName(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const JUNK = /(^|\/)(THUMBS\.DB|DESKTOP\.INI|\.DS STORE|~\$[^/]*)$/;

// Actividades (subtemas). El orden importa: la primera que coincide gana.
const ACTIVIDADES = [
  // 8.3.3 primero: las piezas e invitaciones nombran otras actividades en su nombre
  { re: /CANALES DE DIFUSION|CANAL DE DIFUSION/, sub: '8.3', cod: '8.3.3', tema: 'Canales de difusión (convocatorias)' },
  { re: /PIEZAS INVITACION/, sub: '8.3', cod: '8.3.3', tema: 'Piezas de invitación' },
  { re: /PIEZAS DE DIVULGACION|PIEZAS SOCIALIZACION|CARNET/, sub: '8.3', cod: '8.3.3', tema: 'Piezas de divulgación' },
  { re: /RIFA/, sub: '8.3', cod: '8.3.3', tema: 'Rifa a beneficiarios' },
  // 8.2 Capacitación
  { re: /CAPACITACIONES CASA A CASA/, sub: '8.2', cod: '8.2.1', tema: 'Capacitación casa a casa', modo: 'casa' },
  { re: /EFECTIVIDAD DEL SOL/, sub: '8.2', cod: '8.2.1', tema: 'La efectividad del sol', modo: 'grupal' },
  { re: /REGLAS DEL JUEGO/, sub: '8.2', cod: '8.2.1', tema: 'Reglas del juego', modo: 'aparte' },
  { re: /HORARIO (FLEXIBLE|EXTENDIDO)/, sub: '8.2', cod: '8.2.1', tema: 'Horario flexible', modo: 'grupal' },
  { re: /PRINCIPIOS DE LA ENERGIA/, sub: '8.2', cod: '8.2.1', tema: 'Principios de la energía y componentes', modo: 'grupal' },
  { re: /FACILITADORES/, sub: '8.2', cod: '8.2.1', tema: 'Reunión de facilitadores (interna)', modo: 'interna' },
  // 8.3 Divulgación
  { re: /MESA DE AYUDA/, sub: '8.3', cod: '8.3.2', tema: 'Tu mesa de ayuda' },
  { re: /MATERIAL PEDAGOGICO/, sub: '8.3', cod: '8.3.2', tema: 'Entrega de material pedagógico' },
  { re: /TESTIMONIOS/, sub: '8.3', cod: '8.3.2', tema: 'Testimonios reales' },
  // 8.1 Socialización y sensibilización
  { re: /APERTURA (A|DE) (BARRIOS|ZONA)/, sub: '8.1', cod: '8.1.1', tema: 'Apertura de barrios' },
  { re: /MAPEO DE ACTORES/, sub: '8.1', cod: '8.1.1', tema: 'Mapeo de actores' },
  { re: /TALLER DE INQUIETUDES/, sub: '8.1', cod: '8.1.1', tema: 'Taller de inquietudes' },
  { re: /TRANSICION ENERGETICA/, sub: '8.1', cod: '8.1.1', tema: 'Transición energética' },
  { re: /CIERRE DE BRECHAS/, sub: '8.1', cod: '8.1.1', tema: 'Cierre de brechas' },
  { re: /ENCUESTAS? IC?O?N?OGRAFICA|ICNOGRAFICA/, sub: '8.1', cod: '8.1.1', tema: 'Encuesta iconográfica' },
  { re: /PROCESO DE SELECCION/, sub: '8.1', cod: '8.1.1', tema: 'Proceso de selección' },
  { re: /SOL SOLECITO/, sub: '8.1', cod: '8.1.1', tema: 'Sol solecito' },
  { re: /FIRMWARE|FIRWARE/, sub: '8.1', cod: '8.1.1', tema: 'Actualización de firmware' },
  { re: /ABC (DE LA )?FACTURA/, sub: '8.1', cod: '8.1.1', tema: 'ABC de la factura' },
  { re: /CUIDEMOS NUESTRO SISTEMA/, sub: '8.1', cod: '8.1.1', tema: 'Cuidemos nuestro sistema (casa a casa)' },
  { re: /RECONOCIMIENTO TERRITORIAL/, sub: '8.1', cod: '8.1.2', tema: 'Reconocimiento territorial' },
  { re: /ARTICULACION CON SENA/, sub: '8.1', cod: '8.1.2', tema: 'Articulación con el SENA' },
  { re: /ARTICULACION CON AIRE|AIR-E/, sub: '8.1', cod: '8.1.2', tema: 'Articulación con Air-e' },
  { re: /INSIDENTES|INCIDENTES/, sub: '8.1', cod: '8.1.2', tema: 'Socialización de incidentes' },
  { re: /SOCIALIZACION CONSORCIO|SOCIALIZACION CON CONTRATISTAS/, sub: '8.1', cod: '8.1.2', tema: 'Socialización con el consorcio' },
  { re: /PRESENTACION DEL PROGRAMA|ACTA DE PRESENTACION|ACTA DE REUNION/, sub: '8.1', cod: '8.1.1', tema: 'Presentación del programa' },
  { re: /ACOMPA(N|Ñ)A?M?(I|E)?E?NTO/, sub: '8.1', cod: '8.1', tema: 'Acompañamiento' },
];

export function detectSectores(textoNorm) {
  const t = ' ' + textoNorm + ' ';
  const s = new Set();
  if (/BOLIVAR 1 Y 2/.test(t)) { s.add('PB1'); s.add('PB2'); }
  if (/PARQUES? (DE )?BOLIVAR 1\b|\bPB1\b/.test(t)) s.add('PB1');
  if (/PARQUES? (DE )?BOLIVAR 2\b|\bPB2\b/.test(t)) s.add('PB2');
  if (/\bETAPA ?1\b|\bE1\b|\bET1\b|\bETAPA1\b/.test(t)) s.add('Etapa 1');
  if (/MUKURA|\bMUK\b/.test(t)) s.add('Mukura');
  if (/\b7 DE (A )?ABRIL\b|\b7DA\b|\b7A\b|\b7 ABRIL\b/.test(t)) s.add('7 de Abril');
  if (/CONSORCIO ENERGY SOLAR/.test(t)) s.add('Consorcio');
  if (s.size === 0 && /VILLAS? DE SAN PABLO|\bVSP\b/.test(t)) s.add('VSP general');
  return [...s];
}

function mkDate(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  if (y < 100) y += 2000;
  if (y < 2024 || y > 2030) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Busca una fecha en un texto normalizado. Devuelve 'AAAA-MM-DD' o null.
export function detectFecha(textoNorm, anioDefecto = 2026) {
  let t = textoNorm.replace(/\b7 DE (A )?ABRIL\b/g, ' ').replace(/\b8\.\d(\.\d)?\.?/g, ' ');
  let m;
  if ((m = t.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/))) return mkDate(+m[1], +m[2], +m[3]);
  if ((m = t.match(/\b(20\d{2})(\d{2})(\d{2})-/))) return mkDate(+m[1], +m[2], +m[3]);
  if ((m = t.match(/\b(\d{1,2})-(\d{1,2})-(\d{2,4})\b/))) return mkDate(+m[3], +m[2], +m[1]);
  if ((m = t.match(/\b(\d{2})(\d{2})(20\d{2})\b/))) return mkDate(+m[3], +m[2], +m[1]);
  const mes = Object.keys(MESES).sort((a, b) => b.length - a.length).join('|');
  const re = new RegExp(`\\b(\\d{1,2})\\s*(?:DE\\s+)?(${mes})\\b(?:\\s*(?:DE\\s+|DEL\\s+)?(20\\d{2}))?`);
  if ((m = t.match(re))) return mkDate(m[3] ? +m[3] : anioDefecto, MESES[m[2]], +m[1]);
  if ((m = t.match(/\b(\d{1,2})-(\d{1,2})\b/))) return mkDate(anioDefecto, +m[2], +m[1]);
  return null;
}

const IMG = /\.(JPE?G|PNG|HEIC|WEBP|GIF)$/;
const VID = /\.(MP4|MOV|AVI|3GP)$/;

function rol(pn, fn) {
  if (/_ERROR\.TXT$|ALL ERRORS\.TXT$/.test(fn)) return 'error';
  if (JUNK.test(pn)) return 'basura';
  if (/FICHA METODOL/.test(pn)) return 'ficha';
  if (/CASAS CERRADAS/.test(pn)) return 'casa cerrada';
  if (VID.test(fn)) return 'video';
  if (IMG.test(fn)) {
    if (/CANALES? DE DIFUSION/.test(pn)) return 'captura';
    if (/PIEZAS|INVITACION|FOLLETO/.test(pn)) return 'pieza';
    return 'foto';
  }
  if (/\.(XLSX?|CSV)$/.test(fn)) return 'anexo';
  if (/FACTURA (JUN|MAY)|USO (DE )?IMAGEN|CARNET|FOLLETO|PIEZA|FLYERS|POSTER/.test(fn)) return 'pieza';
  if (/EVALUACI|ENCUESTA|ENCUENTA|EVALUACIONES/.test(pn) && !/ICONOGRAFICA|ICNOGRAFICA/.test(pn)) return 'evaluacion';
  if (/INFORME/.test(fn)) return 'informe';
  if (/LISTADO|ASISTENCIA/.test(pn)) return 'listado';
  if (/\.PDF$/.test(fn)) return 'acta';
  return 'otro';
}

// Rol que cuenta como evidencia de ejecución (regla G7).
export const ROLES_EVIDENCIA = new Set(['acta', 'listado', 'informe']);

export function classify(rawPath) {
  const path = fixName(rawPath);
  const pn = norm(path);
  const parts = pn.split('/');
  const fn = parts[parts.length - 1];
  const folders = parts.slice(0, -1);
  const r = rol(pn, fn);

  let act = ACTIVIDADES.find((a) => a.re.test(pn)) || null;
  let sub = act?.sub ?? null;
  if (/^8\.2 CAPACITACION/.test(pn)) sub = '8.2';
  if (/^8\.3 DIVULGACION/.test(pn)) sub = '8.3';
  if (/^8\.1\.2\//.test(pn)) sub = '8.1';

  // Códigos que aparecen en el nombre (ej. "8.3.2 - 8.1.1 - 8.2")
  const codigos = [...new Set((fn.match(/\b8\.[123](\.\d)?\b/g) || []))];
  if (!act && codigos.length) sub = codigos[0].slice(0, 3);
  if (act && act.sub !== sub && sub) act = { ...act, sub };

  // Sectores: si el nombre del archivo nombra sectores, mandan; si no, la carpeta.
  let sectores = detectSectores(fn.replace(/\.[A-Z0-9]+$/, ''));
  if (!sectores.length) {
    for (let i = folders.length - 1; i >= 0 && !sectores.length; i--) sectores = detectSectores(folders[i]);
  }
  if (!sectores.length) sectores = ['Sin sector'];

  // Fecha: carpeta que es solo una fecha > nombre del archivo > otras carpetas.
  let fechaCarpeta = null;
  for (let i = folders.length - 1; i >= 0; i--) {
    const f = folders[i];
    if (f.length <= 26 && /\d/.test(f)) { const d = detectFecha(f); if (d) { fechaCarpeta = d; break; } }
  }
  const fechaNombre = detectFecha(fn.replace(/\.[A-Z0-9]+$/, ''));
  let fecha = fechaCarpeta || fechaNombre;
  const alertas = [];
  if (fechaCarpeta && fechaNombre && fechaCarpeta !== fechaNombre)
    alertas.push(`La carpeta dice ${fechaCarpeta} y el nombre ${fechaNombre}; se usa la carpeta hasta leer el contenido.`);
  if (!fecha) for (let i = folders.length - 1; i >= 0 && !fecha; i--) fecha = detectFecha(folders[i]);
  // Sin día: una carpeta que es solo un mes ("SEPTIEMBRE", "01.Octubre", "02. Noviembre") da el mes.
  let mes = fecha ? fecha.slice(0, 7) : null;
  if (!mes) {
    for (let i = folders.length - 1; i >= 0 && !mes; i--) {
      const m = folders[i].match(/^(?:\d+\.?\s*)?([A-Z]+)(?:\s+(20\d{2}))?$/);
      if (m && MESES[m[1]] && m[1].length >= 4) mes = `${m[2] || 2026}-${String(MESES[m[1]]).padStart(2, '0')}`;
    }
  }

  const modalidad = act?.modo || (sub === '8.2' ? 'grupal' : null);
  const jornada = (fn.match(/JORNADA (\d+)/) || [])[1] || (fn.match(/-PP0?(\d)/) || [])[1] || null;
  const etiquetas = [];
  if (/VIRTUAL/.test(pn)) etiquetas.push('virtual');
  if (/BARRIDO/.test(pn)) etiquetas.push('barrido');

  return {
    v: VERSION_CLASIFICACION, path, nombre: path.split('/').pop(), rol: r, sub, codigo: act?.cod || codigos[0] || null, codigos,
    tema: act?.tema || (sub ? 'Otras actividades' : 'Sin clasificar'), modalidad, sectores, fecha,
    mes, jornada, etiquetas, alertas,
  };
}

// Clave de jornada (evento): subcomponente + tema + sectores + fecha (+ jornada).
export function eventKey(c) {
  return [c.sub, c.tema, [...c.sectores].sort().join('+'), c.fecha || 'sin-fecha', c.jornada || ''].join('|');
}
