import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from './$types';

const BASE_DIR = path.resolve(process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..'));

const MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

export const GET: RequestHandler = async ({ params, request }) => {
  const relPath = params.path;
  if (!relPath) {
    return new Response('Not found', { status: 404 });
  }

  const resolvedPath = path.resolve(BASE_DIR, relPath);
  if (resolvedPath !== BASE_DIR && !resolvedPath.startsWith(BASE_DIR + path.sep)) {
    return new Response('Forbidden', { status: 403 });
  }

  // Never serve OAuth secrets or tokens over HTTP
  const normalizedRel = path.relative(BASE_DIR, resolvedPath).replace(/\\/g, '/').toLowerCase();
  if (normalizedRel.startsWith('global/auth/') || /^channels\/[^/]+\/auth\//.test(normalizedRel)) {
    return new Response('Forbidden', { status: 403 });
  }

  const stat = await fsp.stat(resolvedPath).catch(() => null);
  if (!stat || !stat.isFile()) {
    return new Response('Not found', { status: 404 });
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const totalSize = stat.size;
  const range = request.headers.get('range');

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      return new Response('Invalid Range', { status: 416 });
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
    if (start >= totalSize || start > end) {
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${totalSize}` }
      });
    }

    const chunkSize = end - start + 1;
    const stream = fs.createReadStream(resolvedPath, { start, end });
    const webStream = new ReadableStream({
      start(controller) {
        stream.on('data', (chunk) => controller.enqueue(chunk));
        stream.on('end', () => controller.close());
        stream.on('error', (err) => controller.error(err));
      },
      cancel() {
        stream.destroy();
      }
    });

    return new Response(webStream, {
      status: 206,
      headers: {
        'Content-Type': contentType,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize)
      }
    });
  }

  const stream = fs.createReadStream(resolvedPath);
  const webStream = new ReadableStream({
    start(controller) {
      stream.on('data', (chunk) => controller.enqueue(chunk));
      stream.on('end', () => controller.close());
      stream.on('error', (err) => controller.error(err));
    },
    cancel() {
      stream.destroy();
    }
  });

  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(totalSize)
    }
  });
};
