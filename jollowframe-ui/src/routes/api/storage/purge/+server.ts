import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { CHANNELS_DIR, getDirStats, isValidId, resolveSafeChild } from '$lib/server/paths';
import { walkProjectMedia, type StorageCategory } from '$lib/server/storage';

interface PurgeTarget {
	channelId: string;
	projectId: string;
}

async function removeEmptyDirs(dir: string, stopAt: string) {
	const resolvedDir = path.resolve(dir);
	const resolvedStop = path.resolve(stopAt);
	if (resolvedDir === resolvedStop || !resolvedDir.startsWith(resolvedStop + path.sep)) return;
	const entries = await fs.readdir(resolvedDir).catch(() => null);
	if (!entries || entries.length > 0) return;
	await fs.rmdir(resolvedDir).catch(() => null);
	await removeEmptyDirs(path.dirname(resolvedDir), resolvedStop);
}

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json().catch(() => null);
		const rawTargets: PurgeTarget[] = Array.isArray(body?.targets) ? body.targets : [];
		const rawExtras: Array<{ channelId: string; folder: string }> = Array.isArray(body?.channelExtras)
			? body.channelExtras
			: [];
		const allowUnpublished = Boolean(body?.allowUnpublished);

		const cats: Record<StorageCategory, boolean> = {
			video: body?.categories?.video !== false,
			audio: body?.categories?.audio !== false,
			review: body?.categories?.review !== false,
			images: Boolean(body?.categories?.images),
			thumbnails: Boolean(body?.categories?.thumbnails)
		};

		if (!(Object.keys(cats) as StorageCategory[]).some((k) => cats[k])) {
			return json({ ok: false, error: 'Select at least one file category to purge.' }, { status: 400 });
		}

		if (rawTargets.length === 0 && rawExtras.length === 0) {
			return json({ ok: false, error: 'No projects or folders selected.' }, { status: 400 });
		}

		let deletedFiles = 0;
		let freedBytes = 0;
		const skipped: Array<{ id: string; reason: string }> = [];

		for (const target of rawTargets.slice(0, 100)) {
			if (!isValidId(target?.channelId) || !isValidId(target?.projectId)) {
				skipped.push({ id: `${target?.channelId}/${target?.projectId}`, reason: 'Invalid ID' });
				continue;
			}

			const projectPath = resolveSafeChild(CHANNELS_DIR, target.channelId, 'projects', target.projectId);
			if (!projectPath) {
				skipped.push({ id: `${target.channelId}/${target.projectId}`, reason: 'Invalid path' });
				continue;
			}

			const manifest = await fs.readJson(path.join(projectPath, 'video.json')).catch(() => null);
			if (!manifest) {
				skipped.push({ id: `${target.channelId}/${target.projectId}`, reason: 'Manifest missing' });
				continue;
			}

			if (manifest.status !== 'published' && !allowUnpublished) {
				skipped.push({
					id: `${target.channelId}/${target.projectId}`,
					reason: `Protected status (${manifest.status || 'draft'})`
				});
				continue;
			}

			const { files } = await walkProjectMedia(projectPath);
			const touchedDirs = new Set<string>();
			for (const f of files) {
				if (!cats[f.category]) continue;
				const resolved = path.resolve(f.absPath);
				if (!resolved.startsWith(projectPath + path.sep)) continue;
				await fs.remove(resolved);
				deletedFiles += 1;
				freedBytes += f.size;
				touchedDirs.add(path.dirname(resolved));
			}

			// Prune empty dirs deepest-first once per parent folder
			const sortedDirs = [...touchedDirs].sort((a, b) => b.length - a.length);
			for (const dir of sortedDirs) {
				await removeEmptyDirs(dir, projectPath);
			}
		}

		for (const extra of rawExtras.slice(0, 20)) {
			if (!isValidId(extra?.channelId) || (extra?.folder !== 'out' && extra?.folder !== 'review')) {
				continue;
			}
			const extraPath = resolveSafeChild(CHANNELS_DIR, extra.channelId, extra.folder);
			if (!extraPath || !(await fs.pathExists(extraPath))) continue;

			const stats = await getDirStats(extraPath, new Set());
			deletedFiles += stats.files;
			freedBytes += stats.bytes;
			await fs.remove(extraPath);
		}

		return json({ ok: true, deletedFiles, freedBytes, skipped });
	} catch (err) {
		console.error('Error purging storage:', err);
		return json({ ok: false, error: 'Failed to purge selected files.' }, { status: 500 });
	}
};
