import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseStaticHeaders } from '../release/r06-staging-profile.mjs';
import {
  R06_CHALLENGE_PATH,
  R06_CURRENT_MONTH,
  resolveR06GatewayFixture,
} from './r06-release-fixtures.ts';

const HOST = '127.0.0.1';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};

export type R06ServerRequestLogEntry = {
  method: string;
  path: string;
  status: number;
  kind: 'static' | 'api' | 'fault' | 'notFound';
  encodedBytes: number;
  compressed: boolean;
};

export type StartedR06ReleaseServer = {
  server: http.Server;
  baseUrl: string;
  port: number;
  armChallengeNetworkDrop: () => void;
  armTodayServiceUnavailable: () => void;
  getRequestLog: () => R06ServerRequestLogEntry[];
  resetRunState: () => void;
  stop: () => Promise<void>;
};

async function readStaticFiles(outDir: string): Promise<{
  files: Map<string, { raw: Buffer; gzip: Buffer; contentType: string; cacheControl: string }>;
  securityHeaders: Record<string, string>;
}> {
  const files = new Map<string, { raw: Buffer; gzip: Buffer; contentType: string; cacheControl: string }>();
  let securityHeaders: Record<string, string> = {};

  async function walk(prefix: string) {
    const entries = await fs.readdir(path.join(outDir, prefix), { withFileTypes: true });
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(rel);
      } else if (entry.isFile()) {
        const raw = await fs.readFile(path.join(outDir, rel));
        if (rel === '_headers') {
          const parsed = parseStaticHeaders(raw.toString('utf8'));
          securityHeaders = parsed['/*'] ?? {};
          continue;
        }
        const ext = path.extname(rel).toLowerCase();
        const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
        const cacheControl = rel.startsWith('assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache';
        files.set(`/${rel}`, {
          raw,
          gzip: gzipSync(raw),
          contentType,
          cacheControl,
        });
      }
    }
  }

  await walk('');
  return { files, securityHeaders };
}

async function readBody(req: http.IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : null;
}

/**
 * Serves the exact built R06 release `dist/` static assets (with real gzip compression,
 * Cloudflare-matching immutable asset caching, and `dist/_headers` security headers)
 * alongside deterministic synthetic `/api/*` gateway endpoints on loopback so Chromium
 * exercises real HTTP caching and CDP network throttling without Playwright route hooks.
 */
export async function startR06ReleaseServer(outDir: string): Promise<StartedR06ReleaseServer> {
  const { files, securityHeaders } = await readStaticFiles(outDir);
  if (!files.has('/index.html')) {
    throw new Error(`R06 release server requires ${path.join(outDir, 'index.html')}`);
  }

  let dropNextChallenge = false;
  let failNextToday = false;
  const requestLog: R06ServerRequestLogEntry[] = [];

  const server = http.createServer(async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const parsedUrl = new URL(req.url ?? '/', `http://${HOST}`);
    const pathname = parsedUrl.pathname;
    const search = parsedUrl.search;
    const pathWithSearch = `${pathname}${search}`;
    const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''));

    try {
      if (pathname.startsWith('/api/')) {
        const body = method === 'POST' ? await readBody(req) : null;

        if (dropNextChallenge && method === 'GET' && pathname === R06_CHALLENGE_PATH) {
          dropNextChallenge = false;
          requestLog.push({
            method,
            path: pathWithSearch,
            status: 0,
            kind: 'fault',
            encodedBytes: 0,
            compressed: false,
          });
          req.socket.destroy();
          return;
        }

        if (failNextToday && method === 'GET' && pathname === `/api/months/${R06_CURRENT_MONTH}`) {
          failNextToday = false;
          const payload = Buffer.from(JSON.stringify({
            ok: false,
            error: { kind: 'upstreamError', message: 'Synthetic transient gateway outage' },
          }), 'utf8');
          res.writeHead(503, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Length': String(payload.byteLength),
          });
          res.end(payload);
          requestLog.push({
            method,
            path: pathWithSearch,
            status: 503,
            kind: 'fault',
            encodedBytes: payload.byteLength,
            compressed: false,
          });
          return;
        }

        const resolved = resolveR06GatewayFixture(method, pathname, search, body);
        if (resolved.kind === 'missing') {
          const payload = Buffer.from(JSON.stringify({
            ok: false,
            error: { kind: 'notFound', message: `No synthetic R06 fixture for ${resolved.key}` },
          }), 'utf8');
          res.writeHead(404, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Length': String(payload.byteLength),
          });
          res.end(payload);
          requestLog.push({
            method,
            path: pathWithSearch,
            status: 404,
            kind: 'notFound',
            encodedBytes: payload.byteLength,
            compressed: false,
          });
          return;
        }

        const rawJson = Buffer.from(JSON.stringify(resolved.payload), 'utf8');
        const wire = acceptsGzip ? gzipSync(rawJson) : rawJson;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Length': String(wire.byteLength),
          ...(acceptsGzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}),
        };
        res.writeHead(200, headers);
        res.end(wire);
        requestLog.push({
          method,
          path: pathWithSearch,
          status: 200,
          kind: 'api',
          encodedBytes: wire.byteLength,
          compressed: acceptsGzip,
        });
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      const targetPath = pathname === '/' ? '/index.html' : pathname;
      // Match the canonical Worker asset fallback for direct document navigation.
      // Missing scripts and styles still fail, so they cannot be mistaken for HTML.
      const asset = files.get(targetPath) ?? (req.headers['sec-fetch-mode'] === 'navigate'
        ? files.get('/index.html')
        : undefined);
      if (!asset) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        requestLog.push({
          method,
          path: pathWithSearch,
          status: 404,
          kind: 'notFound',
          encodedBytes: 9,
          compressed: false,
        });
        return;
      }

      const wire = acceptsGzip ? asset.gzip : asset.raw;
      res.writeHead(200, {
        ...securityHeaders,
        'Content-Type': asset.contentType,
        'Cache-Control': asset.cacheControl,
        'Content-Length': String(wire.byteLength),
        ...(acceptsGzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}),
      });
      res.end(method === 'HEAD' ? undefined : wire);
      requestLog.push({
        method,
        path: pathWithSearch,
        status: 200,
        kind: 'static',
        encodedBytes: wire.byteLength,
        compressed: acceptsGzip,
      });
    } catch (error) {
      const payload = Buffer.from(JSON.stringify({
        ok: false,
        error: { message: error instanceof Error ? error.message : String(error) },
      }), 'utf8');
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(payload);
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, HOST, () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not bind loopback R06 release performance server');
  }

  return {
    server,
    baseUrl: `http://${HOST}:${address.port}`,
    port: address.port,
    armChallengeNetworkDrop() {
      dropNextChallenge = true;
    },
    armTodayServiceUnavailable() {
      failNextToday = true;
    },
    getRequestLog() {
      return [...requestLog];
    },
    resetRunState() {
      dropNextChallenge = false;
      failNextToday = false;
      requestLog.length = 0;
    },
    async stop() {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()));
    },
  };
}
