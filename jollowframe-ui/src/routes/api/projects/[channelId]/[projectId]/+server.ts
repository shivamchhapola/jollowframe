import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { getChannelAvatar } from '$lib/utils';

const BASE_DIR = process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..');
const CHANNELS_DIR = path.join(BASE_DIR, 'channels');

export const GET: RequestHandler = async ({ params }) => {
	const { channelId, projectId } = params;
	const channelPath = path.join(CHANNELS_DIR, channelId);
	const projectPath = path.join(channelPath, 'projects', projectId);

	const [manifest, channelData] = await Promise.all([
		fs.readJson(path.join(projectPath, 'video.json')).catch(() => null),
		fs.readJson(path.join(channelPath, 'channel.json')).catch(() => null)
	]);

	if (!manifest) {
		return json({ error: 'Video not found' }, { status: 404 });
	}

	const srcDir = path.join(projectPath, 'src');
	const assetsDir = path.join(projectPath, 'assets');

	const [projectFiles, sourceFiles, assetFiles] = await Promise.all([
		fs.readdir(projectPath).catch(() => []),
		fs.readdir(srcDir).catch(() => []),
		fs.readdir(assetsDir).catch(() => [])
	]);

	const rootVideoFile = projectFiles.find((f) => f.endsWith('.mp4'));
	const assetVideoFile = assetFiles.find((f) => f.endsWith('.mp4'));
	const videoPath = rootVideoFile
		? `/static/channels/${channelId}/projects/${projectId}/${rootVideoFile}`
		: assetVideoFile
			? `/static/channels/${channelId}/projects/${projectId}/assets/${assetVideoFile}`
			: null;

	const localThumb = assetFiles.find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f));
	const thumbnailUrl = localThumb
		? `/static/channels/${channelId}/projects/${projectId}/assets/${localThumb}`
		: manifest.upload?.youtube_thumbnail_url ||
			(manifest.upload?.youtube_id
				? `https://i.ytimg.com/vi/${manifest.upload.youtube_id}/hqdefault.jpg`
				: null);

	return json({
		...manifest,
		id: projectId,
		channelId,
		channelName: channelData?.name || channelId,
		channelAvatarUrl: getChannelAvatar(channelId),
		manifestId: manifest.id,
		hasVideo: Boolean(videoPath),
		videoPath,
		thumbnailUrl,
		sourceFiles: sourceFiles.sort(),
		assetFiles: assetFiles.sort()
	});
};
