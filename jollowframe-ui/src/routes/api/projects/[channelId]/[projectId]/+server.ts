import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import {
	CHANNELS_DIR,
	isValidId,
	resolveProjectMedia,
	resolveSafeChild
} from '$lib/server/paths';
import { getChannelAvatar } from '$lib/utils';

export const GET: RequestHandler = async ({ params }) => {
	const { channelId, projectId } = params;
	if (!isValidId(channelId) || !isValidId(projectId)) {
		return json({ error: 'Invalid channel or project ID' }, { status: 400 });
	}
	const channelPath = resolveSafeChild(CHANNELS_DIR, channelId);
	const projectPath = resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);
	if (!channelPath || !projectPath) {
		return json({ error: 'Invalid project path' }, { status: 400 });
	}

	const [manifest, channelData] = await Promise.all([
		fs.readJson(path.join(projectPath, 'video.json')).catch(() => null),
		fs.readJson(path.join(channelPath, 'channel.json')).catch(() => null)
	]);

	if (!manifest) {
		return json({ error: 'Video not found' }, { status: 404 });
	}

	const [projectFiles, sourceFiles, assetFiles, pipelineFiles] = await Promise.all([
		fs.readdir(projectPath).catch(() => []),
		fs.readdir(path.join(projectPath, 'src')).catch(() => []),
		fs.readdir(path.join(projectPath, 'assets')).catch(() => []),
		fs.readdir(path.join(projectPath, 'visual-pipeline')).catch(() => [])
	]);

	const { videoPath, thumbnailUrl } = resolveProjectMedia(
		channelId,
		projectId,
		manifest,
		projectFiles,
		assetFiles,
		pipelineFiles
	);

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
