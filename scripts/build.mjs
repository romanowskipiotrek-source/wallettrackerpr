// Builds the app into dist/:
//   - compiles src/app.jsx and bundles the libraries into one minified, hashed JS file
//   - generates only the Tailwind CSS the app actually uses
//   - writes dist/index.html pointing at both
import { build, transform } from 'esbuild';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const assets = path.join(dist, 'assets');
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;

await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(assets, { recursive: true });

// 1. JavaScript
const js = await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  minify: true,
  sourcemap: 'linked',
  format: 'iife',
  target: ['es2020'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  define: { 'process.env.NODE_ENV': '"production"' },
  outdir: assets,
  entryNames: 'app-[hash]',
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
});
const jsFile = Object.keys(js.metafile.outputs).find((f) => f.endsWith('.js'));
const jsName = path.basename(jsFile);

// 2. CSS (Tailwind, only the classes found in index.html and src/)
const tailwindConfig = (await import(path.join(root, 'tailwind.config.cjs'))).default;
const cssSource = await fs.readFile(path.join(root, 'src/tailwind.css'), 'utf8');
const generated = await postcss([tailwindcss(tailwindConfig)]).process(cssSource, { from: path.join(root, 'src/tailwind.css') });
const css = (await transform(generated.css, { loader: 'css', minify: true })).code;
const cssName = `styles-${createHash('sha256').update(css).digest('hex').slice(0, 8)}.css`;
await fs.writeFile(path.join(assets, cssName), css);

// 3. HTML
let html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
if (!html.includes('<!-- BUILD:CSS -->') || !html.includes('<!-- BUILD:JS -->')) {
  throw new Error('index.html is missing the <!-- BUILD:CSS --> or <!-- BUILD:JS --> marker');
}
html = html
  .replace('<!-- BUILD:CSS -->', `<link rel="stylesheet" href="assets/${cssName}">`)
  .replace('<!-- BUILD:JS -->', `<script src="assets/${jsName}"></script>`);
await fs.writeFile(path.join(dist, 'index.html'), html);

const jsSize = (await fs.stat(path.join(assets, jsName))).size;
console.log(`✔ Built dist/  ·  ${jsName} ${kb(jsSize)}  ·  ${cssName} ${kb(css.length)}`);
