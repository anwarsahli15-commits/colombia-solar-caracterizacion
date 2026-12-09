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


def lista_nueva(semilla=99, llenas=8):
    """Una planilla distinta a las de pruebas/sinteticas, con el mismo generador (trazos aleatorios)."""
    import random
    gen = open(os.path.join(AQUI, 'generar_sinteticas.py'), encoding='utf-8').read().split('casos = []')[0]
    ns = {'__file__': os.path.join(AQUI, 'generar_sinteticas.py')}
    exec(gen, ns)
    im, d = ns['lienzo']()
    ns['tabla'](d, 80, 140, 1240, 15, 50, set(range(llenas)), random.Random(semilla))
    return im


def otra_foto(im):
    """La misma hoja fotografiada otra vez: girada 1,5°, un poco más chica, desenfocada y recomprimida."""
    im = im.convert('L').rotate(1.5, expand=False, fillcolor=255, resample=Image.BICUBIC)
    w, h = im.size
    im = im.resize((int(w * 0.97), int(h * 0.97))).filter(ImageFilter.GaussianBlur(0.8))
    lienzo = Image.new('L', (w, h), 255); lienzo.paste(im, (12, 20))
    b = io.BytesIO(); lienzo.save(b, 'JPEG', quality=65)
    return Image.open(io.BytesIO(b.getvalue()))


def hoja_con_foto():
    """Foto del evento pegada en una hoja blanca con márgenes (no es lista)."""
    import random
    random.seed(4)
    hoja = Image.new('RGB', (1240, 1754), 'white')
    foto = Image.new('RGB', (1100, 900))
    px = foto.load()
    for y in range(900):
        for x in range(1100):
            v = 80 + (x * 3 + y * 2) % 90 + random.randint(-25, 25)
            px[x, y] = (min(255, v + 40), v, max(0, v - 30))
    hoja.paste(foto.filter(ImageFilter.GaussianBlur(1.5)), (70, 760))
    return hoja


T = 'Parques de Bolivar 2 PB2/ACTA TALLER DE INQUIETUDES/1. ACTA TALLER DE INQUIETUDES 8.1.1 PB2 20 junio 2026.pdf'
M1 = 'Mukura/ACTA PRESENTACION DEL PROGRAMA/3. ACTA PRESENTACION DEL PROGRAMA 8.1.1 Mukura 27 junio 2026.pdf'
M2 = 'Mukura/ACTA PRESENTACION DEL PROGRAMA/ESCANEO 2/3. ACTA PRESENTACION DEL PROGRAMA 8.1.1 Mukura 27 junio 2026 (2).pdf'
C1 = 'Etapa 1/ACTA DE CIERRE DE BRECHAS/3. ACTA CIERRE DE BRECHAS 8.1.1 Parques de Bolivar 2 y Etapa 1 - 24 junio 2026.pdf'
C2 = 'Parques de Bolivar 2 PB2/ACTA CIERRE DE BRECHAS/3. ACTA CIERRE DE BRECHAS 8.1.1 Parques de Bolivar 2 y Etapa 1 - 24 junio 2026.pdf'
D = 'Parques de Bolivar 2 PB2/ACTA MESA DE AYUDA/ACTA MESA DE AYUDA 8.3.2 10 julio 2026.pdf'
N = 'Etapa 1/ACTA DE MESA DE AYUDA/2. ACTA TU MESA DE AYUDA 8.3.2 - 8.1.1 Etapa 1 - 01 JULIO 2026.pdf'
CAP = '8.2 Capacitación/8.2.1/Etapa 1/CAPACITACIONES CASA A CASA/SEPTIEMBRE/28 de septiembre/LISTADO DE ASISTENCIA/Listado de asistencia 28092026 Etapa 1.pdf'

taller = pdf(img('girada-90.png'), img('inclinada-3.png'), img('firma-sin-nombre.png'))  # 10 + 10 + 5
muk = pdf(img('limpia-10.png'))                                                           # 10
muk2 = pdf(reescaneo('limpia-10.png'))                                                     # la misma hoja
cierre = pdf(img('doblez.png'))                                                           # 8, en dos carpetas
mesa = pdf(img('raya-suelta.png'))                                                        # 6, dentro de un ZIP interno
nueva = lista_nueva()
cap = pdf(nueva, otra_foto(nueva), hoja_con_foto())                                       # 8 + la misma hoja otra vez + foto

interno = io.BytesIO()
with zipfile.ZipFile(interno, 'w') as z:
    z.writestr(N, mesa)
ruta_zip = os.path.join(SALIDA, 'consorcio sintetico.zip')
with zipfile.ZipFile(ruta_zip, 'w', zipfile.ZIP_DEFLATED) as z:
    for r, b in [(T, taller), (M1, muk), (M2, muk2), (C1, cierre), (C2, cierre), (CAP, cap), (D, b'%PDF-1.4\n' + os.urandom(3000))]:
        z.writestr(r, b)
    z.writestr('Etapa 1/anexos.zip', interno.getvalue())

ESPERADO = 10 + 10 + 5 + 10 + 8 + 6 + 8  # el reescaneo, la otra foto de la misma hoja, la foto y la copia en otra carpeta no suman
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
      const cap = recs.find((r) => r.clas.sub === '8.2');
      const ec = (cap?.conteo?.paginas || []).map((p) => aud.evaluarPagina(cap, p, rel));
      const capDup = ec[1]?.estado === 'posibleDuplicado' || ec[1]?.estado === 'duplicado';
      const capFoto = ec[2]?.estado === 'sinLista';
      const capVistas = (cap?.conteo?.paginas || []).every((p) => p.vista);
      return { archivos: recs.length, pdfs: recs.filter((r) => /\\.pdf$/i.test(r.nombre)).length,
               total: m.total.asistencias, provisionales: aud.resumenAuditoria(recs, rel).filasProvisionales,
               estados, errores, capDup, capFoto, capVistas, capEstados: ec.map((e) => e && e.estado), integridad: controlesIntegridad(recs) };
    }""")
    pg.goto('http://localhost:5173/#/verificacion'); pg.wait_for_timeout(1500)
    pg.screenshot(path=os.path.join(SALIDA, 'verificacion.png'), full_page=False)

    # Revisión de capacitación: abrir el PDF, decidir la hoja repetida y aprobar el archivo.
    pg.goto('http://localhost:5173/#/capacitacion'); pg.wait_for_selector('text=Revisión de soportes de capacitación', timeout=30000)
    pg.fill('section[aria-labelledby="cap-revision"] input[placeholder="Nombre para el historial"]', 'Prueba e2e')
    pg.get_by_role('button', name='Abrir').first.click(); pg.wait_for_selector('.cap-abierto', timeout=15000); pg.wait_for_timeout(1200)
    pg.screenshot(path=os.path.join(SALIDA, 'capacitacion.png'), full_page=False)
    pg.get_by_role('button', name='Es la misma hoja: no sumar').click(); pg.wait_for_timeout(1200)
    pg.get_by_role('button', name='Aprobar archivo', exact=False).click(); pg.wait_for_timeout(1200)
    aprob = pg.evaluate("""async () => { const db = await import('/src/lib/db.js'); const r = (await db.todos()).find((r) => r.clas.sub === '8.2');
      return { estado: r.aprobacion?.estado, responsable: r.aprobacion?.responsable, revisadas: r.conteo.paginas.filter((p) => p.revision).length, decision: r.conteo.paginas[1].decisionDuplicado }; }""")
    # Enlace de SharePoint en la cabecera
    pg.fill('#sp-url', 'https://gecelca.sharepoint.com/sites/colombia-solar/consorcio'); pg.get_by_role('button', name='Guardar enlace').click(); pg.wait_for_timeout(300)
    enlace = pg.get_attribute('a:has-text("Descargar de SharePoint")', 'href')

    def exigir(cond, texto):
        if not cond: fallas.append(texto)
    leidas = datos['total']
    exigir(datos['pdfs'] == 7, f"se esperaban 7 PDF distintos (la copia en dos carpetas es uno), hay {datos['pdfs']}")
    exigir(datos['estados'].get('posibleDuplicado', 0) + datos['estados'].get('duplicado', 0) >= 2, 'el reescaneo o la misma hoja dentro del PDF no se marcó como duplicado')
    exigir(datos['capDup'], 'la misma lista dos veces dentro del PDF de capacitación no quedó como posible duplicado')
    exigir(datos['capFoto'], 'la foto con márgenes blancos no quedó como página sin lista')
    exigir(datos['errores'] >= 1 or datos['estados'].get('error', 0) >= 1, 'el PDF dañado no quedó en error')
    exigir(datos['integridad']['ok'], 'controles de integridad: ' + json.dumps([c for c in datos['integridad']['controles'] if not c['ok']], ensure_ascii=False))
    exigir(leidas == ESPERADO, f'total {leidas}, esperado {ESPERADO}')
    exigir(not errores, f'errores de JavaScript: {errores[:3]}')
    exigir(datos['capVistas'], 'no se guardó la imagen de todas las páginas de capacitación')
    exigir(aprob.get('estado') == 'aprobado' and aprob.get('responsable') == 'Prueba e2e', f'aprobación del archivo: {aprob}')
    exigir(aprob.get('decision') == 'si', f'decisión de duplicado: {aprob}')
    exigir(enlace == 'https://gecelca.sharepoint.com/sites/colombia-solar/consorcio', f'enlace de SharePoint: {enlace}')
    b.close()

informe = {'total_app': datos['total'], 'esperado': ESPERADO, 'estados': datos['estados'], 'pdfs': datos['pdfs'],
           'archivos_con_error': datos['errores'], 'integridad_ok': datos['integridad']['ok'], 'capacitacion': datos['capEstados'], 'aprobacion': aprob, 'sharepoint': enlace,
           'segundos': round(segundos, 1), 'memoria_js_mb': memoria, 'fallas': fallas}
print(json.dumps(informe, ensure_ascii=False, indent=1))
sys.exit(1 if fallas else 0)
