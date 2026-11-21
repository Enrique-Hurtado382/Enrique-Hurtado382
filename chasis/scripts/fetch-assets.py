"""Descarga y prepara texturas y cielos (Poly Haven, CC0).

  python3 scripts/fetch-assets.py

Necesita: numpy, Pillow y opencv-python-headless (para leer los .hdr).
"""
import io, json, os, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')
API = 'https://api.polyhaven.com/files/'

TEXTURES = {
    'asphalt': 'asphalt_02',
    'concrete': 'concrete_floor_02',
    'dirt': 'dirt_floor',
    'sand': 'aerial_beach_01',
    'mud': 'brown_mud_02',
    'grass': 'sparse_grass',
}
SKIES = {
    'day': 'kloofendal_48d_partly_cloudy_puresky',
    'sunset': 'belfast_sunset_puresky',
    'night': 'kloppenheim_02_puresky',
}


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'chasis-asset-fetch'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def files(asset):
    return json.loads(get(API + asset))


def textures():
    for name, asset in TEXTURES.items():
        f = files(asset)
        for kind, key, size, q in (('diff', 'Diffuse', 1024, 86), ('nor', 'nor_gl', 512, 90)):
            im = Image.open(io.BytesIO(get(f[key]['1k']['jpg']['url']))).convert('RGB')
            im = im.resize((size, size), Image.LANCZOS)
            im.save(os.path.join(ROOT, 'textures', f'{name}_{kind}.jpg'), quality=q, optimize=True)
        print('textura', name, '←', asset)


def aces(x):
    a, b, c, d, e = 2.51, 0.03, 2.43, 0.59, 0.14
    return np.clip((x * (a * x + b)) / (x * (c * x + d) + e), 0, 1)


def skies():
    import cv2
    info = {}
    for name, asset in SKIES.items():
        f = files(asset)['hdri']
        # Iluminación/reflejos: HDR 1k → PNG con codificación logarítmica
        tmp1 = os.path.join(ROOT, 'sky', '_env.hdr')
        with open(tmp1, 'wb') as fh:
            fh.write(get(f['1k']['hdr']['url']))
        env = cv2.imread(tmp1, cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)[:, :, ::-1].astype(np.float32)
        os.unlink(tmp1)
        vmax = float(env.max())
        enc = np.clip(np.round(np.log2(1 + np.maximum(env, 0)) / np.log2(1 + vmax) * 255), 0, 255).astype(np.uint8)
        Image.fromarray(enc).save(os.path.join(ROOT, 'sky', f'{name}-env.png'), optimize=True)
        # Fondo en alta resolución: HDR 4k (día) o 2k → JPG ya con tono aplicado
        res = '4k' if name == 'day' else '2k'
        tmp = os.path.join(ROOT, 'sky', '_tmp.hdr')
        with open(tmp, 'wb') as fh:
            fh.write(get(f[res]['hdr']['url']))
        im = cv2.imread(tmp, cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)[:, :, ::-1].astype(np.float32)
        os.unlink(tmp)
        lum = im.mean(axis=2)
        y, x = np.unravel_index(np.argmax(cv2.GaussianBlur(lum, (31, 31), 0)), lum.shape)
        h, w = lum.shape
        exposure = {'day': 1.0, 'sunset': 1.1, 'night': 0.22}[name]
        ldr = aces(im * exposure)
        ldr = np.where(ldr <= 0.0031308, ldr * 12.92, 1.055 * np.power(ldr, 1 / 2.4) - 0.055)
        out = Image.fromarray((np.clip(ldr, 0, 1) * 255 + 0.5).astype(np.uint8))
        out.save(os.path.join(ROOT, 'sky', f'{name}.jpg'), quality=84, optimize=True)
        # Dirección del sol/luna (u, v de la imagen equirectangular)
        info[name] = {'u': round(x / w, 4), 'v': round(y / h, 4), 'envMax': round(vmax, 3), 'source': asset}
        print('cielo', name, '←', asset, info[name])
    with open(os.path.join(ROOT, 'sky', 'skies.json'), 'w') as fh:
        json.dump(info, fh, indent=1)


if __name__ == '__main__':
    textures()
    skies()
