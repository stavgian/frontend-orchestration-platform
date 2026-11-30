// Dev server for one MFE: serves its built `dist/` folder. Used by each MFE's `npm run serve`.
//   node ../../scripts/serve-mfe.mjs <port>   (run from the MFE folder, after its build)
// Listens on localhost only and never serves files outside `dist/`.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const port = Number(process.argv[2]);
if (!port) {
  console.error('Usage: serve-mfe.mjs <port>');
  process.exit(1);
}
const root = resolve('dist');
const mime = { '.js': 'application/javascript', '.map': 'application/json' };

createServer(async (req, res) => {
  const filePath = resolve(root, `.${req.url?.split('?')[0] || '/'}`);
  // `/` resolves to the folder itself: let it fall through to a 404 instead of a 403.
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': mime[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving ${root} at http://localhost:${port}/`);
});
