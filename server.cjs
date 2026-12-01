const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, 'public');
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/tasks.js': ['tasks.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/presentation.html': ['presentation.html', 'text/html; charset=utf-8'],
};
const port = Number(process.env.PORT || 3000);
const basePath = (process.env.BASE_PATH || '').replace(/\/$/, '');

http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (basePath && pathname === basePath) {
    response.writeHead(308, { Location: `${basePath}/` }).end();
    return;
  }
  const localPath = basePath && pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname;
  if (basePath && !pathname.startsWith(`${basePath}/`)) {
    response.writeHead(404).end('Not found');
    return;
  }
  const file = files[localPath];
  if (request.method !== 'GET' || !file) {
    response.writeHead(404).end('Not found');
    return;
  }
  fs.readFile(path.join(publicDir, file[0]), (error, data) => {
    if (error) {
      response.writeHead(500).end('Unable to load page');
      return;
    }
    response.writeHead(200, { 'Content-Type': file[1], 'X-Content-Type-Options': 'nosniff' });
    response.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log(`Listening on http://127.0.0.1:${port}`));
