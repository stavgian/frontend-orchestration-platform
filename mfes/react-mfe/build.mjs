import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';
import { resolve } from 'node:path';

const root = resolve(new URL('.', import.meta.url).pathname);
const entry = resolve(root, 'src/index.tsx');
const outfile = resolve(root, 'dist/react-mfe.js');

export async function buildBundle() {
  await esbuild({
    entryPoints: [entry],
    outfile,
    bundle: true,
    minify: true,
    sourcemap: true,
    format: 'iife',
    target: ['es2020'],
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    external: [],
  });

  console.log(`Built ${outfile}`);
}

// Allow direct execution
// Compare real file URLs: plain `file://` + argv[1] misses paths with spaces, symlinks and Windows.
if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await buildBundle();
}
