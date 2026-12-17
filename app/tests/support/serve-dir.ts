import { createReadStream, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

// Test-only static server for one build directory, so the update test can stop it, rebuild into the
// same directory and serve the next build at the same origin. "/" serves index.html.
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.gif': 'image/gif',
  '.ttf': 'font/ttf', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json',
};

export interface DirServer { close(): Promise<void> }

export function serveDir(dir: string, port: number): Promise<DirServer> {
  const root = resolve(dir);
  const server: Server = createServer((request, response) => {
    let pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const path = normalize(join(root, pathname));
    if (!path.startsWith(root + sep)) { response.writeHead(403).end(); return; }
    try {
      if (!statSync(path).isFile()) throw new Error('not a file');
    } catch {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    createReadStream(path).pipe(response);
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, 'localhost', () => done({
      close: () => new Promise(closed => { server.closeAllConnections(); server.close(() => closed()); }),
    }));
  });
}
