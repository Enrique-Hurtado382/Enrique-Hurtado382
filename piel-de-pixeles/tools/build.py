#!/usr/bin/env python3
"""Empaqueta los dos packs en dist/PielDePixeles.mcaddon (un zip)."""
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKS = os.path.join(ROOT, 'packs')
OUT = os.path.join(ROOT, 'dist', 'PielDePixeles.mcaddon')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
count = 0
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for pack in sorted(os.listdir(PACKS)):
        base = os.path.join(PACKS, pack)
        for folder, _, files in os.walk(base):
            for name in sorted(files):
                path = os.path.join(folder, name)
                z.write(path, os.path.relpath(path, PACKS).replace(os.sep, '/'))
                count += 1
print(f'{OUT} ({count} archivos, {os.path.getsize(OUT) // 1024} KB)')
