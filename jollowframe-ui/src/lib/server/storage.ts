import fs from 'fs-extra';
import path from 'path';

export const BASE_DIR = process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..');
export const CHANNELS_DIR = path.join(BASE_DIR, 'channels');

export const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.avi']);
export const AUDIO_EXTS = new Set(['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac']);
export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export type StorageCategory = 'video' | 'audio' | 'review' | 'images' | 'thumbnails';

export interface CategoryStats {
	files: number;
	bytes: number;
}

export interface ProjectStorageEntry {
	channelId: string;
	channelName: string;
	projectId: string;
	title: string;
	status: string;
	ageDays: number;
	referenceDate: string;
	dateSource: 'published_or_scheduled' | 'last_synced' | 'file_mtime';
	eligibleForPurge: boolean;
	isProtected: boolean;
	categories: Record<StorageCategory, CategoryStats>;
	totalBytes: number;
}

export interface ClassifiedFile {
	absPath: string;
	relPath: string;
	category: StorageCategory;
	size: number;
	mtimeMs: number;
}

export function classifyProjectFile(relPath: string): StorageCategory | null {
	const normalized = relPath.replace(/\\/g, '/').toLowerCase();
	const parts = normalized.split('/');
	const fileName = parts[parts.length - 1];
	const ext = path.extname(fileName);

	// Never touch manifests, auth, source code, or branding
	if (parts.includes('auth') || parts.includes('node_modules')) return null;
	if (fileName === 'video.json' || fileName === 'channel.json') return null;

	// Review / staging / render output folders
	if (parts.includes('review') || parts.includes('out')) {
		return 'review';
	}

	if (VIDEO_EXTS.has(ext)) return 'video';
	if (AUDIO_EXTS.has(ext)) return 'audio';

	if (IMAGE_EXTS.has(ext)) {
		if (/-thumb\.(png|jpe?g|webp)$/i.test(fileName)) return 'thumbnails';
		if (parts.includes('assets')) return 'images';
	}

	return null;
}

export async function walkProjectMedia(projectPath: string): Promise<{
	files: ClassifiedFile[];
	newestMtimeMs: number;
}> {
	const files: ClassifiedFile[] = [];
	let newestMtimeMs = 0;

	async function visit(dir: string) {
		const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
		for (const entry of entries) {
			if (entry.name === 'node_modules' || entry.name === 'auth') continue;
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				await visit(full);
			} else if (entry.isFile()) {
				const stat = await fs.stat(full).catch(() => null);
				if (!stat) continue;
				if (stat.mtimeMs > newestMtimeMs) newestMtimeMs = stat.mtimeMs;
				const rel = path.relative(projectPath, full);
				const category = classifyProjectFile(rel);
				if (category) {
					files.push({
						absPath: full,
						relPath: rel.replace(/\\/g, '/'),
						category,
						size: stat.size,
						mtimeMs: stat.mtimeMs
					});
				}
			}
		}
	}

	await visit(projectPath);
	return { files, newestMtimeMs };
}

export async function scanStorage(retentionDays = 30) {
	const safeDays = Math.max(0, Math.min(365, Math.floor(retentionDays)));
	const now = Date.now();
	const dirList = (await fs.readdir(CHANNELS_DIR).catch(() => [])).sort();

	const projects: ProjectStorageEntry[] = [];
	const channelExtras: Array<{
		channelId: string;
		channelName: string;
		folder: string;
		files: number;
		bytes: number;
	}> = [];

	let totalBytes = 0;
	let videoBytes = 0;
	let audioBytes = 0;
	let reviewBytes = 0;
	let imageBytes = 0;
	let thumbnailBytes = 0;
	let purgeableOlderCount = 0;
	let purgeableOlderBytes = 0;

	for (const channelId of dirList) {
		if (channelId === '.gitignore' || channelId === 'channels') continue;
		const channelPath = path.join(CHANNELS_DIR, channelId);
		const stat = await fs.stat(channelPath).catch(() => null);
		if (!stat || !stat.isDirectory()) continue;

		const channelData = await fs.readJson(path.join(channelPath, 'channel.json')).catch(() => null);
		if (!channelData) continue;
		const channelName = channelData.name || channelId;

		// Check channel-level regenerable folders (out/, review/)
		for (const extraFolder of ['out', 'review']) {
			const extraPath = path.join(channelPath, extraFolder);
			if (await fs.pathExists(extraPath)) {
				let count = 0;
				let bytes = 0;
				const walkExtra = async (d: string) => {
					const items = await fs.readdir(d, { withFileTypes: true }).catch(() => []);
					for (const it of items) {
						const fp = path.join(d, it.name);
						if (it.isDirectory()) await walkExtra(fp);
						else if (it.isFile()) {
							const st = await fs.stat(fp).catch(() => null);
							if (st) {
								count++;
								bytes += st.size;
							}
						}
					}
				};
				await walkExtra(extraPath);
				if (count > 0) {
					channelExtras.push({ channelId, channelName, folder: extraFolder, files: count, bytes });
					reviewBytes += bytes;
					totalBytes += bytes;
				}
			}
		}

		const projectsPath = path.join(channelPath, 'projects');
		const projectDirs = (await fs.readdir(projectsPath).catch(() => [])).sort();

		for (const projDir of projectDirs) {
			const projPath = path.join(projectsPath, projDir);
			const projStat = await fs.stat(projPath).catch(() => null);
			if (!projStat || !projStat.isDirectory()) continue;

			const manifest = await fs.readJson(path.join(projPath, 'video.json')).catch(() => null);
			if (!manifest) continue;

			const { files, newestMtimeMs } = await walkProjectMedia(projPath);
			const categories: Record<StorageCategory, CategoryStats> = {
				video: { files: 0, bytes: 0 },
				audio: { files: 0, bytes: 0 },
				review: { files: 0, bytes: 0 },
				images: { files: 0, bytes: 0 },
				thumbnails: { files: 0, bytes: 0 }
			};

			let projTotal = 0;
			for (const f of files) {
				categories[f.category].files += 1;
				categories[f.category].bytes += f.size;
				projTotal += f.size;
			}

			totalBytes += projTotal;
			videoBytes += categories.video.bytes;
			audioBytes += categories.audio.bytes;
			reviewBytes += categories.review.bytes;
			imageBytes += categories.images.bytes;
			thumbnailBytes += categories.thumbnails.bytes;

			// Determine honest reference timestamp
			let refMs = newestMtimeMs || projStat.mtimeMs;
			let dateSource: ProjectStorageEntry['dateSource'] = 'file_mtime';

			const schedIso = manifest.upload?.scheduled_time_utc;
			const syncedIso = manifest.upload?.last_synced_utc;
			if (manifest.status === 'published' && schedIso) {
				const parsed = Date.parse(schedIso);
				if (!Number.isNaN(parsed) && parsed <= now) {
					refMs = parsed;
					dateSource = 'published_or_scheduled';
				}
			} else if (manifest.status === 'published' && syncedIso) {
				const parsed = Date.parse(syncedIso);
				if (!Number.isNaN(parsed)) {
					refMs = parsed;
					dateSource = 'last_synced';
				}
			}

			const ageDays = Math.max(0, Math.floor((now - refMs) / (1000 * 60 * 60 * 24)));
			const status = String(manifest.status || 'draft');
			const isProtected = status !== 'published';
			const defaultPurgeable =
				categories.video.bytes + categories.audio.bytes + categories.review.bytes;
			const eligibleForPurge = !isProtected && ageDays >= safeDays && defaultPurgeable > 0;

			if (eligibleForPurge) {
				purgeableOlderCount += 1;
				purgeableOlderBytes += defaultPurgeable;
			}

			projects.push({
				channelId,
				channelName,
				projectId: projDir,
				title: manifest.upload?.title || manifest.topic?.title_working || projDir,
				status,
				ageDays,
				referenceDate: new Date(refMs).toISOString(),
				dateSource,
				eligibleForPurge,
				isProtected,
				categories,
				totalBytes: projTotal
			});
		}
	}

	projects.sort((a, b) => b.ageDays - a.ageDays || b.totalBytes - a.totalBytes);

	return {
		retentionDays: safeDays,
		summary: {
			totalBytes,
			videoBytes,
			audioBytes,
			reviewBytes,
			imageBytes,
			thumbnailBytes,
			purgeableOlderCount,
			purgeableOlderBytes
		},
		projects,
		channelExtras
	};
}
