// Selección y nombre de los soportes que se descargan por sector, mes y subcomponente.
import { fechaFinal, mesDe } from './modelo.js';

export const NOMBRE_SUB = { '8.1': 'Socialización y sensibilización', '8.2': 'Capacitación', '8.3': 'Divulgación' };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesLargo = (m) => (m && m !== 'sin fecha' && m !== 'Todos' ? `${MESES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}` : m === 'sin fecha' ? 'sin fecha' : 'todos los meses');
const fechaLarga = (f) => `${f.slice(8, 10)} ${MESES[+f.slice(5, 7) - 1]} ${f.slice(0, 4)}`;

const TIPO = {
  acta: 'Acta', listado: 'Listado de asistencia', informe: 'Informe', foto: 'Registro fotográfico', evaluacion: 'Evaluación',
  ficha: 'Ficha metodológica', captura: 'Captura canal de difusión', pieza: 'Pieza', video: 'Video', 'casa cerrada': 'Casa cerrada',
  anexo: 'Anexo', otro: 'Documento',
};

// Archivos de soporte que corresponden al filtro. Los de "Sin sector" (piezas generales) solo con todos los sectores.
export function seleccionarSoportes(registros, { sector = 'Todos', mes = 'Todos', sub = null } = {}) {
  return registros.filter((r) => {
    const c = r.clas;
    if (!c || c.rol === 'basura' || c.rol === 'error') return false;
    if (sub && c.sub !== sub) return false;
    if (sector !== 'Todos' && !c.sectores.includes(sector)) return false;
    if (mes !== 'Todos') {
      const m = mesDe(r);
      if (mes === 'sin fecha' ? m : m !== mes) return false;
    }
    return true;
  });
}

const limpiar = (s) => s.normalize('NFC').replace(/[^\p{L}\p{N} .()-]/gu, ' ').replace(/\s+/g, ' ').trim();

// Nombre legible: sector, subcomponente, tema, fecha y tipo de documento. Sin guiones bajos.
export function nombreSoporte(r, usados) {
  const c = r.clas;
  const sector = c.sectores.filter((s) => s !== 'Sin sector').join(' y ') || 'General';
  const sub = NOMBRE_SUB[c.sub] || 'Sin subcomponente';
  let tema = c.tema || '';
  if (c.sub === '8.2') tema = tema.replace(/^Capacitación\s+/i, '');
  const f = fechaFinal(r);
  const m = mesDe(r);
  const fecha = f ? fechaLarga(f) : m ? mesLargo(m) : '';
  const etiquetas = (c.etiquetas || []).join(' ');
  const ext = (r.nombre.match(/\.[A-Za-z0-9]+$/) || [''])[0].toLowerCase();
  const base = limpiar([sector, sub, tema, etiquetas, fecha, TIPO[c.rol] || 'Documento'].filter(Boolean).join(' '));
  const carpeta = c.sub ? `${c.sub} ${sub}` : 'Sin subcomponente';
  let nombre = `${base}${ext}`;
  let n = 2;
  while (usados.has(`${carpeta}/${nombre}`)) nombre = `${base} ${n++}${ext}`;
  usados.add(`${carpeta}/${nombre}`);
  return { carpeta, nombre };
}

export function nombreZip({ sector, mes, sub }) {
  const partes = ['Soportes Componente 8', sub ? `${sub} ${NOMBRE_SUB[sub]}` : null, sector === 'Todos' ? 'todos los sectores' : sector, mesLargo(mes)];
  return limpiar(partes.filter(Boolean).join(' ')) + '.zip';
}
