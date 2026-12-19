import { google } from 'googleapis';
import fs from 'fs-extra';
import path from 'path';

const BASE_DIR = process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..');
const CHANNELS_DIR = path.join(BASE_DIR, 'channels');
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
  return path.join(CHANNELS_DIR, channelId, 'auth', 'youtube-token.json');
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

export async function getAuthUrl(channelId: string, origin: string): Promise<string> {
  const oauth2 = await createOAuthClient(origin);
  return oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state: channelId
  });
}

export async function exchangeCodeAndSave(code: string, channelId: string, origin: string) {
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

  const outPath = tokenPath(channelId);
  await fs.ensureDir(path.dirname(outPath));
  await fs.writeJson(outPath, payload, { spaces: 2 });
  return payload;
}

export async function getChannelAuthStatus(channelId: string) {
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
  const stored = (await fs.readJson(tokenPath(channelId)).catch(() => null)) as StoredToken | null;
  if (!stored?.tokens) {
    throw new Error(`Channel "${channelId}" is not connected to YouTube yet.`);
  }

  const projectDir = path.join(CHANNELS_DIR, channelId, 'projects', projectId);
  const manifestPath = path.join(projectDir, 'video.json');
  const manifest = await fs.readJson(manifestPath).catch(() => null);
  if (!manifest) {
    throw new Error(`Project manifest not found: ${manifestPath}`);
  }

  // Locate rendered MP4
  const rootFiles = await fs.readdir(projectDir).catch(() => []);
  const assetsDir = path.join(projectDir, 'assets');
  const assetFiles = await fs.readdir(assetsDir).catch(() => []);

  const rootMp4 = rootFiles.find((f) => f.endsWith('.mp4'));
  const assetMp4 = assetFiles.find((f) => f.endsWith('.mp4'));
  const videoFilePath = rootMp4
    ? path.join(projectDir, rootMp4)
    : assetMp4
      ? path.join(assetsDir, assetMp4)
      : null;

  if (!videoFilePath) {
    throw new Error('No rendered .mp4 file found for this project.');
  }

  const oauth2 = await createOAuthClient();
  oauth2.setCredentials(stored.tokens);
  const youtube = google.youtube({ version: 'v3', auth: oauth2 });

  const title = (overrides.title || manifest.upload?.title || manifest.topic?.title_working || projectId).slice(0, 100);
  const description = overrides.description ?? manifest.upload?.description ?? '';
  const tags = overrides.tags ?? manifest.upload?.tags ?? ['shorts'];
  const privacy = overrides.privacy ?? manifest.upload?.privacy ?? 'private';
  const publishAt = overrides.scheduled_time_utc !== undefined
    ? overrides.scheduled_time_utc
    : (manifest.upload?.scheduled_time_utc ?? null);
  const categoryId = overrides.categoryId ?? manifest.upload?.categoryId ?? '28';
  const containsSyntheticMedia = overrides.containsSyntheticMedia ?? true;

  const statusObj: Record<string, unknown> = {
    privacyStatus: publishAt ? 'private' : privacy,
    selfDeclaredMadeForKids: false,
    containsSyntheticMedia
  };
  if (publishAt) {
    statusObj.publishAt = publishAt;
  }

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

  // Optional custom thumbnail (wait briefly for video registration, retry once on transient error)
  let thumbnailSet = false;
  let thumbnailError: string | null = null;
  const thumbFile = assetFiles.find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f));
  if (thumbFile) {
    const ext = path.extname(thumbFile).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const thumbPath = path.join(assetsDir, thumbFile);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
        await youtube.thumbnails.set({
          videoId: youtubeId,
          media: {
            mimeType,
            body: fs.createReadStream(thumbPath)
          }
        });
        thumbnailSet = true;
        thumbnailError = null;
        break;
      } catch (err) {
        thumbnailError = err instanceof Error ? err.message : 'Thumbnail upload failed';
      }
    }
  }

  // Persist updated upload metadata back to video.json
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
  const newStatus = isScheduled ? 'scheduled' : 'published';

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

  return { status: newStatus, upload };
}

export async function syncProjectWithYouTube(channelId: string, projectId: string) {
  const stored = (await fs.readJson(tokenPath(channelId)).catch(() => null)) as StoredToken | null;
  if (!stored?.tokens) {
    throw new Error(`Channel "${channelId}" is not connected to YouTube yet.`);
  }

  const manifestPath = path.join(CHANNELS_DIR, channelId, 'projects', projectId, 'video.json');
  const manifest = await fs.readJson(manifestPath).catch(() => null);
  if (!manifest) {
    throw new Error('Project manifest not found.');
  }

  const oauth2 = await createOAuthClient();
  oauth2.setCredentials(stored.tokens);
  const youtube = google.youtube({ version: 'v3', auth: oauth2 });

  let videoData: any = null;
  if (manifest.upload?.youtube_id) {
    const res = await youtube.videos.list({
      id: [manifest.upload.youtube_id],
      part: ['snippet', 'status', 'statistics']
    });
    videoData = res.data.items?.[0] || null;
  } else {
    // Fallback: search recent uploads by title if not linked yet
    const chanRes = await youtube.channels.list({ mine: true, part: ['contentDetails'] });
    const uploadsId = chanRes.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (uploadsId) {
      const candidates = new Set(
        [manifest.upload?.title, manifest.topic?.title_working].filter(Boolean).map((t) => normalizeTitle(t))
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

  const updated = applyYouTubeVideoToManifest(manifest, videoData);
  manifest.status = updated.status;
  manifest.upload = updated.upload;
  await fs.writeJson(manifestPath, manifest, { spaces: 2 });

  return {
    ok: true,
    youtubeId: videoData.id,
    status: updated.status,
    upload: updated.upload
  };
}

export interface ChannelSyncOptions {
  projectIds?: string[];
  limit?: number;
}

export async function syncChannelWithYouTube(channelId: string, options: ChannelSyncOptions = {}) {
  const stored = (await fs.readJson(tokenPath(channelId)).catch(() => null)) as StoredToken | null;
  if (!stored?.tokens) {
    throw new Error(`Channel "${channelId}" is not connected to YouTube yet.`);
  }

  const oauth2 = await createOAuthClient();
  oauth2.setCredentials(stored.tokens);
  const youtube = google.youtube({ version: 'v3', auth: oauth2 });

  const projectsDir = path.join(CHANNELS_DIR, channelId, 'projects');
  let projectDirs = (await fs.readdir(projectsDir).catch(() => [])).sort().reverse();

  if (options.projectIds?.length) {
    const allowed = new Set(options.projectIds);
    projectDirs = projectDirs.filter((d) => allowed.has(d));
  } else {
    const cap = Math.max(1, Math.min(100, options.limit ?? 10));
    projectDirs = projectDirs.slice(0, cap);
  }

  const linked: Array<{ projDir: string; manifestPath: string; manifest: any; youtubeId: string }> = [];
  const unlinked: Array<{ projDir: string; manifestPath: string; manifest: any; titles: string[] }> = [];

  for (const projDir of projectDirs) {
    const manifestPath = path.join(projectsDir, projDir, 'video.json');
    const manifest = await fs.readJson(manifestPath).catch(() => null);
    if (!manifest) continue;
    if (manifest.upload?.youtube_id) {
      linked.push({ projDir, manifestPath, manifest, youtubeId: manifest.upload.youtube_id });
    } else {
      const titles = [manifest.upload?.title, manifest.topic?.title_working].filter(Boolean) as string[];
      if (titles.length) unlinked.push({ projDir, manifestPath, manifest, titles });
    }
  }

  const matched: Array<{ projectId: string; youtubeId: string; title: string; status: string }> = [];

  // 1. Batch-fetch selected/capped linked videos in chunks of 50
  for (let i = 0; i < linked.length; i += 50) {
    const chunk = linked.slice(i, i + 50);
    const vRes = await youtube.videos.list({
      id: chunk.map((c) => c.youtubeId),
      part: ['snippet', 'status', 'statistics']
    });
    const byId = new Map((vRes.data.items || []).map((v) => [v.id, v]));
    for (const item of chunk) {
      const v = byId.get(item.youtubeId);
      if (!v?.id) continue;
      const updated = applyYouTubeVideoToManifest(item.manifest, v);
      item.manifest.status = updated.status;
      item.manifest.upload = updated.upload;
      await fs.writeJson(item.manifestPath, item.manifest, { spaces: 2 });
      matched.push({
        projectId: item.projDir,
        youtubeId: v.id,
        title: v.snippet?.title || item.projDir,
        status: updated.status
      });
    }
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
          for (const h of hitPairs) {
            const v = byId.get(h.videoId);
            if (!v?.id) continue;
            const updated = applyYouTubeVideoToManifest(h.proj.manifest, v);
            h.proj.manifest.status = updated.status;
            h.proj.manifest.upload = updated.upload;
            await fs.writeJson(h.proj.manifestPath, h.proj.manifest, { spaces: 2 });
            matched.push({
              projectId: h.proj.projDir,
              youtubeId: v.id,
              title: v.snippet?.title || h.proj.projDir,
              status: updated.status
            });
          }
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
  const stored = (await fs.readJson(tokenPath(channelId)).catch(() => null)) as StoredToken | null;
  if (!stored?.tokens) {
    throw new Error(`Channel "${channelId}" is not connected to YouTube yet.`);
  }

  const projectDir = path.join(CHANNELS_DIR, channelId, 'projects', projectId);
  const manifest = await fs.readJson(path.join(projectDir, 'video.json')).catch(() => null);
  const youtubeId = manifest?.upload?.youtube_id;
  if (!youtubeId) {
    throw new Error('Project has no youtube_id yet.');
  }

  const assetsDir = path.join(projectDir, 'assets');
  const assetFiles = await fs.readdir(assetsDir).catch(() => []);
  const thumbFile = assetFiles.find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f));
  if (!thumbFile) {
    throw new Error('No *-thumb.(png|jpg|webp) file found in assets/.');
  }

  const ext = path.extname(thumbFile).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';

  const oauth2 = await createOAuthClient();
  oauth2.setCredentials(stored.tokens);
  const youtube = google.youtube({ version: 'v3', auth: oauth2 });

  await youtube.thumbnails.set({
    videoId: youtubeId,
    media: {
      mimeType,
      body: fs.createReadStream(path.join(assetsDir, thumbFile))
    }
  });

  return { ok: true, youtubeId, thumbFile };
}
