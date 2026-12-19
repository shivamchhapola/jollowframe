import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from './$types';
import { BASE_DIR } from '$lib/server/paths';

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

function nodeStreamToWeb(stream: fs.ReadStream): ReadableStream<Uint8Array> {
	return new ReadableStream({
		start(controller) {
			stream.on('data', (chunk) => controller.enqueue(chunk as Uint8Array));
			stream.on('end', () => controller.close());
			stream.on('error', (err) => controller.error(err));
		},
		cancel() {
			stream.destroy();
		}
	});
}

export const GET: RequestHandler = async ({ params, request }) => {
	const relPath = params.path;
	if (!relPath) {
		return new Response('Not found', { status: 404 });
	}

	const resolvedPath = path.resolve(BASE_DIR, relPath);
	if (resolvedPath !== BASE_DIR && !resolvedPath.startsWith(BASE_DIR + path.sep)) {
		return new Response('Forbidden', { status: 403 });
	}

	// Never serve OAuth secrets, API keys, or gateway configs over HTTP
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
		if (!match || (!match[1] && !match[2])) {
			return new Response('Invalid Range', { status: 416 });
		}
		const start = match[1]
			? Number(match[1])
			: Math.max(0, totalSize - Number(match[2]));
		const end = match[1]
			? match[2]
				? Math.min(Number(match[2]), totalSize - 1)
				: totalSize - 1
			: totalSize - 1;

		if (start >= totalSize || start > end) {
			return new Response('Range Not Satisfiable', {
				status: 416,
				headers: { 'Content-Range': `bytes */${totalSize}` }
			});
		}

		const chunkSize = end - start + 1;
		return new Response(nodeStreamToWeb(fs.createReadStream(resolvedPath, { start, end })), {
			status: 206,
			headers: {
				'Content-Type': contentType,
				'Content-Range': `bytes ${start}-${end}/${totalSize}`,
				'Accept-Ranges': 'bytes',
				'Content-Length': String(chunkSize)
			}
		});
	}

	return new Response(nodeStreamToWeb(fs.createReadStream(resolvedPath)), {
		status: 200,
		headers: {
			'Content-Type': contentType,
			'Accept-Ranges': 'bytes',
			'Content-Length': String(totalSize)
		}
	});
};
