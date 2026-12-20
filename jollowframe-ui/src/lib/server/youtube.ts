import { google } from 'googleapis';
import fs from 'fs-extra';
import path from 'path';
import {
	BASE_DIR,
	CHANNELS_DIR,
	findProjectThumbnailFile,
	isValidId,
	mimeForImage,
	resolveSafeChild
} from './paths';
import { getVideoStatus } from './video';

const OAUTH_CLIENT_PATH = path.join(BASE_DIR, 'global', 'auth', 'youtube-oauth-client.json');

const SCOPES = [
	'https://www.googleapis.com/auth/youtube.upload',
	'https://www.googleapis.com/auth/youtube.readonly'
];

interface OAuthClientJson {
	web?: { client_id: string; client_secret: string; redirect_uris?: string[] };
	installed?: { client_id: string; client_secret: string; redirect_uris?: string[] };
}

interface StoredToken {
	tokens: Record<string, unknown>;
	youtubeChannelTitle?: string;
	youtubeChannelId?: string;
	connectedAt?: string;
}

export async function hasOAuthClient(): Promise<boolean> {
	return fs.pathExists(OAUTH_CLIENT_PATH);
}

function tokenPath(channelId: string): string {
	if (!isValidId(channelId)) {
		throw new Error(`Invalid channel ID: "${channelId}"`);
	}
	const resolved = resolveSafeChild(CHANNELS_DIR, channelId, 'auth', 'youtube-token.json');
	if (!resolved) {
		throw new Error(`Invalid channel path: "${channelId}"`);
	}
	return resolved;
}

function resolveProjectDir(channelId: string, projectId: string): string {
	if (!isValidId(channelId) || !isValidId(projectId)) {
		throw new Error('Invalid channel or project ID.');
	}
	const resolved = resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);
	if (!resolved) {
		throw new Error('Invalid project path.');
	}
	return resolved;
}

export async function createOAuthClient(redirectOrigin?: string) {
	const raw = (await fs.readJson(OAUTH_CLIENT_PATH).catch(() => null)) as OAuthClientJson | null;
	if (!raw) {
		throw new Error(`Missing OAuth client JSON at ${OAUTH_CLIENT_PATH}`);
	}
	const cfg = raw.web || raw.installed;
	if (!cfg) {
		throw new Error('Invalid OAuth client JSON: missing "web" or "installed" section');
	}
	const defaultRedirect = cfg.redirect_uris?.[0] || 'http://localhost:5173/api/youtube/callback';
	const redirectUri = redirectOrigin ? `${redirectOrigin}/api/youtube/callback` : defaultRedirect;
	return new google.auth.OAuth2(cfg.client_id, cfg.client_secret, redirectUri);
}

async function getYouTubeClient(channelId: string) {
	const stored = (await fs.readJson(tokenPath(channelId)).catch(() => null)) as StoredToken | null;
	if (!stored?.tokens) {
		throw new Error(`Channel "${channelId}" is not connected to YouTube yet.`);
	}
	const oauth2 = await createOAuthClient();
	oauth2.setCredentials(stored.tokens);
	return google.youtube({ version: 'v3', auth: oauth2 });
}

export async function getAuthUrl(channelId: string, origin: string): Promise<string> {
	tokenPath(channelId);
	const oauth2 = await createOAuthClient(origin);
	return oauth2.generateAuthUrl({
		access_type: 'offline',
		prompt: 'consent',
		scope: SCOPES,
		state: channelId
	});
}

export async function exchangeCodeAndSave(code: string, channelId: string, origin: string) {
	const outPath = tokenPath(channelId);
	const oauth2 = await createOAuthClient(origin);
	const { tokens } = await oauth2.getToken(code);
	oauth2.setCredentials(tokens);

	const youtube = google.youtube({ version: 'v3', auth: oauth2 });
	const me = await youtube.channels.list({ mine: true, part: ['snippet'] }).catch(() => null);
	const ytChan = me?.data.items?.[0];

	const payload: StoredToken = {
		tokens: tokens as Record<string, unknown>,
		youtubeChannelTitle: ytChan?.snippet?.title || undefined,
		youtubeChannelId: ytChan?.id || undefined,
		connectedAt: new Date().toISOString()
	};

	await fs.ensureDir(path.dirname(outPath));
	await fs.writeJson(outPath, payload, { spaces: 2 });
	return payload;
}

export async function getChannelAuthStatus(channelId: string) {
	if (!isValidId(channelId)) {
		return {
			hasClientSecret: await hasOAuthClient(),
			connected: false,
			youtubeChannelTitle: null,
			youtubeChannelId: null,
			connectedAt: null
		};
	}
	const clientReady = await hasOAuthClient();
	const stored = (await fs.readJson(tokenPath(channelId)).catch(() => null)) as StoredToken | null;
	return {
		hasClientSecret: clientReady,
		connected: Boolean(stored?.tokens),
		youtubeChannelTitle: stored?.youtubeChannelTitle || null,
		youtubeChannelId: stored?.youtubeChannelId || null,
		connectedAt: stored?.connectedAt || null
	};
}

export interface UploadOverrides {
	title?: string;
	description?: string;
	tags?: string[];
	privacy?: 'private' | 'unlisted' | 'public';
	scheduled_time_utc?: string | null;
	categoryId?: string;
	containsSyntheticMedia?: boolean;
}

export async function uploadProjectVideo(
	channelId: string,
	projectId: string,
	overrides: UploadOverrides = {}
) {
	const projectDir = resolveProjectDir(channelId, projectId);
	const manifestPath = path.join(projectDir, 'video.json');
	const manifest = await fs.readJson(manifestPath).catch(() => null);
	if (!manifest) {
		throw new Error(`Project manifest not found: ${manifestPath}`);
	}

	const assetsDir = path.join(projectDir, 'assets');
	const [rootFiles, assetFiles] = await Promise.all([
		fs.readdir(projectDir).catch(() => []),
		fs.readdir(assetsDir).catch(() => [])
	]);

	const rootMp4 = rootFiles.find((f) => f.endsWith('.mp4'));
	const assetMp4 = assetFiles.find((f) => f.endsWith('.mp4'));
	let videoFilePath = rootMp4
		? path.join(projectDir, rootMp4)
		: assetMp4
			? path.join(assetsDir, assetMp4)
			: null;

	if (!videoFilePath) {
		throw new Error('No rendered .mp4 file found for this project.');
	}

	// Studio-managed projects must pass the full Video gate before anything is uploaded to YouTube.
	const production = await fs.readJson(path.join(projectDir, 'production.json')).catch(() => null);
	if (production) {
		const status = await getVideoStatus(channelId, projectId);
		if (!status.ok) {
			throw new Error(status.error || 'Could not verify video readiness.');
		}
		if (!status.hasComposition) {
			throw new Error('Publish is locked: no givemotion composition found. Author it in the Video tab first.');
		}
		if (status.stale.compositionVsTimeline) {
			throw new Error(
				'Publish is locked: the audio timeline changed after the composition was authored. Re-author or re-check it in the Video tab.'
			);
		}
		if (!status.check || !status.check.ok) {
			throw new Error('Publish is locked: givemotion check must pass in the Video tab first.');
		}
		if (status.stale.checkVsComposition) {
			throw new Error(
				'Publish is locked: the composition changed after the last givemotion check. Re-run Check in the Video tab.'
			);
		}
		if (!status.allApproved) {
			throw new Error('Publish is locked: approve every scene still in the Video tab first.');
		}
		if (!status.output?.exists) {
			throw new Error('Publish is locked: render the final MP4 in the Video tab first.');
		}
		if (status.stale.renderVsComposition) {
			throw new Error(
				'Publish is locked: the rendered MP4 is stale because the composition changed after render. Re-render it in the Video tab.'
			);
		}
		if (!production.audio?.locked) {
			throw new Error(
				'Publish is locked: click "Mark Audio Ready" in the Audio tab to confirm the assembled master.'
			);
		}
		if (!status.videoLocked) {
			throw new Error(
				'Publish is locked: click "Mark Video Ready" in the Video tab to confirm the final render.'
			);
		}
		const renderedPath = path.join(projectDir, status.output.fileName);
		if (await fs.pathExists(renderedPath)) {
			videoFilePath = renderedPath;
		}
	}

	const youtube = await getYouTubeClient(channelId);

	const title = (overrides.title || manifest.upload?.title || manifest.topic?.title_working || projectId).slice(0, 100);
	const description = overrides.description ?? manifest.upload?.description ?? '';
	const tags = overrides.tags ?? manifest.upload?.tags ?? ['shorts'];
	const privacy = overrides.privacy ?? manifest.upload?.privacy ?? 'private';
	const publishAt =
		overrides.scheduled_time_utc !== undefined
			? overrides.scheduled_time_utc
			: (manifest.upload?.scheduled_time_utc ?? null);
	const categoryId = overrides.categoryId ?? manifest.upload?.categoryId ?? '28';
	const containsSyntheticMedia = overrides.containsSyntheticMedia ?? true;

	const statusObj: Record<string, unknown> = {
		privacyStatus: publishAt ? 'private' : privacy,
		selfDeclaredMadeForKids: false,
		containsSyntheticMedia
	};
	if (publishAt) statusObj.publishAt = publishAt;

	const insertRes = await youtube.videos.insert({
		part: ['snippet', 'status'],
		requestBody: {
			snippet: {
				title,
				description,
				tags,
				categoryId,
				defaultLanguage: 'en',
				defaultAudioLanguage: 'en'
			},
			status: statusObj
		},
		media: {
			mimeType: 'video/mp4',
			body: fs.createReadStream(videoFilePath)
		}
	});

	const youtubeId = insertRes.data.id;
	if (!youtubeId) {
		throw new Error('YouTube upload succeeded without returning a video ID.');
	}

	let thumbnailSet = false;
	let thumbnailError: string | null = null;
	const thumbFile = findProjectThumbnailFile(assetFiles, projectId);
	if (thumbFile) {
		const mimeType = mimeForImage(thumbFile);
		const thumbPath = path.join(assetsDir, thumbFile);
		for (let attempt = 0; attempt < 2; attempt++) {
			try {
				if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
				await youtube.thumbnails.set({
					videoId: youtubeId,
					media: { mimeType, body: fs.createReadStream(thumbPath) }
				});
				thumbnailSet = true;
				thumbnailError = null;
				break;
			} catch (err) {
				thumbnailError = err instanceof Error ? err.message : 'Thumbnail upload failed';
			}
		}
	}

	manifest.status = publishAt ? 'scheduled' : 'published';
	manifest.upload = {
		...(manifest.upload || {}),
		title,
		description,
		tags,
		categoryId,
		privacy: publishAt ? 'private' : privacy,
		scheduled_time_utc: publishAt,
		youtube_id: youtubeId
	};
	await fs.writeJson(manifestPath, manifest, { spaces: 2 });

	return {
		ok: true,
		youtubeId,
		url: `https://youtube.com/shorts/${youtubeId}`,
		studioUrl: `https://studio.youtube.com/video/${youtubeId}/edit`,
		thumbnailSet,
		thumbnailError
	};
}

function normalizeTitle(s: string): string {
	return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function applyYouTubeVideoToManifest(
	manifest: Record<string, any>,
	v: any
): { status: string; upload: Record<string, any> } {
	const privacyStatus = v.status?.privacyStatus || manifest.upload?.privacy || 'public';
	const publishAt = v.status?.publishAt || null;
	const isScheduled = Boolean(
		publishAt && privacyStatus === 'private' && new Date(publishAt).getTime() > Date.now()
	);
	const status = isScheduled ? 'scheduled' : 'published';

	const thumbs = v.snippet?.thumbnails;
	const ytThumbUrl =
		thumbs?.maxres?.url ||
		thumbs?.standard?.url ||
		thumbs?.high?.url ||
		thumbs?.medium?.url ||
		thumbs?.default?.url ||
		`https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;

	const upload = {
		...(manifest.upload || {}),
		title: v.snippet?.title || manifest.upload?.title,
		description: v.snippet?.description ?? manifest.upload?.description,
		tags: v.snippet?.tags || manifest.upload?.tags,
		categoryId: v.snippet?.categoryId || manifest.upload?.categoryId,
		privacy: privacyStatus,
		scheduled_time_utc: publishAt,
		youtube_id: v.id,
		youtube_thumbnail_url: ytThumbUrl,
		stats: {
			viewCount: Number(v.statistics?.viewCount || 0),
			likeCount: Number(v.statistics?.likeCount || 0),
			commentCount: Number(v.statistics?.commentCount || 0)
		},
		last_synced_utc: new Date().toISOString()
	};

	return { status, upload };
}

async function saveMatchedVideo(manifestPath: string, manifest: Record<string, any>, videoData: any) {
	const updated = applyYouTubeVideoToManifest(manifest, videoData);
	manifest.status = updated.status;
	manifest.upload = updated.upload;
	await fs.writeJson(manifestPath, manifest, { spaces: 2 });
	return updated;
}

export async function syncProjectWithYouTube(channelId: string, projectId: string) {
	const projectDir = resolveProjectDir(channelId, projectId);
	const manifestPath = path.join(projectDir, 'video.json');
	const manifest = await fs.readJson(manifestPath).catch(() => null);
	if (!manifest) {
		throw new Error('Project manifest not found.');
	}

	const youtube = await getYouTubeClient(channelId);
	let videoData: any = null;

	if (manifest.upload?.youtube_id) {
		const res = await youtube.videos.list({
			id: [manifest.upload.youtube_id],
			part: ['snippet', 'status', 'statistics']
		});
		videoData = res.data.items?.[0] || null;
	} else {
		const chanRes = await youtube.channels.list({ mine: true, part: ['contentDetails'] });
		const uploadsId = chanRes.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
		if (uploadsId) {
			const candidates = new Set(
				[manifest.upload?.title, manifest.topic?.title_working]
					.filter(Boolean)
					.map((t) => normalizeTitle(t))
			);
			let pageToken: string | undefined;
			for (let page = 0; page < 5 && !videoData; page++) {
				const pl = await youtube.playlistItems.list({
					playlistId: uploadsId,
					part: ['snippet'],
					maxResults: 50,
					pageToken
				});
				const matchItem = (pl.data.items || []).find((it) =>
					it.snippet?.title ? candidates.has(normalizeTitle(it.snippet.title)) : false
				);
				const matchedId = matchItem?.snippet?.resourceId?.videoId;
				if (matchedId) {
					const vRes = await youtube.videos.list({
						id: [matchedId],
						part: ['snippet', 'status', 'statistics']
					});
					videoData = vRes.data.items?.[0] || null;
				}
				pageToken = pl.data.nextPageToken || undefined;
				if (!pageToken) break;
			}
		}
	}

	if (!videoData?.id) {
		throw new Error('Could not find this video on the connected YouTube channel.');
	}

	const updated = await saveMatchedVideo(manifestPath, manifest, videoData);
	return { ok: true, youtubeId: videoData.id, status: updated.status, upload: updated.upload };
}

export interface ChannelSyncOptions {
	projectIds?: string[];
	limit?: number;
}

export async function syncChannelWithYouTube(channelId: string, options: ChannelSyncOptions = {}) {
	if (!isValidId(channelId)) {
		throw new Error('Invalid channel ID.');
	}
	const projectsDir = resolveSafeChild(CHANNELS_DIR, channelId, 'projects');
	if (!projectsDir) {
		throw new Error('Invalid channel path.');
	}

	const youtube = await getYouTubeClient(channelId);
	let projectDirs = (await fs.readdir(projectsDir).catch(() => [])).sort().reverse();

	if (options.projectIds?.length) {
		const allowed = new Set(options.projectIds.filter((id) => isValidId(id)));
		projectDirs = projectDirs.filter((d) => allowed.has(d));
	} else {
		const cap = Math.max(1, Math.min(100, options.limit ?? 10));
		projectDirs = projectDirs.slice(0, cap);
	}

	const loaded = await Promise.all(
		projectDirs.map(async (projDir) => {
			const manifestPath = path.join(projectsDir, projDir, 'video.json');
			const manifest = await fs.readJson(manifestPath).catch(() => null);
			return manifest ? { projDir, manifestPath, manifest } : null;
		})
	);

	const linked: Array<{ projDir: string; manifestPath: string; manifest: any; youtubeId: string }> = [];
	const unlinked: Array<{ projDir: string; manifestPath: string; manifest: any; titles: string[] }> = [];

	for (const item of loaded) {
		if (!item) continue;
		if (item.manifest.upload?.youtube_id) {
			linked.push({ ...item, youtubeId: item.manifest.upload.youtube_id });
		} else {
			const titles = [item.manifest.upload?.title, item.manifest.topic?.title_working].filter(Boolean) as string[];
			if (titles.length) unlinked.push({ ...item, titles });
		}
	}

	const matched: Array<{ projectId: string; youtubeId: string; title: string; status: string }> = [];

	// 1. Batch-fetch linked videos in chunks of 50 and save in parallel
	for (let i = 0; i < linked.length; i += 50) {
		const chunk = linked.slice(i, i + 50);
		const vRes = await youtube.videos.list({
			id: chunk.map((c) => c.youtubeId),
			part: ['snippet', 'status', 'statistics']
		});
		const byId = new Map((vRes.data.items || []).map((v) => [v.id, v]));
		const writes = chunk
			.map((item) => {
				const v = byId.get(item.youtubeId);
				if (!v?.id) return null;
				return saveMatchedVideo(item.manifestPath, item.manifest, v).then((updated) => ({
					projectId: item.projDir,
					youtubeId: v.id!,
					title: v.snippet?.title || item.projDir,
					status: updated.status
				}));
			})
			.filter((x): x is Promise<{ projectId: string; youtubeId: string; title: string; status: string }> => x !== null);
		matched.push(...(await Promise.all(writes)));
	}

	// 2. For unlinked local projects in this batch, scan up to 2 recent upload pages (100 videos max)
	let totalScanned = linked.length;
	if (unlinked.length > 0) {
		const chanRes = await youtube.channels.list({ mine: true, part: ['contentDetails'] });
		const uploadsPlaylistId = chanRes.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
		if (uploadsPlaylistId) {
			const remaining = new Set(unlinked.map((u) => u.projDir));
			const titleToUnlinked = new Map<string, (typeof unlinked)[number]>();
			for (const u of unlinked) {
				for (const t of u.titles) titleToUnlinked.set(normalizeTitle(t), u);
			}

			let pageToken: string | undefined;
			for (let page = 0; page < 2 && remaining.size > 0; page++) {
				const pl = await youtube.playlistItems.list({
					playlistId: uploadsPlaylistId,
					part: ['snippet'],
					maxResults: 50,
					pageToken
				});
				const items = pl.data.items || [];
				totalScanned += items.length;
				const hitPairs: Array<{ proj: (typeof unlinked)[number]; videoId: string }> = [];
				for (const it of items) {
					const title = it.snippet?.title;
					const vid = it.snippet?.resourceId?.videoId;
					if (!title || !vid) continue;
					const u = titleToUnlinked.get(normalizeTitle(title));
					if (u && remaining.has(u.projDir)) {
						remaining.delete(u.projDir);
						hitPairs.push({ proj: u, videoId: vid });
					}
				}
				if (hitPairs.length > 0) {
					const vRes = await youtube.videos.list({
						id: hitPairs.map((h) => h.videoId),
						part: ['snippet', 'status', 'statistics']
					});
					const byId = new Map((vRes.data.items || []).map((v) => [v.id, v]));
					const writes = hitPairs
						.map((h) => {
							const v = byId.get(h.videoId);
							if (!v?.id) return null;
							return saveMatchedVideo(h.proj.manifestPath, h.proj.manifest, v).then((updated) => ({
								projectId: h.proj.projDir,
								youtubeId: v.id!,
								title: v.snippet?.title || h.proj.projDir,
								status: updated.status
							}));
						})
						.filter((x): x is Promise<{ projectId: string; youtubeId: string; title: string; status: string }> => x !== null);
					matched.push(...(await Promise.all(writes)));
				}
				pageToken = pl.data.nextPageToken || undefined;
				if (!pageToken) break;
			}
		}
	}

	return {
		ok: true,
		totalYoutubeVideos: totalScanned,
		syncedCount: matched.length,
		matched
	};
}

export async function setProjectThumbnail(channelId: string, projectId: string) {
	const projectDir = resolveProjectDir(channelId, projectId);
	const manifest = await fs.readJson(path.join(projectDir, 'video.json')).catch(() => null);
	const youtubeId = manifest?.upload?.youtube_id;
	if (!youtubeId) {
		throw new Error('Project has no youtube_id yet.');
	}

	const assetsDir = path.join(projectDir, 'assets');
	const assetFiles = await fs.readdir(assetsDir).catch(() => []);
	const thumbFile = findProjectThumbnailFile(assetFiles, projectId);
	if (!thumbFile) {
		throw new Error('No *-thumb.(png|jpg|webp) file found in assets/.');
	}

	const youtube = await getYouTubeClient(channelId);
	await youtube.thumbnails.set({
		videoId: youtubeId,
		media: {
			mimeType: mimeForImage(thumbFile),
			body: fs.createReadStream(path.join(assetsDir, thumbFile))
		}
	});

	return { ok: true, youtubeId, thumbFile };
}
