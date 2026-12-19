import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { getChannelAvatar } from '$lib/utils';

const BASE_DIR = process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..');
const CHANNELS_DIR = path.join(BASE_DIR, 'channels');

export const GET: RequestHandler = async ({ params }) => {
	const { id } = params;
	const channelPath = path.join(CHANNELS_DIR, id);
	const projectsPath = path.join(channelPath, 'projects');

	const channelData = await fs.readJson(path.join(channelPath, 'channel.json')).catch(() => null);
	if (!channelData) {
		return json({ error: 'Channel not found' }, { status: 404 });
	}

	const projectDirs = (await fs.readdir(projectsPath).catch(() => [])).sort().reverse();
	const projectResults = await Promise.all(
		projectDirs.map(async (projDir) => {
			const projPath = path.join(projectsPath, projDir);
			const stat = await fs.stat(projPath).catch(() => null);
			if (!stat || !stat.isDirectory()) return null;

			const manifest = await fs.readJson(path.join(projPath, 'video.json')).catch(() => null);
			if (!manifest) return null;

			const [files, assetFiles] = await Promise.all([
				fs.readdir(projPath).catch(() => []),
				fs.readdir(path.join(projPath, 'assets')).catch(() => [])
			]);
			const rootVideo = files.find((f) => f.endsWith('.mp4'));
			const assetVideo = assetFiles.find((f) => f.endsWith('.mp4'));
			const videoPath = rootVideo
				? `/static/channels/${id}/projects/${projDir}/${rootVideo}`
				: assetVideo
					? `/static/channels/${id}/projects/${projDir}/assets/${assetVideo}`
					: null;

			const localThumb = assetFiles.find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f));
			const thumbnailUrl = localThumb
				? `/static/channels/${id}/projects/${projDir}/assets/${localThumb}`
				: manifest.upload?.youtube_thumbnail_url ||
					(manifest.upload?.youtube_id
						? `https://i.ytimg.com/vi/${manifest.upload.youtube_id}/hqdefault.jpg`
						: null);

			return {
				...manifest,
				id: projDir,
				channelId: id,
				channelName: channelData.name,
				manifestId: manifest.id,
				hasVideo: Boolean(videoPath),
				videoPath,
				thumbnailUrl
			};
		})
	);

	const projects = projectResults.filter((p): p is NonNullable<typeof p> => p !== null);

	return json({
		id,
		...channelData,
		avatarUrl: getChannelAvatar(id),
		projects
	});
};
