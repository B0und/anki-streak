import { createServer } from '@msw/serve';
import { http, HttpResponse } from 'msw/http';

const [mode, directory, ...extra] = process.argv.slice(2);
let handlers: Parameters<typeof createServer>;
if (mode === 'friends' && !directory) {
  const { friendsHandlers } = await import('./friends.ts');
  handlers = friendsHandlers();
} else if ((mode === 'good' || mode === 'corrupt') && directory && !extra.length) {
  const { otaHandlers } = await import('./ota.ts');
  handlers = otaHandlers(directory, mode);
} else {
  throw new Error('Usage: bun .maestro/msw/serve.ts friends | good|corrupt DIR');
}

const port = mode === 'friends' ? 8787 : 9443;
const server = createServer(
  http.get('/__msw/ready', () => HttpResponse.json({ mode, pid: process.pid })),
  ...handlers,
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
