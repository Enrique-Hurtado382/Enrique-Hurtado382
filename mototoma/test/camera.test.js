import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bitrate, CALIDADES, fpsDeseado, nombreResolucion } from '../src/camera.js';

test('nombres de resolución', () => {
  assert.equal(nombreResolucion(3840, 2160), '4K');
  assert.equal(nombreResolucion(2160, 3840), '4K');
  assert.equal(nombreResolucion(2560, 1440), '2K');
  assert.equal(nombreResolucion(1920, 1080), '1080p');
  assert.equal(nombreResolucion(1280, 720), '720p');
});

test('calidades disponibles', () => {
  assert.deepEqual(Object.keys(CALIDADES).sort(), ['1080', '1440', '2160', '720']);
  assert.equal(CALIDADES['2160'].nombre, '4K');
  assert.equal(CALIDADES['1440'].nombre, '2K');
});

test('bitrate crece con resolución y fps, con límites', () => {
  const b1080 = bitrate(1920, 1080, 30);
  const b1080x60 = bitrate(1920, 1080, 60);
  const b4k = bitrate(3840, 2160, 30);
  assert.ok(b1080 >= 10e6 && b1080 <= 14e6, `${b1080}`);
  assert.ok(b1080x60 > b1080);
  assert.ok(b4k > b1080x60);
  assert.equal(bitrate(3840, 2160, 60), 60e6);
  assert.equal(bitrate(320, 240, 15), 6e6);
});

test('fps pedidos según ajuste y toma', () => {
  const lenta = { fps: 60 };
  const normal = { fps: 30 };
  assert.equal(fpsDeseado(lenta, 'auto'), 60);
  assert.equal(fpsDeseado(normal, 'auto'), 30);
  assert.equal(fpsDeseado(normal, '60'), 60);
  assert.equal(fpsDeseado(lenta, '30'), 30);
  assert.equal(fpsDeseado(normal, undefined), 30);
});
