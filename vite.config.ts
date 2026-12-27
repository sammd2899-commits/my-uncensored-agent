import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';
import {handleWebSearchAction, type WebSearchRequestBody} from './netlify/functions/web-search';

const SERVER_ONLY_SEARCH_KEYS = [
  'TAVILY_API_KEY',
  'SERPER_API_KEY',
  'GITHUB_TOKEN',
  'JINA_API_KEY',
] as const;

function attachWebSearchMiddleware(
  middlewares: { use: (route: string, fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }
): void {
  middlewares.use('/api/web-search', (req, res, next) => {
    const reqUrl = req.url || '/';
    if (reqUrl !== '/' && reqUrl !== '' && !reqUrl.startsWith('/?')) {
      next();
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (req.method === 'GET') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          ok: true,
          hasTavily: Boolean((process.env.TAVILY_API_KEY || '').trim()),
          hasGithub: Boolean((process.env.GITHUB_TOKEN || '').trim()),
        })
      );
      return;
    }

    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ok: false, action: 'unknown', error: 'Method not allowed. Use GET or POST.'}));
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > 65536) {
        aborted = true;
        res.statusCode = 413;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ok: false, action: 'unknown', error: 'Request payload too large.'}));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      let parsed: WebSearchRequestBody = {};
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw) {
        try {
          parsed = JSON.parse(raw) as WebSearchRequestBody;
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ok: false, action: 'unknown', error: 'Invalid JSON request body.'}));
          return;
        }
      }

      void handleWebSearchAction(parsed)
        .then((result) => {
          res.statusCode = result.status;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(result.body));
        })
        .catch(() => {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ok: false, action: 'unknown', error: 'Web search failed.'}));
        });
    });
  });
}

function webSearchDevMiddlewarePlugin(): Plugin {
  return {
    name: 'lumina-web-search-proxy',
    configureServer(server) {
      attachWebSearchMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachWebSearchMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const key of SERVER_ONLY_SEARCH_KEYS) {
    if (!process.env[key] && env[key]) {
      process.env[key] = env[key];
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      webSearchDevMiddlewarePlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
