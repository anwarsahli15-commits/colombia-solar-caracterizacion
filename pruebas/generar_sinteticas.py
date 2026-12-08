"""Genera planillas SINTÉTICAS (sin datos personales) para las pruebas de regresión del conteo.

La escritura a mano se simula con trazos aleatorios (semilla fija). Cada imagen lleva en
pruebas/sinteticas/casos.json lo que el motor debe responder. Ejecutar:
    python3 pruebas/generar_sinteticas.py
"""
import json, math, os, random
from PIL import Image, ImageDraw, ImageFilter

AQUI = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(AQUI, 'sinteticas')
os.makedirs(OUT, exist_ok=True)
W, H = 1400, 990
COLS = [0.06, 0.30, 0.12, 0.12, 0.20, 0.20]  # No., nombre, documento, teléfono, dirección, firma


def palabra(d, x, y, ancho, alto, rnd, grosor=4):
    """Escritura simulada: letras como bucles (elipses abiertas) unidas, con altura de letra,
    trazo de bolígrafo y espacios entre palabras. Densidad de tinta parecida a la real."""
    cx = x
    fin = x + ancho
    while cx < fin - 10:
        n_letras = rnd.randint(3, 7)
        prev = None
        for _ in range(n_letras):
            if cx > fin - 10:
                break
            w = rnd.uniform(9, 15)
            h = alto * rnd.uniform(0.55, 1.0)
            top = y - h / 2 + rnd.uniform(-2, 2)
            d.arc([cx, top, cx + w, top + h], start=rnd.randint(-40, 40), end=rnd.randint(250, 340), fill=20, width=grosor)
            if rnd.random() < 0.3:  # astas de letras altas
                d.line([(cx + w, top - h * 0.3), (cx + w, top + h)], fill=20, width=grosor)
            if prev:
                d.line([prev, (cx, y + h * 0.3)], fill=20, width=grosor - 1)
            prev = (cx + w, y + h * 0.3)
            cx += w + rnd.uniform(1, 4)
        cx += rnd.uniform(18, 30)


def tabla(d, x0, y0, ancho, filas, alto_fila, llenas, rnd, firma_sola=(), encabezado=True):
    xs = [x0]
    for c in COLS:
        xs.append(xs[-1] + c * ancho)
    y = y0
    if encabezado:
        d.rectangle([x0, y, x0 + ancho, y + alto_fila * 1.3], outline=0, width=2)
        for i, t in enumerate(['No.', 'Nombre completo', 'Documento', 'Telefono', 'Direccion', 'Firma']):
            d.text((xs[i] + 6, y + 8), t, fill=0)
        y += alto_fila * 1.3
    for r in range(filas + 1):
        d.line([(x0, y + r * alto_fila), (x0 + ancho, y + r * alto_fila)], fill=0, width=2)
    for xx in xs:
        d.line([(xx, y0), (xx, y + filas * alto_fila)], fill=0, width=2)
    for r in range(filas):
        cy = y + r * alto_fila + alto_fila / 2
        d.text((xs[0] + 8, cy - 6), str(r + 1), fill=0)
        if r in llenas:
            palabra(d, xs[1] + 10, cy, (xs[2] - xs[1]) * rnd.uniform(0.55, 0.9), alto_fila * 0.6, rnd)
            palabra(d, xs[2] + 8, cy, (xs[3] - xs[2]) * 0.8, alto_fila * 0.5, rnd)
            palabra(d, xs[5] + 8, cy, (xs[6] - xs[5]) * 0.6, alto_fila * 0.6, rnd)
        if r in firma_sola:
            palabra(d, xs[5] + 8, cy, (xs[6] - xs[5]) * 0.7, alto_fila * 0.7, rnd)
    return xs, y


def lienzo():
    im = Image.new('L', (W, H), 255)
    d = ImageDraw.Draw(im)
    d.text((80, 40), 'FORMATO DE ASISTENCIA (sintetico)', fill=0)
    d.text((80, 70), 'Fecha: ____   Lugar: ____', fill=0)
    return im, d


casos = []


def guardar(nombre, im, esperado):
    im.convert('RGB').save(os.path.join(OUT, nombre + '.png'))
    casos.append({'archivo': nombre + '.png', **esperado})


rnd = random.Random(7)
im, d = lienzo(); tabla(d, 80, 140, 1240, 15, 50, set(range(10)), rnd)
guardar('limpia-10', im, {'filas': 10, 'verificable': True})
base_limpia = im.copy()

im, d = lienzo(); tabla(d, 80, 140, 1240, 15, 50, set(), rnd)
guardar('vacia', im, {'filas': 0})

im, d = lienzo(); tabla(d, 80, 140, 1240, 15, 50, set(range(5)), rnd, firma_sola={7})
guardar('firma-sin-nombre', im, {'filas': 5, 'soloFirma': 1, 'verificable': False})

im, d = lienzo(); tabla(d, 80, 140, 1240, 15, 50, set(range(6)), rnd)
d.line([(420, 140 + 65 + 9 * 50 + 25), (470, 140 + 65 + 9 * 50 + 27)], fill=20, width=3)  # rayita suelta en fila vacía
guardar('raya-suelta', im, {'filas': 6})

im, d = lienzo(); tabla(d, 80, 140, 1240, 15, 50, set(range(8)), rnd)
d.line([(80, 950), (330, 700)], fill=60, width=3)  # doblez en la esquina
guardar('doblez', im, {'filas': 8})

guardar('girada-90', base_limpia.rotate(90, expand=True, fillcolor=255).resize((W, H)) if False else base_limpia.rotate(90, expand=True, fillcolor=255), {'filas': 10})
guardar('inclinada-3', base_limpia.rotate(3, expand=False, fillcolor=255, resample=Image.BICUBIC), {'filas': 10})

im, d = lienzo()
tabla(d, 80, 120, 1240, 8, 40, set(range(3)), rnd)
tabla(d, 80, 560, 1240, 8, 40, set(range(4)), rnd)
guardar('dos-tablas', im, {'filas': 7, 'dosTablas': True, 'verificable': False})

ruido = base_limpia.filter(ImageFilter.GaussianBlur(1.2))
px = ruido.load()
r2 = random.Random(3)
for _ in range(60000):
    x, y = r2.randrange(W), r2.randrange(H)
    px[x, y] = max(0, min(255, px[x, y] + r2.randint(-90, 40)))
guardar('ruido-desenfoque', ruido, {'filas': 10})

foto = Image.new('L', (W, H))
pf = foto.load()
r3 = random.Random(5)
for y in range(H):
    for x in range(0, W, 2):
        v = int(90 + 60 * math.sin(x / 37) * math.cos(y / 53) + r3.randint(-20, 20))
        pf[x, y] = v; pf[min(W - 1, x + 1), y] = v
guardar('foto', foto, {'filas': 0, 'foto': True})

json.dump({'descripcion': 'Planillas sintéticas: trazos aleatorios, sin datos personales. Generadas por generar_sinteticas.py.', 'casos': casos},
          open(os.path.join(OUT, 'casos.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(casos), 'imágenes en', OUT)
