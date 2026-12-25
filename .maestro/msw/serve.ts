import { createServer } from '@msw/serve';
import { http, HttpResponse } from 'msw/http';
import { otaHandlers } from './ota';

const [mode, directory, ...extra] = process.argv.slice(2);
if ((mode !== 'good' && mode !== 'corrupt' && mode !== 'apk') || !directory || extra.length) {
  throw new Error('Usage: bun .maestro/msw/serve.ts good|corrupt|apk DIR');
}

const port = 9443;
const server = createServer(
  http.get('/__e2e/ready', () => HttpResponse.json({ pid: process.pid })),
  ...otaHandlers(directory, mode),
);
server.on('error', error => {
  process.stderr.write(`MSW ${mode} on 127.0.0.1:${port}: ${error.message}\n`);
  process.exit(1);
});
server.listen(port, '127.0.0.1');
function shutdown() {
  server.close(() => process.exit(0));
  server.closeAllConnections();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
