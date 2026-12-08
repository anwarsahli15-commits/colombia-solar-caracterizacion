// Web Worker del conteo: el análisis de cada página (cientos de milisegundos) corre fuera del hilo
// de la interfaz, para que el navegador no se congele al cargar ZIP grandes.
import { contarFilasPagina } from './conteo.js';

self.onmessage = (e) => {
  const { id, buffer, width, height, opciones } = e.data;
  try {
    const r = contarFilasPagina({ data: new Uint8ClampedArray(buffer), width, height }, opciones);
    const { detalle, cols, llena, llenaB, yTabla, ...ligero } = r; // lo pesado no viaja de vuelta
    self.postMessage({ id, r: ligero });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
