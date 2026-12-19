import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { CHANNELS_DIR, walkProjectMedia, type StorageCategory } from '$lib/server/storage';

interface PurgeTarget {
	channelId: string;
	projectId: string;
}

const VALID_ID = /^[a-zA-Z0-9._-]+$/;

async function removeEmptyDirs(dir: string, stopAt: string) {
	if (path.resolve(dir) === path.resolve(stopAt)) return;
	const entries = await fs.readdir(dir).catch(() => null);
	if (!entries || entries.length > 0) return;
	await fs.rmdir(dir).catch(() => null);
	await removeEmptyDirs(path.dirname(dir), stopAt);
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

		const selectedCats = (Object.keys(cats) as StorageCategory[]).filter((k) => cats[k]);
		if (selectedCats.length === 0) {
			return json({ ok: false, error: 'Select at least one file category to purge.' }, { status: 400 });
		}

		if (rawTargets.length === 0 && rawExtras.length === 0) {
			return json({ ok: false, error: 'No projects or folders selected.' }, { status: 400 });
		}

		let deletedFiles = 0;
		let freedBytes = 0;
		const skipped: Array<{ id: string; reason: string }> = [];

		for (const target of rawTargets.slice(0, 100)) {
			if (!VALID_ID.test(target?.channelId || '') || !VALID_ID.test(target?.projectId || '')) {
				skipped.push({ id: `${target?.channelId}/${target?.projectId}`, reason: 'Invalid ID' });
				continue;
			}

			const projectPath = path.resolve(CHANNELS_DIR, target.channelId, 'projects', target.projectId);
			if (!projectPath.startsWith(path.resolve(CHANNELS_DIR) + path.sep)) {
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
			for (const f of files) {
				if (!cats[f.category]) continue;
				const resolved = path.resolve(f.absPath);
				if (!resolved.startsWith(projectPath + path.sep)) continue;
				await fs.remove(resolved);
				deletedFiles += 1;
				freedBytes += f.size;
				await removeEmptyDirs(path.dirname(resolved), projectPath);
			}
		}

		for (const extra of rawExtras.slice(0, 20)) {
			if (
				!VALID_ID.test(extra?.channelId || '') ||
				(extra?.folder !== 'out' && extra?.folder !== 'review')
			) {
				continue;
			}
			const extraPath = path.resolve(CHANNELS_DIR, extra.channelId, extra.folder);
			if (!extraPath.startsWith(path.resolve(CHANNELS_DIR) + path.sep)) continue;
			if (!(await fs.pathExists(extraPath))) continue;

			const countAndSize = async (d: string) => {
				const items = await fs.readdir(d, { withFileTypes: true }).catch(() => []);
				for (const it of items) {
					const fp = path.join(d, it.name);
					if (it.isDirectory()) await countAndSize(fp);
					else if (it.isFile()) {
						const st = await fs.stat(fp).catch(() => null);
						if (st) {
							deletedFiles += 1;
							freedBytes += st.size;
						}
					}
				}
			};
			await countAndSize(extraPath);
			await fs.remove(extraPath);
		}

		return json({
			ok: true,
			deletedFiles,
			freedBytes,
			skipped
		});
	} catch (err) {
		console.error('Error purging storage:', err);
		return json({ ok: false, error: 'Failed to purge selected files.' }, { status: 500 });
	}
};
