export type ChannelFormat = 'facts_explainer' | 'serialized_interactive' | 'general_shorts';
export type IdeaMode = 'standalone' | 'new_story' | 'next_episode';
export type IdeaStatus = 'backlog' | 'approved' | 'dismissed' | 'promoted';

export interface StorySummary {
	storyId: string;
	title: string;
	genre?: string;
	status?: string;
	premise?: string;
	location?: string;
	rulesDiscovered?: string[];
	inventory?: string[];
	openingChoices?: { A?: string; B?: string };
}

export interface IdeaItem {
	id: string;
	channelId: string;
	format: ChannelFormat;
	mode: IdeaMode;
	storyId?: string | null;
	title: string;
	hook: string;
	premise: string;
	angle?: string;
	visualStyle?: string;
	location?: string;
	choices?: { A: string; B: string } | null;
	sourcesToCheck?: string[];
	status: IdeaStatus;
	promotedProjectId?: string | null;
	promotedStoryId?: string | null;
	modelUsed?: string;
	createdAt: string;
}

export interface IdeasResponse {
	channel: {
		id: string;
		name: string;
		description: string;
		format: ChannelFormat;
		formatLabel: string;
		allowedStyles: string[];
		narratorTone?: string;
		existingCount: number;
		stories: StorySummary[];
		skillsLoaded?: string[];
	};
	ideas: IdeaItem[];
	gateway: {
		id?: 'omniroute' | 'freellmapi';
		label?: string;
		reachable: boolean;
		needsKey: boolean;
		ready: boolean;
		models: string[];
		error?: string;
	};
}
