import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'fs-extra';
import type { AssetCandidate, AssetProviderId } from '../types';

export function sha256Short(input: string): string {
	return crypto.createHash('sha256').update(input).digest('hex').slice(0, 16);
}

export class AssetCache {
	readonly rootDir: string;
	readonly queryDir: string;
	readonly mediaDir: string;

	constructor(rootDir: string) {
		this.rootDir = rootDir;
		this.queryDir = path.join(rootDir, 'queries');
		this.mediaDir = path.join(rootDir, 'media');
	}

	async ensureDirs(): Promise<void> {
		await fs.ensureDir(this.queryDir);
		await fs.ensureDir(this.mediaDir);
	}

	private queryFile(provider: AssetProviderId, query: string): string {
		const key = sha256Short(`${provider}::${query.trim().toLowerCase()}`);
		return path.join(this.queryDir, `${provider}-${key}.json`);
	}

	async getCachedSearch(
		provider: AssetProviderId,
		query: string,
		maxAgeMs = 7 * 24 * 60 * 60 * 1000,
	): Promise<AssetCandidate[] | null> {
		const file = this.queryFile(provider, query);
		if (!(await fs.pathExists(file))) return null;
		try {
			const data = (await fs.readJson(file)) as {
				savedAt: string;
				candidates: AssetCandidate[];
			};
			const age = Date.now() - Date.parse(data.savedAt || '');
			if (!Number.isFinite(age) || age > maxAgeMs) return null;
			return Array.isArray(data.candidates) ? data.candidates : null;
		} catch {
			return null;
		}
	}

	async setCachedSearch(
		provider: AssetProviderId,
		query: string,
		candidates: AssetCandidate[],
	): Promise<void> {
		await this.ensureDirs();
		const file = this.queryFile(provider, query);
		await fs.writeJson(
			file,
			{ provider, query, savedAt: new Date().toISOString(), candidates },
			{ spaces: 2 },
		);
	}

	private extFromCandidate(candidate: AssetCandidate): string {
		try {
			const pathname = new URL(candidate.downloadUrl).pathname;
			const ext = path.extname(pathname).toLowerCase();
			if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov', '.webm'].includes(ext)) {
				return ext;
			}
		} catch {
			/* ignore */
		}
		return candidate.mediaType === 'video' ? '.mp4' : '.jpg';
	}

	mediaPathFor(candidate: AssetCandidate): string {
		const key = sha256Short(`${candidate.provider}::${candidate.downloadUrl}`);
		const ext = this.extFromCandidate(candidate);
		return path.join(this.mediaDir, `${candidate.provider}-${key}${ext}`);
	}

	async downloadAndCache(
		candidate: AssetCandidate,
		opts: { timeoutMs?: number; maxBytes?: number } = {},
	): Promise<string | null> {
		await this.ensureDirs();
		const target = this.mediaPathFor(candidate);
		if (await fs.pathExists(target)) {
			const stat = await fs.stat(target).catch(() => null);
			if (stat && stat.size > 1024) {
				return target;
			}
		}

		const timeoutMs = opts.timeoutMs ?? 25_000;
		const maxBytes = opts.maxBytes ?? 40 * 1024 * 1024;
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);

		try {
			const res = await fetch(candidate.downloadUrl, {
				signal: controller.signal,
				headers: {
					'User-Agent': 'JollowframeVisualPipeline/1.0 (https://github.com/shivamchhapola/jollowframe)',
				},
			});
			if (!res.ok) return null;
			const contentLength = Number(res.headers.get('content-length') || 0);
			if (contentLength > maxBytes) return null;

			const arrayBuf = await res.arrayBuffer();
			if (arrayBuf.byteLength < 1024 || arrayBuf.byteLength > maxBytes) return null;

			const tmp = `${target}.tmp`;
			await fs.writeFile(tmp, Buffer.from(arrayBuf));
			await fs.move(tmp, target, { overwrite: true });
			return target;
		} catch {
			return null;
		} finally {
			clearTimeout(timer);
		}
	}
}
