import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { getChannelAuthStatus } from '$lib/server/youtube';
import { getChannelAvatar } from '$lib/utils';

const BASE_DIR = process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..');
const CHANNELS_DIR = path.join(BASE_DIR, 'channels');

async function getDirSize(dirPath: string): Promise<number> {
	const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
	let total = 0;
	for (const entry of entries) {
		if (entry.name === 'node_modules') continue;
		const fullPath = path.join(dirPath, entry.name);
		if (entry.isDirectory()) {
			total += await getDirSize(fullPath);
		} else if (entry.isFile()) {
			const stat = await fs.stat(fullPath).catch(() => null);
			if (stat) total += stat.size;
		}
	}
	return total;
}

export const GET: RequestHandler = async () => {
	try {
		const dirList = await fs.readdir(CHANNELS_DIR).catch(() => []);
		const channels = [];

		for (const channelId of dirList.sort()) {
			if (channelId === '.gitignore' || channelId === 'channels') continue;
			const channelPath = path.join(CHANNELS_DIR, channelId);
			const stat = await fs.stat(channelPath).catch(() => null);
			if (!stat || !stat.isDirectory()) continue;

			const channelData = await fs.readJson(path.join(channelPath, 'channel.json')).catch(() => null);
			if (!channelData) continue;

			const [ytStatus, sizeBytes] = await Promise.all([
				getChannelAuthStatus(channelId).catch(() => ({
					hasClientSecret: false,
					connected: false,
					youtubeChannelTitle: null
				})),
				getDirSize(channelPath)
			]);

			const projectsPath = path.join(channelPath, 'projects');
			const projectDirs = (await fs.readdir(projectsPath).catch(() => [])).sort().reverse();

			let rendered = 0;
			let published = 0;
			let scheduled = 0;
			let ready = 0;
			let drafts = 0;
			let totalViews = 0;
			let totalLikes = 0;
			let totalComments = 0;
			const projects = [];

			for (const projDir of projectDirs) {
				const projPath = path.join(projectsPath, projDir);
				const projStat = await fs.stat(projPath).catch(() => null);
				if (!projStat || !projStat.isDirectory()) continue;

				const manifest = await fs.readJson(path.join(projPath, 'video.json')).catch(() => null);
				if (!manifest) continue;

				const [rootFiles, assetFiles] = await Promise.all([
					fs.readdir(projPath).catch(() => []),
					fs.readdir(path.join(projPath, 'assets')).catch(() => [])
				]);

				const rootVideo = rootFiles.find((f) => f.endsWith('.mp4'));
				const assetVideo = assetFiles.find((f) => f.endsWith('.mp4'));
				const videoPath = rootVideo
					? `/static/channels/${channelId}/projects/${projDir}/${rootVideo}`
					: assetVideo
						? `/static/channels/${channelId}/projects/${projDir}/assets/${assetVideo}`
						: null;

				const localThumb = assetFiles.find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f));
				const thumbnailUrl = localThumb
					? `/static/channels/${channelId}/projects/${projDir}/assets/${localThumb}`
					: manifest.upload?.youtube_thumbnail_url ||
						(manifest.upload?.youtube_id
							? `https://i.ytimg.com/vi/${manifest.upload.youtube_id}/hqdefault.jpg`
							: null);

				if (videoPath) rendered++;

				if (manifest.status === 'published') published++;
				else if (manifest.status === 'scheduled') scheduled++;
				else if (manifest.status === 'qc_passed' || manifest.status === 'rendered') ready++;
				else drafts++;

				totalViews += Number(manifest.upload?.stats?.viewCount || 0);
				totalLikes += Number(manifest.upload?.stats?.likeCount || 0);
				totalComments += Number(manifest.upload?.stats?.commentCount || 0);

				projects.push({
					...manifest,
					id: projDir,
					channelId,
					channelName: channelData.name,
					hasVideo: Boolean(videoPath),
					videoPath,
					thumbnailUrl
				});
			}

			channels.push({
				id: channelId,
				...channelData,
				avatarUrl: getChannelAvatar(channelId),
				youtubeConnected: ytStatus.connected,
				youtubeChannelTitle: ytStatus.youtubeChannelTitle,
				hasClientSecret: ytStatus.hasClientSecret,
				projectCount: projects.length,
				renderedCount: rendered,
				publishedCount: published,
				scheduledCount: scheduled,
				readyCount: ready,
				draftCount: drafts,
				totalViews,
				totalLikes,
				totalComments,
				sizeBytes,
				projects
			});
		}
		return json(channels);
	} catch (error) {
		console.error('Error fetching overview:', error);
		return json({ error: 'Failed to load dashboard data.' }, { status: 500 });
	}
};
