import express from 'express';
import path from 'path';

// Where the app lives, on GitHub Pages and here: keep equal to `base` in vite.config.ts.
const BASE_PATH = '/MTG-RGB-HD/';
const PORT = Number(process.env.PORT) || 3000;
// Loopback unless asked otherwise. This used to listen on every interface with a blanket
// `Access-Control-Allow-Origin: *`, so while `npm run dev` was running, any web page open in the
// browser — and any device on the local network — could read the files Vite serves from the
// project root (checked: `/CLAUDE.md`, `/server.ts`). Vite restricts cross-origin reads of its dev
// server on purpose; the `cors()` middleware undid that, and the app never needed it: pages and
// assets are same-origin, and the imagery's CORS headers are EUMETSAT's, not ours.
// `HOST=0.0.0.0 npm run dev` still opens it up, e.g. to test from a phone. Every device on the
// network can then read the project's files, except those `server.fs.deny` lists in vite.config.ts.
const HOST = process.env.HOST ?? '127.0.0.1';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // `npm run build` replaces NODE_ENV by "production" in the bundle, so the built server always
  // serves dist/ and never loads Vite, which is a development dependency.
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.get('/', (_req, res) => {
      res.redirect(BASE_PATH);
    });
    // No fallback to index.html: the app has no client-side routes, and answering a missing script
    // with HTML is what hid a build whose every asset was being requested under the wrong path.
    app.use(BASE_PATH, express.static(distPath));
  }

  const server = app.listen(PORT, HOST);

  // Success is reported from the 'listening' event, not from `listen`'s callback: Express 5 runs
  // that callback whether or not the bind succeeded, so the previous shape announced
  // "Server running on http://localhost:3000" and then, on the next line, that the port was
  // already taken. Raw `net`/`http` servers do not behave this way, which is what makes it easy
  // to write and hard to notice.
  server.on('listening', () => {
    const where = HOST === '127.0.0.1' || HOST === 'localhost' ? 'localhost' : HOST;
    console.log(`Server running on http://${where}:${PORT}${BASE_PATH}`);
  });

  // `listen` reports its failures on the server object rather than by throwing: without a handler
  // here an EADDRINUSE surfaces as an unhandled 'error' event, which Node turns into a raw stack
  // trace with no mention of the port — the single most likely thing to go wrong when starting
  // this, and the one worth naming out loud.
  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the process holding it, or free the port, then try again.`);
    } else if (error.code === 'EACCES') {
      console.error(`Not allowed to bind port ${PORT}.`);
    } else {
      console.error('The server could not start:', error);
    }
    process.exit(1);
  });

  return server;
}

// Without this, a rejection here (Vite failing to build its dev server, a missing dist/) became an
// unhandled rejection: the process still died, but on a stack trace rather than on a sentence, and
// with an exit code that depended on the Node version rather than on us.
startServer().catch((error) => {
  console.error('The server could not start:', error);
  process.exit(1);
});
