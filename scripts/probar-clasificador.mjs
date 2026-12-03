// Prueba rápida del clasificador: node scripts/probar-clasificador.mjs
import { classify, eventKey } from '../src/lib/classify.js';
const casos = [
  ['8.2 Capacitación/8.2.1/Parque Bolivar 1/CAPACITACIONES CASA A CASA/02. Noviembre/11 de noviembre/LISTADO DE ASISTENCIAS/LISTADO DE ASISTENCIA 1 NOV.pdf', { sub: '8.2', modalidad: 'casa', fecha: '2026-11-11', sectores: ['PB1'] }],
  ['Etapa 1/ACTA DE MESA DE AYUDA/1. TU MESA DE AYUDA 8.3.2 - 8.1.1 PB2 y E1 - 26 JUNIO.pdf', { sub: '8.3', fecha: '2026-06-26', sectores: ['PB2', 'Etapa 1'] }],
  ['7 de abril/ACTA DE PRESENTACION/2. ACTA PRESENTACI#U00d3N DEL PROGRAMA 7DA - 8.1.1 Barrio 7 de Abril - 8 de Julio.pdf', { sub: '8.1', fecha: '2026-07-08', sectores: ['7 de Abril'] }],
  ['8.3 Divulgación/8.3.3/PIEZAS INVITACIÓN/Invitación Socialización Mesa de Ayuda.jpg', { sub: '8.3', rol: 'pieza', tema: 'Piezas de invitación' }],
];
let fallos = 0;
for (const [ruta, esperado] of casos) {
  const c = classify(ruta);
  for (const [k, v] of Object.entries(esperado)) {
    if (JSON.stringify(c[k]) !== JSON.stringify(v)) { fallos++; console.log('FALLA', k, JSON.stringify(c[k]), '≠', JSON.stringify(v), '\n  ', ruta); }
  }
}
console.log(fallos ? `${fallos} fallos` : `OK ${casos.length} casos`);
process.exit(fallos ? 1 : 0);
