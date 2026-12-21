import { json } from '@sveltejs/kit';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { getChannelAuthStatus } from '$lib/server/youtube';
import { CHANNELS_DIR, getDirStats, resolveProjectMedia } from '$lib/server/paths';
import { getChannelAvatar } from '$lib/utils';

export const GET: RequestHandler = async () => {
	try {
		const dirList = (await fs.readdir(CHANNELS_DIR).catch(() => [])).sort();
		const validIds = dirList.filter((id) => id !== '.gitignore' && id !== 'channels');

		const channelResults = await Promise.all(
			validIds.map(async (channelId) => {
				const channelPath = path.join(CHANNELS_DIR, channelId);
				const stat = await fs.stat(channelPath).catch(() => null);
				if (!stat || !stat.isDirectory()) return null;

				const channelData = await fs.readJson(path.join(channelPath, 'channel.json')).catch(() => null);
				if (!channelData) return null;

				const projectsPath = path.join(channelPath, 'projects');
				const [ytStatus, dirStats, rawProjectDirs] = await Promise.all([
					getChannelAuthStatus(channelId).catch(() => ({
						hasClientSecret: false,
						connected: false,
						youtubeChannelTitle: null
					})),
					getDirStats(channelPath),
					fs.readdir(projectsPath).catch(() => [])
				]);

				const projectDirs = rawProjectDirs.sort().reverse();
				const projectEntries = await Promise.all(
					projectDirs.map(async (projDir) => {
						const projPath = path.join(projectsPath, projDir);
						const projStat = await fs.stat(projPath).catch(() => null);
						if (!projStat || !projStat.isDirectory()) return null;

						const manifest = await fs.readJson(path.join(projPath, 'video.json')).catch(() => null);
						if (!manifest) return null;

						const [rootFiles, assetFiles, pipelineFiles] = await Promise.all([
							fs.readdir(projPath).catch(() => []),
							fs.readdir(path.join(projPath, 'assets')).catch(() => []),
							fs.readdir(path.join(projPath, 'visual-pipeline')).catch(() => [])
						]);
						const { videoPath, thumbnailUrl } = resolveProjectMedia(
							channelId,
							projDir,
							manifest,
							rootFiles,
							assetFiles,
							pipelineFiles
						);

						return {
							...manifest,
							id: projDir,
							channelId,
							channelName: channelData.name,
							hasVideo: Boolean(videoPath),
							videoPath,
							thumbnailUrl
						};
					})
				);

				const projects = projectEntries.filter((p): p is NonNullable<typeof p> => p !== null);

				let rendered = 0;
				let published = 0;
				let scheduled = 0;
				let ready = 0;
				let drafts = 0;
				let totalViews = 0;
				let totalLikes = 0;
				let totalComments = 0;

				for (const p of projects) {
					if (p.hasVideo) rendered++;
					if (p.status === 'published') published++;
					else if (p.status === 'scheduled') scheduled++;
					else if (p.status === 'qc_passed' || p.status === 'rendered') ready++;
					else drafts++;

					totalViews += Number(p.upload?.stats?.viewCount || 0);
					totalLikes += Number(p.upload?.stats?.likeCount || 0);
					totalComments += Number(p.upload?.stats?.commentCount || 0);
				}

				return {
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
					sizeBytes: dirStats.bytes,
					projects
				};
			})
		);

		return json(channelResults.filter((c): c is NonNullable<typeof c> => c !== null));
	} catch (error) {
		console.error('Error fetching overview:', error);
		return json({ error: 'Failed to load dashboard data.' }, { status: 500 });
	}
};
