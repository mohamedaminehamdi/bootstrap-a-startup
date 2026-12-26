// The pages site: published test pages, owner stats and the report, on its own origin. Owner: server builder.
// One JS bundle with the CSS inlined into index.html (about 3 requests per page: html, js, one RPC). Never loads key code.
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT;

/** Moves the emitted CSS into a <style> tag in index.html and drops the .css file. */
function inlineCss(): Plugin {
  return {
    name: 'inline-css',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        for (const [name, chunk] of Object.entries(ctx.bundle ?? {})) {
          if (chunk.type !== 'asset' || !name.endsWith('.css')) continue;
          const tag = new RegExp(`<link[^>]*href="[^"]*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`);
          html = html.replace(tag, () => `<style>${String(chunk.source)}</style>`);
          delete ctx.bundle![name];
        }
        return html;
      },
    },
  };
}

/** Build only: a strict CSP meta tag. Only our own script, the inlined <style>, and RPCs to ourselves and the Data API.
 *  frame-ancestors cannot be set from a meta tag: the host must send it as a header (BUILD_LOG). */
function csp(dataApiUrl: string): Plugin {
  const api = dataApiUrl ? ` ${new URL(dataApiUrl).origin}` : '';
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'unsafe-inline'", // the CSS is inlined into index.html by inlineCss()
    `connect-src 'self'${api}`,
    "img-src 'self'",
    "font-src 'self'", // the studio's two fonts, bundled from node_modules (site.css)
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  };
}

/** Every route is the same index.html. Copies make /stats/, /admin/ and /privacy/ work on any static host, and 404.html catches
 *  /p/<slug>/ where the host serves it for unknown paths. Prefer a host rewrite /p/* -> /index.html (200) when available. */
function routeCopies(): Plugin {
  return {
    name: 'route-copies',
    apply: 'build',
    writeBundle(opts) {
      const out = opts.dir!;
      for (const to of ['404.html', 'stats/index.html', 'admin/index.html', 'privacy/index.html']) {
        mkdirSync(path.dirname(path.join(out, to)), { recursive: true });
        copyFileSync(path.join(out, 'index.html'), path.join(out, to));
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  root,
  envDir: path.resolve(root, '..'),
  publicDir: false,
  plugins: [inlineCss(), csp(loadEnv(mode, path.resolve(root, '..'), 'VITE_').VITE_DATA_API_URL ?? process.env.VITE_DATA_API_URL ?? ''), routeCopies()],
  server: { fs: { allow: [path.resolve(root, '..')] } },
  build: {
    outDir: path.resolve(root, '..', port ? `dist-${port}` : 'dist', 'pages'),
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 0,
    rolldownOptions: {
      // templates/ starts with 'use client' for Next; meaningless here.
      onwarn(w, warn) {
        if (w.code !== 'MODULE_LEVEL_DIRECTIVE') warn(w);
      },
    },
  },
}));
