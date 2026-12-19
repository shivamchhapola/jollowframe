export type CatKey = 'video' | 'audio' | 'review' | 'images' | 'thumbnails';

export interface CategoryStats {
	files: number;
	bytes: number;
}

export interface ProjectEntry {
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
	categories: Record<CatKey, CategoryStats>;
	totalBytes: number;
}

export interface ChannelExtra {
	channelId: string;
	channelName: string;
	folder: string;
	files: number;
	bytes: number;
}

export interface StorageReport {
	retentionDays: number;
	summary: {
		totalBytes: number;
		videoBytes: number;
		audioBytes: number;
		reviewBytes: number;
		imageBytes: number;
		thumbnailBytes: number;
		purgeableOlderCount: number;
		purgeableOlderBytes: number;
	};
	projects: ProjectEntry[];
	channelExtras: ChannelExtra[];
}

export function projectKey(p: ProjectEntry): string {
	return `${p.channelId}/${p.projectId}`;
}

export function extraKey(e: ChannelExtra): string {
	return `${e.channelId}/${e.folder}`;
}
