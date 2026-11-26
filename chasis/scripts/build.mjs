// Empaqueta el juego en www/.
//   npm run build   → www/
//   npm run dev     → build + servidor local en http://localhost:5175
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const out = `${root}www`;
const serve = process.argv.includes('--serve');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(`${root}public`, out, { recursive: true });

const options = {
  entryPoints: { game: `${root}src/main.js`, ...(serve || process.env.DEVTOOLS ? { viewer: `${root}src/viewer.js`, audiotest: `${root}src/audiotest.js` } : {}) },
  bundle: true,
  format: 'esm',
  target: ['es2020', 'chrome90', 'safari15'],
  outdir: out,
  minify: !serve,
  sourcemap: serve,
  legalComments: 'none',
};

if (serve) {
  const ctx = await context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: out, port: 5175 });
  console.log(`Juego en http://localhost:${port}`);
} else {
  await build(options);
  console.log('Compilado en www/');
}
