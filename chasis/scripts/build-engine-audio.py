"""Prepara los sonidos de motor a partir de grabaciones reales.

Para cada grabación se mide la frecuencia de las armónicas del motor a lo largo
del tiempo (lo que da las RPM reales en cada instante) y se exporta:
  public/audio/<carro>.mp3   todos los tramos útiles uno detrás de otro
  public/audio/<carro>.json  dónde empieza cada tramo y sus RPM cada 10 ms

El juego usa eso para síntesis granular: en cada momento toma fragmentos
cortos de la grabación que estén a las RPM que tiene el motor del juego.

Uso (necesita ffmpeg, numpy y scipy):
  python3 scripts/build-engine-audio.py <carpeta con las grabaciones>
"""
import json, os, subprocess, sys, tempfile, wave
import numpy as np

HOP = 0.01  # resolución de la curva de RPM (s)

CARS = {
    'eleanor': {
        'files': {
            'start': 'encendido_del_Mustang_Eleanor.mp3',
            'accel': 'Mustang_Eleanor_aceleracion_en_carretera.mp3',
        },
        # tipo, archivo, t0, t1, método, banda, multiplicador → rpm
        # V8 cruzado: armónicas cada media orden (rpm/120 Hz)
        'segments': [
            ('start', 'start', 0.45, 3.60, None, None, None),
            ('idle', 'start', 4.00, 11.50, 'comb', (10.0, 13.5), 120),
            ('on', 'accel', 0.75, 5.60, 'comb', (22.0, 37.0), 120),
            ('on', 'accel', 5.78, 9.40, 'comb', (22.0, 37.0), 120),
            ('off', 'accel', 9.70, 14.90, 'comb', (15.0, 22.0), 120),
        ],
    },
    'huracan': {
        'files': {
            'start': 'sonido_de_encendido_para_el_contorno_y_aceleraciones_en_neutro.m4a',
            'accel': 'aceleracion_para_el_contorno.mp3',
        },
        # V10: armónicas cada orden (rpm/60 Hz); la 5.ª (encendido) es la más fuerte
        'segments': [
            ('start', 'start', 1.90, 4.70, None, None, None),
            ('idle', 'start', 4.70, 11.40, 'comb', (30.0, 37.0), 60),
            ('on', 'start', 13.40, 13.90, 'line', (120.0, 360.0), 12),
            ('off', 'start', 17.40, 18.90, 'line', (90.0, 360.0), 12),
            ('on', 'accel', 1.60, 6.40, 'comb', (38.0, 70.0), 60),
            ('on', 'accel', 9.45, 12.70, 'comb', (44.0, 75.0), 60),
            ('off', 'accel', 6.65, 9.20, 'comb', (40.0, 72.0), 60),
            ('off', 'accel', 13.05, 16.60, 'comb', (40.0, 75.0), 60),
        ],
    },
}

SR = 44100


def decode(path):
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        out = tmp.name
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path, '-ac', '1', '-ar', str(SR),
                    '-af', 'highpass=f=22', out], check=True)
    with wave.open(out) as w:
        data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    os.unlink(out)
    return data


def dp_path(S, maxj, pen):
    n, m = S.shape
    cost = S[0].copy()
    back = np.zeros((n, m), int)
    idx = np.arange(m)
    for t in range(1, n):
        best = np.full(m, -1e9)
        arg = np.zeros(m, int)
        for d in range(-maxj, maxj + 1):
            sh = np.roll(cost, d) - pen * abs(d)
            if d > 0:
                sh[:d] = -1e9
            elif d < 0:
                sh[d:] = -1e9
            b = sh > best
            best[b] = sh[b]
            arg[b] = (idx - d)[b]
        cost = best + S[t]
        back[t] = arg
    path = np.zeros(n, int)
    path[-1] = np.argmax(cost)
    for t in range(n - 1, 0, -1):
        path[t - 1] = back[t, path[t]]
    return path


def frames(x, t0, t1, win):
    W = int(win * SR)
    N = 1 << int(np.ceil(np.log2(W * 4)))
    out = []
    for c in np.arange(t0, t1, HOP):
        i = int(c * SR) - W // 2
        i = min(max(i, 0), len(x) - W)
        out.append(np.abs(np.fft.rfft(x[i:i + W] * np.hanning(W), N)))
    return np.array(out), np.fft.rfftfreq(N, 1 / SR)


def track_comb(x, t0, t1, band, flo=40, fhi=1000):
    spec, freqs = frames(x, t0, t1, 0.16)
    cands = band[0] * 2 ** (np.arange(0, np.log2(band[1] / band[0]) * 1200, 3) / 1200)
    k = max(3, int(30 / (freqs[1])))
    ker = np.ones(k) / k
    S = []
    for sp in spec:
        l = np.log(sp + 1e-7)
        w = l - np.convolve(l, ker, mode='same')
        sal = np.empty(len(cands))
        for j, c in enumerate(cands):
            hs = np.arange(np.ceil(flo / c), np.floor(fhi / c) + 1) * c
            sal[j] = np.interp(hs, freqs, w).mean() - np.interp(hs + c / 2, freqs, w).mean()
        S.append(sal)
    path = dp_path(np.array(S), int(1200 * np.log2(1.03) / 3), 0.01)
    return cands[path]


def track_line(x, t0, t1, band):
    spec, freqs = frames(x, t0, t1, 0.08)
    cands = band[0] * 2 ** (np.arange(0, np.log2(band[1] / band[0]) * 1200, 5) / 1200)
    S = np.log(np.array([np.interp(cands, freqs, sp) for sp in spec]) + 1e-7)
    S -= S.mean(axis=1, keepdims=True)
    path = dp_path(S, int(1200 * np.log2(1.08) / 5), 0.03)
    return cands[path]


def smooth(v, n=7):
    if len(v) < n:
        return v
    pad = np.pad(v, (n // 2, n // 2), mode='edge')
    return np.convolve(pad, np.ones(n) / n, mode='valid')


def rms_curve(seg):
    W = int(0.06 * SR)
    out = []
    for c in np.arange(0, len(seg) / SR, HOP):
        i = max(0, int(c * SR) - W // 2)
        out.append(float(np.sqrt(np.mean(seg[i:i + W] ** 2) + 1e-12)))
    return smooth(np.array(out), 9)


def build(car, src_dir, out_dir):
    cfg = CARS[car]
    audio = {k: decode(os.path.join(src_dir, v)) for k, v in cfg['files'].items()}
    gap = np.zeros(int(0.25 * SR), np.float32)
    parts, meta, cursor = [], [], 0.0
    peak = 0.0
    for kind, src, t0, t1, method, band, mult in cfg['segments']:
        x = audio[src]
        seg = x[int(t0 * SR):int(t1 * SR)].copy()
        fade = int(0.01 * SR)
        seg[:fade] *= np.linspace(0, 1, fade)
        seg[-fade:] *= np.linspace(1, 0, fade)
        entry = {'kind': kind, 't0': round(cursor, 4), 'dur': round(len(seg) / SR, 4)}
        if method:
            f = track_comb(x, t0, t1, band) if method == 'comb' else track_line(x, t0, t1, band)
            rpm = smooth(f * mult, 9)
            entry['rpm'] = [int(round(r)) for r in rpm]
            entry['rms'] = [round(float(r), 5) for r in rms_curve(seg)][:len(rpm)]
            print(f'{car:8s} {kind:5s} {t0:5.2f}-{t1:5.2f}s  rpm {rpm.min():6.0f} → {rpm.max():6.0f}')
        else:
            print(f'{car:8s} {kind:5s} {t0:5.2f}-{t1:5.2f}s')
        peak = max(peak, float(np.abs(seg).max()))
        parts += [seg, gap]
        meta.append(entry)
        cursor += (len(seg) + len(gap)) / SR
    data = np.concatenate(parts) * (0.89 / peak)
    for m in meta:
        if 'rms' in m:
            m['rms'] = [round(r * 0.89 / peak, 5) for r in m['rms']]
    wav = os.path.join(out_dir, f'{car}.wav')
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(data, -1, 1) * 32767).astype(np.int16).tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '128k',
                    os.path.join(out_dir, f'{car}.mp3')], check=True)
    os.unlink(wav)
    with open(os.path.join(out_dir, f'{car}.json'), 'w') as fh:
        json.dump({'hop': HOP, 'segments': meta}, fh, separators=(',', ':'))


if __name__ == '__main__':
    src = sys.argv[1] if len(sys.argv) > 1 else '.'
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'audio')
    os.makedirs(out, exist_ok=True)
    for name in CARS:
        build(name, src, out)
