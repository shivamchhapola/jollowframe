export type VideoStatus =
	| 'published'
	| 'scheduled'
	| 'qc_passed'
	| 'rendered'
	| 'scripted'
	| 'concept'
	| string;

export interface VideoStats {
	viewCount?: number;
	likeCount?: number;
	commentCount?: number;
}

export interface VideoUpload {
	title?: string;
	description?: string;
	tags?: string[];
	categoryId?: string;
	privacy?: 'private' | 'unlisted' | 'public';
	scheduled_time_utc?: string | null;
	youtube_id?: string | null;
	youtube_thumbnail_url?: string | null;
	stats?: VideoStats;
	last_synced_utc?: string | null;
}

export interface VideoTopic {
	title_working?: string;
	subject?: string;
	narrator?: string;
	genre_or_style?: string;
	story_id?: string;
	episode?: number;
	verified_sources?: string[];
}

export interface VideoTechnical {
	engine?: string;
	resolution?: [number, number];
	fps?: number;
	duration_frames?: number;
	source_path?: string;
}

export interface VideoContent {
	script?: string;
	target_duration_sec?: number;
	has_humor?: boolean;
}

export interface ProjectSummary {
	id: string;
	channelId: string;
	channelName?: string;
	status?: VideoStatus;
	hasVideo?: boolean;
	videoPath?: string | null;
	thumbnailUrl?: string | null;
	topic?: VideoTopic;
	content?: VideoContent;
	technical?: VideoTechnical;
	upload?: VideoUpload;
	thumbnail?: {
		file?: string;
		headline?: string;
		kicker?: string;
		subline?: string;
		motif?: string;
		highlight?: string;
		generatedAt?: string;
		modelUsed?: string;
		mode?: string;
	};
}

export interface ProjectDetail extends ProjectSummary {
	manifestId?: string;
	sourceFiles?: string[];
	assetFiles?: string[];
	error?: string;
}

export interface OverviewChannel {
	id: string;
	name: string;
	description?: string;
	targetFrequencyPerDay?: number;
	avatarUrl?: string | null;
	youtubeConnected?: boolean;
	youtubeChannelTitle?: string | null;
	hasClientSecret?: boolean;
	projectCount: number;
	renderedCount: number;
	publishedCount: number;
	scheduledCount: number;
	readyCount: number;
	draftCount: number;
	totalViews: number;
	totalLikes: number;
	totalComments: number;
	sizeBytes: number;
	projects: ProjectSummary[];
}

export interface ChannelDetail {
	id?: string;
	name?: string;
	description?: string;
	targetFrequencyPerDay?: number;
	avatarUrl?: string | null;
	projects?: ProjectSummary[];
	error?: string;
}

export interface YouTubeStatus {
	hasClientSecret: boolean;
	connected: boolean;
	youtubeChannelTitle: string | null;
	youtubeChannelId?: string | null;
	connectedAt?: string | null;
}
