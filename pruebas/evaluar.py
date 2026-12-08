"""Evalúa el motor de conteo contra el conteo de referencia (pruebas/referencia.json).

Usa el MISMO motor que corre en el navegador (pdf.js + conteo.js + auditoria.js), abriendo la
app con el servidor de desarrollo de Vite. Así se mide lo que de verdad ve el usuario.

Uso:
    npm run dev                       # en otra terminal (puerto 5173)
    python3 pruebas/evaluar.py <carpeta raíz de los ZIP descomprimidos> [salida.json]

Requiere Python 3.10+ y Playwright (pip install playwright; playwright install chromium).
Las imágenes y los PDF NO están en el repositorio (tienen datos personales): se leen de la carpeta dada.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

RAIZ = sys.argv[1]
SALIDA = sys.argv[2] if len(sys.argv) > 2 else None
AQUI = os.path.dirname(os.path.abspath(__file__))
REF = json.load(open(os.path.join(AQUI, 'referencia.json'), encoding='utf-8'))['casos']
CHROME = os.environ.get('CHROME')  # opcional: ruta de un Chromium ya instalado

archivos = sorted({c['archivo'] for c in REF})
resultados = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
    pg = b.new_page()
    errores = []
    pg.on('pageerror', lambda e: errores.append(str(e)))
    pg.route('**/__pdf/*', lambda r: r.fulfill(status=200, content_type='application/pdf',
             body=open(os.path.join(RAIZ, archivos[int(r.request.url.rsplit('/', 1)[1])]), 'rb').read()))
    pg.goto('http://localhost:5173/')
    pg.wait_for_timeout(1500)
    for i, f in enumerate(archivos):
        renglones = any(k in f.upper() for k in ('ENTREGA DE MATERIAL', 'CUIDEMOS'))
        t0 = time.time()
        r = pg.evaluate("""async ([i, renglones]) => {
          const { contarPdf } = await import('/src/lib/pdfwork.js');
          const aud = await import('/src/lib/auditoria.js');
          const blob = await (await fetch('/__pdf/' + i)).blob();
          const c = await contarPdf(blob, { renglones });
          const rec = { fp: 'x' + i, conteo: c, clas: {} };
          return c.paginas.map((p) => {
            const e = p.texto ? null : aud.evaluarPagina(rec, p, new Map());
            return { i: p.i, texto: !!p.texto, A: p.filasA ?? p.filas, B: p.filasB ?? p.filas,
                     final: e ? e.final : 0, estado: e ? e.estado : 'texto', confianza: e?.confianza ?? null };
          });
        }""", [i, renglones])
        resultados[f] = {'paginas': r, 'segundos': round(time.time() - t0, 2)}
        print(f'{i + 1}/{len(archivos)} {os.path.basename(f)[:60]} {time.time() - t0:.1f}s', flush=True)
    b.close()

VERIFICADA = {'verificada'}
filas = []
for c in REF:
    res = resultados[c['archivo']]['paginas']
    if c['pagina'] is None:
        final = sum(x['final'] for x in res)
        estados = sorted({x['estado'] for x in res if not x['texto']})
        filas.append({**c, 'final': final, 'estado': 'archivo:' + '+'.join(estados), 'verificada': all(x['estado'] in VERIFICADA or x['final'] == 0 for x in res if not x['texto'])})
    else:
        x = next((x for x in res if x['i'] == c['pagina']), None)
        filas.append({**c, 'final': x['final'] if x else None, 'estado': x['estado'] if x else 'no encontrada',
                      'A': x and x['A'], 'B': x and x['B'], 'verificada': bool(x and x['estado'] in VERIFICADA)})


def metricas(casos):
    tp = sum(min(c['final'] or 0, c['filas']) for c in casos)
    fp = sum(max(0, (c['final'] or 0) - c['filas']) for c in casos)
    fn = sum(max(0, c['filas'] - (c['final'] or 0)) for c in casos)
    exactas = sum(1 for c in casos if c['final'] == c['filas'])
    auto = [c for c in casos if c['verificada']]
    auto_mal = [c for c in auto if c['final'] != c['filas']]
    revision = [c for c in casos if not c['verificada']]
    return {
        'casos': len(casos), 'filas_referencia': sum(c['filas'] for c in casos), 'filas_app': sum(c['final'] or 0 for c in casos),
        'exactas': exactas, 'exactitud_pagina': round(exactas / len(casos), 3) if casos else None,
        'precision_filas': round(tp / (tp + fp), 4) if tp + fp else None, 'recall_filas': round(tp / (tp + fn), 4) if tp + fn else None,
        'falsos_positivos': fp, 'falsos_negativos': fn,
        'verificadas_auto': len(auto), 'verificadas_auto_con_error': len(auto_mal),
        'a_revision': len(revision), 'pct_revision': round(len(revision) / len(casos), 3) if casos else None,
        'errores_silenciosos': [f"{c['id']}: app {c['final']} / real {c['filas']}" for c in auto_mal],
    }


informe = {
    'ajuste': metricas([c for c in filas if c['conjunto'] == 'ajuste']),
    'evaluacion': metricas([c for c in filas if c['conjunto'] == 'evaluacion']),
    'segundos_por_pagina': round(sum(v['segundos'] for v in resultados.values()) / max(1, sum(len(v['paginas']) for v in resultados.values())), 3),
    'errores_de_pagina': errores[:5],
    'casos': [{k: c.get(k) for k in ('id', 'conjunto', 'filas', 'final', 'A', 'B', 'estado', 'verificada')} for c in filas],
}
print(json.dumps({k: v for k, v in informe.items() if k != 'casos'}, ensure_ascii=False, indent=1))
for c in informe['casos']:
    marca = 'OK ' if c['final'] == c['filas'] else 'MAL'
    print(f"{marca} {c['conjunto'][:4]} {c['id']:<26} real {c['filas']:>3} app {str(c['final']):>4} A/B {c.get('A')}/{c.get('B')} {c['estado']}")
if SALIDA:
    json.dump(informe, open(SALIDA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
