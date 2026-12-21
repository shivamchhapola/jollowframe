import fs from 'fs-extra';
import path from 'path';

export const BASE_DIR = path.resolve(process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..'));
export const CHANNELS_DIR = path.join(BASE_DIR, 'channels');

export const VALID_ID = /^[a-zA-Z0-9._-]+$/;

export function isValidId(id: unknown): id is string {
	return typeof id === 'string' && id.length > 0 && id !== '.' && id !== '..' && VALID_ID.test(id);
}

/**
 * Resolves a child path safely inside `parentDir`, returning null if any segment
 * escapes `parentDir` (path traversal defense).
 */
export function resolveSafeChild(parentDir: string, ...segments: string[]): string | null {
	const base = path.resolve(parentDir);
	const resolved = path.resolve(base, ...segments);
	if (!resolved.startsWith(base + path.sep)) return null;
	return resolved;
}

export function findThumbnailFile(assetFiles: string[]): string | undefined {
	return assetFiles.find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f));
}

/** `007-the-tree-that-predicts-earthquakes` -> `the-tree-that-predicts-earthquakes`. */
export function slugFromProjectId(projectId: string): string {
	const slug = String(projectId || '')
		.replace(/^\d+[-_]?/, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug || 'project';
}

/**
 * Prefer the generated canonical `<slug>-thumb.*` when present so a freshly
 * generated thumbnail is the one previewed/uploaded even if older variants exist.
 */
export function findProjectThumbnailFile(assetFiles: string[], projectId: string): string | undefined {
	const slug = slugFromProjectId(projectId);
	const canonical = assetFiles.find((f) => new RegExp(`^${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-thumb\\.(png|jpe?g|webp)$`, 'i').test(f));
	return canonical || findThumbnailFile(assetFiles);
}

export function mimeForImage(fileName: string): string {
	const ext = path.extname(fileName).toLowerCase();
	if (ext === '.png') return 'image/png';
	if (ext === '.webp') return 'image/webp';
	return 'image/jpeg';
}

export function resolveProjectMedia(
	channelId: string,
	projectId: string,
	manifest: Record<string, any>,
	rootFiles: string[],
	assetFiles: string[],
	pipelineFiles: string[] = []
): { videoPath: string | null; thumbnailUrl: string | null } {
	const rootVideo = rootFiles.find((f) => f.endsWith('.mp4'));
	const assetVideo = assetFiles.find((f) => f.endsWith('.mp4'));
	const pipelineVideo =
		pipelineFiles.find((f) => f === `${projectId}-ttrh.mp4`) ||
		pipelineFiles.find((f) => f.endsWith('.mp4'));
	// Prefer the newer automated visual-pipeline deliverable when present.
	const videoPath = pipelineVideo
		? `/static/channels/${channelId}/projects/${projectId}/visual-pipeline/${pipelineVideo}`
		: rootVideo
			? `/static/channels/${channelId}/projects/${projectId}/${rootVideo}`
			: assetVideo
				? `/static/channels/${channelId}/projects/${projectId}/assets/${assetVideo}`
				: null;

	const localThumb = findProjectThumbnailFile(assetFiles, projectId);
	const thumbnailUrl = localThumb
		? `/static/channels/${channelId}/projects/${projectId}/assets/${localThumb}`
		: manifest.upload?.youtube_thumbnail_url ||
			(manifest.upload?.youtube_id
				? `https://i.ytimg.com/vi/${manifest.upload.youtube_id}/hqdefault.jpg`
				: null);

	return { videoPath, thumbnailUrl };
}

export async function getDirStats(
	dirPath: string,
	skipNames: ReadonlySet<string> = new Set(['node_modules', 'auth'])
): Promise<{ files: number; bytes: number }> {
	const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
	let files = 0;
	let bytes = 0;

	const results = await Promise.all(
		entries.map(async (entry) => {
			if (skipNames.has(entry.name) || entry.isSymbolicLink()) return { files: 0, bytes: 0 };
			const full = path.join(dirPath, entry.name);
			if (entry.isDirectory()) {
				return getDirStats(full, skipNames);
			}
			if (entry.isFile()) {
				const st = await fs.stat(full).catch(() => null);
				return st ? { files: 1, bytes: st.size } : { files: 0, bytes: 0 };
			}
			return { files: 0, bytes: 0 };
		})
	);

	for (const r of results) {
		files += r.files;
		bytes += r.bytes;
	}
	return { files, bytes };
}
