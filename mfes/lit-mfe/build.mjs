import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';
import { resolve } from 'node:path';

const root = resolve(new URL('.', import.meta.url).pathname);
const entry = resolve(root, 'src/index.js');
const outfile = resolve(root, 'dist/lit-mfe.js');

export async function buildBundle() {
  await esbuild({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    sourcemap: true,
    minify: true,
  });

  console.log(`Built ${outfile}`);
}

// Allow running directly: `node build.mjs`
// Compare real file URLs: plain `file://` + argv[1] misses paths with spaces, symlinks and Windows.
if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await buildBundle();
}
