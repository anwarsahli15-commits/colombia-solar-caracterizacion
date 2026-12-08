"""Prueba de integración de punta a punta con un ZIP sintético (sin datos personales).

Arma un ZIP como los del consorcio con casos difíciles:
  - un ZIP dentro del ZIP,
  - un PDF dañado,
  - el mismo archivo en dos carpetas (debe contarse una vez),
  - un reescaneo de la misma hoja en otro archivo de la misma jornada (posible duplicado: no suma hasta decidir),
  - una planilla girada 90°, una inclinada y una con firma sin nombre.
Luego lo carga en la app (servidor de desarrollo en el puerto 5173) por la misma ventana que usa el
usuario, espera el conteo y revisa estados, total, controles de integridad, tiempo y memoria.

Uso:
    npm run dev
    python3 pruebas/e2e.py [carpeta de salida para capturas]
"""
import io, json, os, sys, tempfile, time, zipfile
from PIL import Image, ImageFilter
from playwright.sync_api import sync_playwright

AQUI = os.path.dirname(os.path.abspath(__file__))
SINT = os.path.join(AQUI, 'sinteticas')
SALIDA = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='e2e-')
CHROME = os.environ.get('CHROME')


def pdf(*imagenes):
    b = io.BytesIO()
    ims = [i.convert('RGB') for i in imagenes]
    ims[0].save(b, 'PDF', resolution=150, save_all=True, append_images=ims[1:])
    return b.getvalue()


def img(nombre):
    return Image.open(os.path.join(SINT, nombre))


def reescaneo(nombre):
    """La misma hoja pasada otra vez por el escáner: leve desenfoque, recompresión y corrimiento de 2 px."""
    im = img(nombre).convert('L').filter(ImageFilter.GaussianBlur(0.6))
    lienzo = Image.new('L', im.size, 255)
    lienzo.paste(im, (2, 2))
    b = io.BytesIO(); lienzo.save(b, 'JPEG', quality=70)
    return Image.open(io.BytesIO(b.getvalue()))


T = 'Parques de Bolivar 2 PB2/ACTA TALLER DE INQUIETUDES/1. ACTA TALLER DE INQUIETUDES 8.1.1 PB2 20 junio 2026.pdf'
M1 = 'Mukura/ACTA PRESENTACION DEL PROGRAMA/3. ACTA PRESENTACION DEL PROGRAMA 8.1.1 Mukura 27 junio 2026.pdf'
M2 = 'Mukura/ACTA PRESENTACION DEL PROGRAMA/ESCANEO 2/3. ACTA PRESENTACION DEL PROGRAMA 8.1.1 Mukura 27 junio 2026 (2).pdf'
C1 = 'Etapa 1/ACTA DE CIERRE DE BRECHAS/3. ACTA CIERRE DE BRECHAS 8.1.1 Parques de Bolivar 2 y Etapa 1 - 24 junio 2026.pdf'
C2 = 'Parques de Bolivar 2 PB2/ACTA CIERRE DE BRECHAS/3. ACTA CIERRE DE BRECHAS 8.1.1 Parques de Bolivar 2 y Etapa 1 - 24 junio 2026.pdf'
D = 'Parques de Bolivar 2 PB2/ACTA MESA DE AYUDA/ACTA MESA DE AYUDA 8.3.2 10 julio 2026.pdf'
N = 'Etapa 1/ACTA DE MESA DE AYUDA/2. ACTA TU MESA DE AYUDA 8.3.2 - 8.1.1 Etapa 1 - 01 JULIO 2026.pdf'

taller = pdf(img('girada-90.png'), img('inclinada-3.png'), img('firma-sin-nombre.png'))  # 10 + 10 + 5
muk = pdf(img('limpia-10.png'))                                                           # 10
muk2 = pdf(reescaneo('limpia-10.png'))                                                     # la misma hoja
cierre = pdf(img('doblez.png'))                                                           # 8, en dos carpetas
mesa = pdf(img('raya-suelta.png'))                                                        # 6, dentro de un ZIP interno

interno = io.BytesIO()
with zipfile.ZipFile(interno, 'w') as z:
    z.writestr(N, mesa)
ruta_zip = os.path.join(SALIDA, 'consorcio sintetico.zip')
with zipfile.ZipFile(ruta_zip, 'w', zipfile.ZIP_DEFLATED) as z:
    for r, b in [(T, taller), (M1, muk), (M2, muk2), (C1, cierre), (C2, cierre), (D, b'%PDF-1.4\n' + os.urandom(3000))]:
        z.writestr(r, b)
    z.writestr('Etapa 1/anexos.zip', interno.getvalue())

ESPERADO = 10 + 10 + 5 + 10 + 8 + 6  # el reescaneo y la copia en otra carpeta no suman
fallas = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--enable-precise-memory-info']) if CHROME else p.chromium.launch(args=['--enable-precise-memory-info'])
    pg = b.new_page(viewport={'width': 1300, 'height': 900})
    errores = []
    pg.on('pageerror', lambda e: errores.append(str(e)))
    pg.goto('http://localhost:5173/#/archivos')
    pg.wait_for_timeout(800)  # navegador nuevo: la base local empieza vacía
    t0 = time.time()
    pg.set_input_files('input[type=file][accept=".zip"]', ruta_zip)
    pg.wait_for_selector('text=Carga terminada', timeout=240000)
    # espera a que cada PDF tenga su conteo (o su error) guardado en la base local
    pg.wait_for_function("""async () => { const db = await import('/src/lib/db.js'); const rs = await db.todos();
      const pdfs = rs.filter((r) => /\\.pdf$/i.test(r.nombre)); return pdfs.length > 0 && pdfs.every((r) => r.conteo); }""", timeout=240000, polling=1000)
    pg.wait_for_function("() => !document.body.innerText.includes('Contando:')", timeout=60000)
    segundos = time.time() - t0
    memoria = pg.evaluate("() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null")

    datos = pg.evaluate("""async () => {
      const db = await import('/src/lib/db.js');
      const aud = await import('/src/lib/auditoria.js');
      const { controlesIntegridad } = await import('/src/lib/integridad.js');
      const { construirModelo } = await import('/src/lib/modelo.js');
      const recs = await db.todos();
      const m = construirModelo(recs, 'Todos', 'Todos');
      const rel = aud.relacionesDuplicado(recs);
      const estados = {};
      for (const r of recs) for (const pg of (r.conteo?.paginas || [])) {
        const e = aud.evaluarPagina(r, pg, rel).estado; estados[e] = (estados[e] || 0) + 1; }
      const errores = recs.filter((r) => r.conteo?.error).length;
      return { archivos: recs.length, pdfs: recs.filter((r) => /\\.pdf$/i.test(r.nombre)).length,
               total: m.total.asistencias, provisionales: aud.resumenAuditoria(recs, rel).filasProvisionales,
               estados, errores, integridad: controlesIntegridad(recs) };
    }""")
    pg.goto('http://localhost:5173/#/verificacion'); pg.wait_for_timeout(1500)
    pg.screenshot(path=os.path.join(SALIDA, 'verificacion.png'), full_page=False)

    def exigir(cond, texto):
        if not cond: fallas.append(texto)
    leidas = datos['total']
    exigir(datos['pdfs'] == 6, f"se esperaban 6 PDF distintos (la copia en dos carpetas es uno), hay {datos['pdfs']}")
    exigir(datos['estados'].get('posibleDuplicado', 0) + datos['estados'].get('duplicado', 0) >= 1, 'el reescaneo no se marcó como duplicado')
    exigir(datos['errores'] >= 1 or datos['estados'].get('error', 0) >= 1, 'el PDF dañado no quedó en error')
    exigir(datos['integridad']['ok'], 'controles de integridad: ' + json.dumps([c for c in datos['integridad']['controles'] if not c['ok']], ensure_ascii=False))
    exigir(leidas == ESPERADO, f'total {leidas}, esperado {ESPERADO}')
    exigir(not errores, f'errores de JavaScript: {errores[:3]}')
    b.close()

informe = {'total_app': datos['total'], 'esperado': ESPERADO, 'estados': datos['estados'], 'pdfs': datos['pdfs'],
           'archivos_con_error': datos['errores'], 'integridad_ok': datos['integridad']['ok'],
           'segundos': round(segundos, 1), 'memoria_js_mb': memoria, 'fallas': fallas}
print(json.dumps(informe, ensure_ascii=False, indent=1))
sys.exit(1 if fallas else 0)
