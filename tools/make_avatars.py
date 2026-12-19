#!/usr/bin/env python3
"""Hiwa-hiwalayin ang mga sticker na mukha mula sa dalawang sheet at gawing transparent PNG avatar.

Gamit:
  python3 tools/make_avatars.py SHEET1.jpg SHEET2.jpg --out public/avatars --src-js src/avatars.js --web-js public/faces.js --hires hires/

Ang pagkakasunod ng mga pangalan ay ayon sa pwesto (kaliwa pakanan, taas pababa) sa bawat sheet.
Kung may idadagdag o papalitan, i-edit lang ang ROWS sa ibaba at patakbuhin ulit.
"""
import argparse, json, os, re, sys
import numpy as np
import cv2
from PIL import Image

# Bilang ng mga mukha bawat hanay, at ang mga pangalan nila (galing sa mga label sa sheet)
SHEETS = [
    [['Neri', 'Chelle', 'Belen', 'Jazbel'],
     ['Jacob', 'Violy', 'Femy', 'Rudy'],
     ['Sarah', 'Jonnah', 'Ren', 'Roland'],
     ['Kearo', 'Angel', 'Ardrich'],
     ['Ann', 'Howard', 'Macy']],
    [['Ian', 'Jorenz', 'Erlyne', 'Merly'],
     ['Arvin', 'Joey', 'Mercy', 'Allan'],
     ['Juliana', 'Bella', 'RM', 'Zed'],
     ['Lea', 'Ella', 'Ced', 'Kim'],
     ['Doring', 'Clar', 'Roy', 'Geuel']],
]

BG = np.array([215, 209, 197])      # kulay ng background ng sheet
TXT = np.array([247, 58, 62])       # kulay ng pulang pangalan
FULL = 256                          # laki ng avatar sa laro (pixel, parisukat)
THUMB = 96                          # maliit na bersyon para sa listahan at chips
MARGIN = 6


def slug(name):
    return re.sub(r'[^a-z0-9]+', '', name.lower())


def segment(path):
    bgr = cv2.imread(path)
    if bgr is None:
        sys.exit(f'Hindi mabuksan: {path}')
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    f = rgb.astype(int)
    fg = np.abs(f - BG).sum(axis=2) > 42
    text = np.abs(f - TXT).sum(axis=2) < 110
    text_d = cv2.dilate(text.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))).astype(bool)
    # Letra lang ang gusto natin: ang mga malalaking pulang piraso (hal. pulang buhok) ay hindi label
    n_t, lab_t, st_t, _ = cv2.connectedComponentsWithStats(text_d.astype(np.uint8))
    letters = np.zeros(text_d.shape, bool)
    for i in range(1, n_t):
        if st_t[i, 3] <= 64 and st_t[i, 2] <= 215:
            letters |= lab_t == i
    text_d = letters
    core = (fg & ~text_d).astype(np.uint8)
    core = cv2.morphologyEx(core, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lab, stats, cent = cv2.connectedComponentsWithStats(core, connectivity=8)
    comps = [i for i in range(1, n) if stats[i, 4] > 15000]
    masks = [(lab == i) for i in comps]
    return rgb, text_d, masks


def split_touching(mask):
    """Hatiin ang dalawang sticker na magkadikit gamit ang watershed sa distance map."""
    m = mask.astype(np.uint8)
    for k in range(3, 80, 2):
        er = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        n, lab, stats, _ = cv2.connectedComponentsWithStats(er)
        big = [i for i in range(1, n) if stats[i, 4] > 8000]
        if len(big) >= 2:
            markers = np.zeros(m.shape, np.int32)
            for j, i in enumerate(big[:2], start=1):
                markers[lab == i] = j
            dist = cv2.distanceTransform(m, cv2.DIST_L2, 5)
            ws_in = cv2.cvtColor(np.clip(255 - dist * 4, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
            markers = cv2.watershed(ws_in, markers)
            return [(markers == 1) & mask, (markers == 2) & mask]
    sys.exit('Hindi mahati ang magkadikit na sticker')


def order_into_rows(masks, rows):
    """Ayusin ayon sa hanay (taas pababa) at sa loob ng hanay, kaliwa pakanan."""
    info = []
    for m in masks:
        ys, xs = np.nonzero(m)
        info.append((ys.mean(), xs.mean(), m))
    info.sort(key=lambda t: t[0])
    out, i = [], 0
    for r in rows:
        chunk = sorted(info[i:i + len(r)], key=lambda t: t[1])
        out.extend(c[2] for c in chunk)
        i += len(r)
    return out


def build_rgba(rgb, text_d, mask):
    ys, xs = np.nonzero(mask)
    pad = 24
    y0, y1 = max(ys.min() - pad, 0), min(ys.max() + pad + 1, rgb.shape[0])
    x0, x1 = max(xs.min() - pad, 0), min(xs.max() + pad + 1, rgb.shape[1])
    img = rgb[y0:y1, x0:x1].copy()
    m = mask[y0:y1, x0:x1].astype(np.uint8)
    td = text_d[y0:y1, x0:x1].astype(np.uint8)

    # Isara ang mga butas at bingaw na iniwan ng pangalan (label) na tumakip sa gilid
    # punan muna ang mga butas sa loob (ngipin, mata) bago ang lahat
    ff0 = m.copy()
    h0, w0 = ff0.shape
    cv2.floodFill(ff0, np.zeros((h0 + 2, w0 + 2), np.uint8), (0, 0), 2)
    m = np.where(ff0 == 2, 0, 1).astype(np.uint8)
    m0 = m.copy()
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)))
    # Sa paligid ng pangalan, mas malakas na pagsara para bumalik ang kagat sa gilid
    zone = cv2.dilate(td, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (45, 45)))
    big = cv2.morphologyEx(cv2.copyMakeBorder(m0, 60, 60, 60, 60, cv2.BORDER_CONSTANT, value=0),
                           cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (91, 91)))[60:-60, 60:-60]
    m = np.where((big == 1) & (zone == 1), 1, m).astype(np.uint8)
    # punan ang mga butas sa loob
    ff = m.copy()
    h, w = ff.shape
    cv2.floodFill(ff, np.zeros((h + 2, w + 2), np.uint8), (0, 0), 2)
    m = np.where(ff == 2, 0, 1).astype(np.uint8)
    # panatilihin ang pinakamalaking piraso lang (walang naligaw na tuldok)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
    if n > 2:
        keep = 1 + int(np.argmax(stats[1:, 4]))
        m = (lab == keep).astype(np.uint8)

    # Ang labas ng sticker ay puti (para walang beige na gilid) bago burahin ang pangalan
    white = np.full_like(img, 255)
    inner = cv2.erode(m0, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    img = np.where(inner[..., None] == 1, img, white)

    # Burahin ang pulang pangalan sa loob ng sticker gamit ang inpaint
    fix = (td.astype(bool) & (m == 1)).astype(np.uint8) * 255
    fix = cv2.dilate(fix, np.ones((3, 3), np.uint8))
    img = cv2.inpaint(img, fix, 5, cv2.INPAINT_TELEA)

    # Malambot na gilid (anti-aliasing)
    alpha = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.1)
    alpha = np.clip((alpha - 0.5) * 2.2 + 0.5, 0, 1)
    rgba = np.dstack([img, (alpha * 255).astype(np.uint8)])
    return Image.fromarray(rgba, 'RGBA')


def fit_square(im, size, margin):
    box = im.getbbox()
    im = im.crop(box)
    inner = size - 2 * margin
    s = min(inner / im.width, inner / im.height)
    im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.paste(im, ((size - im.width) // 2, (size - im.height) // 2), im)
    return canvas


def save_png(im, path):
    """Palette PNG na may alpha: mas maliit ang file, pareho ang itsura sa flat-color na drawing."""
    q = im.quantize(colors=160, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    q.save(path, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('sheet1'); ap.add_argument('sheet2')
    ap.add_argument('--out', required=True)
    ap.add_argument('--hires')
    ap.add_argument('--src-js'); ap.add_argument('--web-js')
    ap.add_argument('--preview')
    a = ap.parse_args()

    os.makedirs(os.path.join(a.out, 'thumb'), exist_ok=True)
    if a.hires: os.makedirs(a.hires, exist_ok=True)
    faces, previews = [], []
    for path, rows in zip([a.sheet1, a.sheet2], SHEETS):
        rgb, text_d, masks = segment(path)
        want = sum(len(r) for r in rows)
        while len(masks) < want:
            sizes = [m.sum() for m in masks]
            big = int(np.argmax(sizes))
            if sizes[big] < 1.45 * float(np.median(sizes)):
                break
            masks[big:big + 1] = split_touching(masks[big])
        if len(masks) != want:
            sys.exit(f'{path}: {len(masks)} ang nahanap, {want} ang inaasahan')
        masks = order_into_rows(masks, rows)
        names = [n for r in rows for n in r]
        for name, mask in zip(names, masks):
            im = build_rgba(rgb, text_d, mask)
            fid = slug(name)
            if a.hires: im.save(os.path.join(a.hires, fid + '.png'), optimize=True)
            full = fit_square(im, FULL, MARGIN)
            thumb = fit_square(im, THUMB, 3)
            save_png(full, os.path.join(a.out, fid + '.png'))
            save_png(thumb, os.path.join(a.out, 'thumb', fid + '.png'))
            faces.append({'id': fid, 'name': name})
            previews.append((name, full))

    ids = [f['id'] for f in faces]
    assert len(ids) == len(set(ids)) == 38, f'{len(ids)} mukha, may pareho?'
    if a.src_js:
        with open(a.src_js, 'w', encoding='utf-8') as f:
            f.write('// Ginawa ng tools/make_avatars.py. Huwag i-edit nang mano-mano.\n')
            f.write('export const FACES = ' + json.dumps(faces, ensure_ascii=False, indent=2) + ';\n')
            f.write('export const FACE_IDS = new Set(FACES.map((f) => f.id));\n')
    if a.web_js:
        with open(a.web_js, 'w', encoding='utf-8') as f:
            f.write('/* Ginawa ng tools/make_avatars.py. Listahan ng mga mukha (id, pangalan). */\n')
            f.write('window.PASKO_FACES = ' + json.dumps(faces, ensure_ascii=False) + ';\n')
    if a.preview:
        cols, cell = 8, 150
        rows_n = (len(previews) + cols - 1) // cols
        sheet = Image.new('RGBA', (cols * cell, rows_n * (cell + 26)), (15, 27, 58, 255))
        from PIL import ImageDraw
        d = ImageDraw.Draw(sheet)
        for i, (name, im) in enumerate(previews):
            x, y = (i % cols) * cell, (i // cols) * (cell + 26)
            sheet.paste(im.resize((cell - 10, cell - 10), Image.LANCZOS), (x + 5, y + 2), im.resize((cell - 10, cell - 10), Image.LANCZOS))
            d.text((x + 8, y + cell - 4), f'{i + 1}. {name}', fill=(255, 243, 209, 255))
        sheet.convert('RGB').save(a.preview)
    print(f'{len(faces)} mukha ang nagawa.')


if __name__ == '__main__':
    main()
