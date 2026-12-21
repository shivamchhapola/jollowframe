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
	const { id } = params;
	if (!isValidId(id)) {
		return json({ error: 'Invalid channel ID' }, { status: 400 });
	}
	const channelPath = resolveSafeChild(CHANNELS_DIR, id);
	if (!channelPath) {
		return json({ error: 'Invalid channel path' }, { status: 400 });
	}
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

			const [files, assetFiles, pipelineFiles] = await Promise.all([
				fs.readdir(projPath).catch(() => []),
				fs.readdir(path.join(projPath, 'assets')).catch(() => []),
				fs.readdir(path.join(projPath, 'visual-pipeline')).catch(() => [])
			]);
			const { videoPath, thumbnailUrl } = resolveProjectMedia(
				id,
				projDir,
				manifest,
				files,
				assetFiles,
				pipelineFiles
			);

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
