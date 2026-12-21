import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'crypto';
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { version } = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string };

/**
 * GitHub Pages cannot send headers, so the policy travels in the page. Any new host the app loads
 * images or data from must be added here, or the browser blocks it on the live site only: the dev
 * server goes without a policy, because Vite injects inline scripts there.
 *
 * `'unsafe-inline'` covers styles only: React's `style` props, Leaflet and the tile filter `<style>`
 * block need it. `frame-ancestors` is missing because browsers ignore it in a meta tag.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://view.eumetsat.int",
  "connect-src 'self' https://view.eumetsat.int",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const contentSecurityPolicy = (): Plugin => ({
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
      injectTo: 'head-prepend',
    },
  ],
});

/**
 * Writes dist/sw.js from src/serviceWorker.js, with the files to keep and a version drawn from
 * their contents. The borders and departments stay out: 2 MB most visitors never ask for.
 */
const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  writeBundle: ({ dir }) => {
    const dist = dir ?? path.resolve(__dirname, 'dist');
    const files = [
      ...readdirSync(path.join(dist, 'assets')).map((name) => `assets/${name}`).sort(),
      'data/cities.json', 'favicon.svg', 'favicon-48.png', 'icon-192.png', 'site.webmanifest',
    ];
    const source = readFileSync(path.resolve(__dirname, 'src/serviceWorker.js'), 'utf8');
    const hash = createHash('sha256').update(source);
    for (const file of ['index.html', ...files]) hash.update(file).update(readFileSync(path.join(dist, file)));
    // './' is the page itself, as visitors ask for it.
    const list = JSON.stringify(['./', ...files]);
    writeFileSync(path.join(dist, 'sw.js'), source
      .replace("'__VERSION__'", () => JSON.stringify(hash.digest('hex').slice(0, 12)))
      .replace("['__FILES__']", () => list));
  },
});

export default defineConfig(() => {
  return {
    base: '/MTG-RGB-HD/',
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [react(), tailwindcss(), contentSecurityPolicy(), serviceWorker()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // The dev server answers with any file of the project root, and the Markdown files there include
      // private notes that git ignores. This list replaces Vite's default one instead of adding to
      // it: everything before '*.md' is that default, and dropping it exposes .git and .env.
      fs: {
        deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '*.md'],
      },
    },
  };
});
