import fs from 'fs-extra';
import path from 'path';
import crypto from 'node:crypto';
import { checkGatewayHealth, getActiveGatewayConfig } from './gateways';
import { CHANNELS_DIR, isValidId, resolveSafeChild } from './paths';
import { formatSkillsPromptBlock, loadSkillsForStage } from './skills';
import { formatResearchContext, searchWebViaGateway } from './research';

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

export interface ChannelIdeaContext {
	channelId: string;
	name: string;
	description: string;
	format: ChannelFormat;
	targetFrequencyPerDay: number;
	narratorTone?: string;
	allowedStyles: string[];
	existingTitles: string[];
	stories: StorySummary[];
	playbookSnippet: string;
	skillsLoaded: string[];
}

function detectFormat(channelJson: Record<string, any>): ChannelFormat {
	if (channelJson?.storyManagement?.structure === 'arc-based') {
		return 'serialized_interactive';
	}
	const desc = `${channelJson?.description || ''} ${channelJson?.defaultNarrator?.profileId || ''}`.toLowerCase();
	if (/(fact|science|history|myster|discover|phenomen|explainer|curious)/.test(desc)) {
		return 'facts_explainer';
	}
	return 'general_shorts';
}

export function formatLabel(format: ChannelFormat): string {
	switch (format) {
		case 'serialized_interactive':
			return 'Serialized · Interactive A/B';
		case 'facts_explainer':
			return 'Facts & Discovery Explainer';
		default:
			return 'YouTube Shorts';
	}
}

function ideasPath(channelId: string): string | null {
	if (!isValidId(channelId)) return null;
	return resolveSafeChild(CHANNELS_DIR, channelId, 'ideas.json');
}

function slugify(input: string): string {
	return input
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40) || 'idea';
}

export async function readIdeas(channelId: string): Promise<IdeaItem[]> {
	const file = ideasPath(channelId);
	if (!file) return [];
	const data = await fs.readJson(file).catch(() => null);
	return Array.isArray(data) ? data : [];
}

export async function writeIdeas(channelId: string, ideas: IdeaItem[]): Promise<void> {
	const file = ideasPath(channelId);
	if (!file) throw new Error(`Invalid channel ID: "${channelId}"`);
	await fs.ensureDir(path.dirname(file));
	await fs.writeJson(file, ideas, { spaces: 2 });
}

export async function getChannelIdeaContext(channelId: string): Promise<ChannelIdeaContext | null> {
	if (!isValidId(channelId)) return null;
	const channelDir = resolveSafeChild(CHANNELS_DIR, channelId);
	if (!channelDir) return null;
	const channelJson = await fs.readJson(path.join(channelDir, 'channel.json')).catch(() => null);
	if (!channelJson) return null;

	const format = detectFormat(channelJson);
	const existingTitles: string[] = [];

	// Existing project titles & subjects for deduplication
	const projectsDir = path.join(channelDir, 'projects');
	const projectDirs = await fs.readdir(projectsDir).catch(() => []);
	for (const d of projectDirs) {
		const manifest = await fs.readJson(path.join(projectsDir, d, 'video.json')).catch(() => null);
		if (manifest?.topic?.title_working) existingTitles.push(String(manifest.topic.title_working));
		if (manifest?.upload?.title && manifest.upload.title !== manifest?.topic?.title_working) {
			existingTitles.push(String(manifest.upload.title));
		}
	}

	// Existing story arcs for serialized channels
	const stories: StorySummary[] = [];
	const storiesDir = path.join(channelDir, 'stories');
	const storyDirs = (await fs.readdir(storiesDir).catch(() => [])).sort();
	for (const sd of storyDirs) {
		const s = await fs.readJson(path.join(storiesDir, sd, 'story.json')).catch(() => null);
		if (!s) continue;
		stories.push({
			storyId: s.storyId || sd,
			title: s.title || sd,
			genre: s.genre,
			status: s.status,
			premise: s.premise,
			location: s.visualStyle?.location,
			rulesDiscovered: Array.isArray(s.continuity?.rulesDiscovered) ? s.continuity.rulesDiscovered : [],
			inventory: Array.isArray(s.continuity?.inventory) ? s.continuity.inventory : [],
			openingChoices: s.openingChoices
		});
		if (s.title) existingTitles.push(String(s.title));
	}

	// Compose task-relevant global + channel skills from the engine
	const skills = await loadSkillsForStage('ideas', channelId, format);
	const playbookSnippet = formatSkillsPromptBlock(skills);

	return {
		channelId,
		name: channelJson.name || channelId,
		description: channelJson.description || '',
		format,
		targetFrequencyPerDay: Number(channelJson.targetFrequencyPerDay || 1),
		narratorTone: channelJson.defaultNarrator?.tone,
		allowedStyles: Array.isArray(channelJson.visualDefaults?.allowedStyles)
			? channelJson.visualDefaults.allowedStyles
			: [],
		existingTitles: [...new Set(existingTitles)],
		stories,
		playbookSnippet,
		skillsLoaded: skills.map((s) => s.id)
	};
}

function buildPrompts(
	ctx: ChannelIdeaContext,
	existingIdeaTitles: string[],
	options: {
		count: number;
		mode: IdeaMode;
		storyId?: string | null;
		winningVote?: string;
		focusTopic?: string;
		researchContext?: string;
	}
): { system: string; user: string } {
	const avoidList = [...new Set([...ctx.existingTitles, ...existingIdeaTitles])].slice(0, 60);
	const avoidBlock =
		avoidList.length > 0
			? `Do NOT repeat or closely duplicate any of these existing titles:\n${avoidList.map((t) => `- ${t}`).join('\n')}`
			: 'No existing titles yet.';

	const focusBlock = options.focusTopic?.trim()
		? `User focus / direction: "${options.focusTopic.trim()}"`
		: 'Choose strong, varied topics that fit this channel naturally.';

	if (ctx.format === 'serialized_interactive') {
		const story = options.storyId
			? ctx.stories.find((s) => s.storyId === options.storyId)
			: undefined;

		if (options.mode === 'next_episode' && story) {
			return {
				system: [
					`You are a viral YouTube Shorts story-room writer for "${ctx.name}".`,
					`Format: Interactive serialized PS1/PS2 horror-comedy where viewers vote A or B in the comments.`,
					`Rules: Play the horror straight so comedy hits harder; pair supernatural dread with petty modern problems; end with TWO equally disastrous, funny choices A and B; ban cliché AI names (Priya, Marcus, Lena, Elara, Acme) and slop phrasing ("Meanwhile...", "Little did they know...", "Let that sink in").`,
					ctx.playbookSnippet ? `Channel playbook excerpt:\n${ctx.playbookSnippet}` : '',
					`Respond with ONLY a valid JSON array (no markdown prose outside JSON).`
				]
					.filter(Boolean)
					.join('\n\n'),
				user: [
					`Generate exactly ${options.count} next-episode ideas for the ongoing story "${story.title}" (${story.storyId}).`,
					story.premise ? `Story premise: ${story.premise}` : '',
					story.location ? `Location: ${story.location}` : '',
					story.rulesDiscovered?.length ? `Established rules:\n${story.rulesDiscovered.map((r) => `- ${r}`).join('\n')}` : '',
					story.inventory?.length ? `Props / inventory:\n${story.inventory.map((i) => `- ${i}`).join('\n')}` : '',
					options.winningVote?.trim()
						? `Winning viewer comment / vote to honor right at the start: "${options.winningVote.trim()}"`
						: 'No winning vote specified — assume an escalation from the previous episode.',
					focusBlock,
					avoidBlock,
					`Return a JSON array of exactly ${options.count} objects with this exact shape:`,
					`[{"title":"Episode title","hook":"First 3-second muted-first visual + verbal hook","premise":"Concrete 2-3 sentence episode beat summary honoring continuity","angle":"Comedic contrast or twist","location":"Exact room/area","visualStyle":"ps1-ps2-low-poly","choices":{"A":"First disastrous funny option","B":"Second disastrous funny option"}}]`
				]
					.filter(Boolean)
					.join('\n\n')
			};
		}

		return {
			system: [
				`You are a viral YouTube Shorts series creator for "${ctx.name}".`,
				`Channel description: ${ctx.description}`,
				`Format: Interactive serialized PS1/PS2 horror-comedy Shorts ("Comments Decide"). Each story arc starts with a high-concept petty-adult-meets-supernatural premise and ends Episode 1 with TWO equally disastrous, hilarious viewer vote options A and B.`,
				`Anti-slop rules: Ban generic AI names (Priya, Marcus, Lena, Elara, Acme, Northwind) and cliché lines ("Meanwhile...", "Little did they know...", "Here's the thing"). Use concrete, grounded props and locations.`,
				ctx.playbookSnippet ? `Channel playbook excerpt:\n${ctx.playbookSnippet}` : '',
				`Respond with ONLY a valid JSON array (no extra commentary).`
			]
				.filter(Boolean)
				.join('\n\n'),
			user: [
				`Generate exactly ${options.count} brand-new interactive horror-comedy story arc concepts for "${ctx.name}".`,
				focusBlock,
				avoidBlock,
				`Return a JSON array of exactly ${options.count} objects with this exact shape:`,
				`[{"title":"Series title","hook":"0-3s visual + on-screen text hook","premise":"Concrete 2-3 sentence premise mixing dread with petty everyday problems","angle":"Core horror-comedy contrast","location":"Specific low-poly 3D location & time","visualStyle":"ps1-ps2-low-poly","choices":{"A":"Chaotic option A","B":"Chaotic option B"}}]`
			].join('\n\n')
		};
	}

	// facts_explainer or general_shorts
	const stylesLine = ctx.allowedStyles.length > 0
		? `Allowed visual styles: ${ctx.allowedStyles.join(', ')}.`
		: 'Visual style: pick a crisp vertical 9:16 style suited for the topic.';

	return {
		system: [
			`You are a YouTube Shorts researcher and idea strategist for "${ctx.name}".`,
			`Channel description: ${ctx.description}`,
			ctx.narratorTone ? `Narrator tone: ${ctx.narratorTone}` : '',
			stylesLine,
			`Goal: Generate surprising, factually grounded, scroll-stopping Short concepts that earn high 0-3s retention without clickbait lies or vague generalities.`,
			`STRICT TRUTH RULE: Never invent fake species names, fake towns, fake years, fake studies, or placeholder citations. Every concept must be a real, well-documented phenomenon (or directly grounded in the web research snippets below if provided). If unsure of a specific source URL, leave sourcesToCheck as [] instead of inventing labels.`,
			`Anti-slop rules: Avoid "Did you know...", "Here's the thing", "Let that sink in", delve, tapestry, realm, seamless, unleash, unlock, and overdone textbook facts.`,
			ctx.playbookSnippet ? `Active engine skills:\n\n${ctx.playbookSnippet}` : '',
			`Respond with ONLY a valid JSON array (no commentary outside JSON).`
		]
			.filter(Boolean)
			.join('\n\n'),
		user: [
			`Generate exactly ${options.count} distinct YouTube Shorts ideas for "${ctx.name}".`,
			focusBlock,
			options.researchContext
				? `Web research snippets (ground ideas in these real facts and cite their exact URLs/titles in sourcesToCheck):\n${options.researchContext}`
				: '',
			avoidBlock,
			`Return a JSON array of exactly ${options.count} objects with this exact shape:`,
			`[{"title":"Punchy working title","hook":"Concrete first 2-3 second opening hook (<=12 words, no 'Did you know')","premise":"Specific real-world subject matter & key surprising twist in 2 sentences","angle":"Curiosity gap angle in 4-8 words","visualStyle":"${ctx.allowedStyles[0] || '2d-vector'}","sourcesToCheck":[]}]`
		]
			.filter(Boolean)
			.join('\n\n')
	};
}

function extractJsonArray(rawText: string): unknown[] {
	const trimmed = rawText.trim();
	// Try direct parse
	try {
		const parsed = JSON.parse(trimmed);
		if (Array.isArray(parsed)) return parsed;
		if (Array.isArray(parsed?.ideas)) return parsed.ideas;
	} catch {}

	// Try extracting fenced code block
	const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
	if (fenced) {
		try {
			const parsed = JSON.parse(fenced[1].trim());
			if (Array.isArray(parsed)) return parsed;
			if (Array.isArray(parsed?.ideas)) return parsed.ideas;
		} catch {}
	}

	// Fallback: slice first [ to last ]
	const start = trimmed.indexOf('[');
	const end = trimmed.lastIndexOf(']');
	if (start >= 0 && end > start) {
		const parsed = JSON.parse(trimmed.slice(start, end + 1));
		if (Array.isArray(parsed)) return parsed;
	}

	throw new Error('The model did not return a valid JSON array of ideas. Try again or pick another model.');
}

export async function generateIdeas(
	channelId: string,
	options: {
		count?: number;
		mode?: IdeaMode;
		storyId?: string | null;
		winningVote?: string;
		focusTopic?: string;
		model?: string;
		useWebResearch?: boolean;
	}
): Promise<{
	ok: boolean;
	added?: IdeaItem[];
	ideas?: IdeaItem[];
	modelUsed?: string;
	skillsUsed?: string[];
	researchUsed?: boolean;
	error?: string;
}> {
	const ctx = await getChannelIdeaContext(channelId);
	if (!ctx) {
		return { ok: false, error: `Channel "${channelId}" not found.` };
	}

	const config = await getActiveGatewayConfig();
	const health = await checkGatewayHealth(config.baseUrl, config.apiKey, true, config.label);
	if (!health.reachable) {
		return {
			ok: false,
			error: `${config.label} is not reachable. Start it in Settings first.`
		};
	}
	if (health.needsKey) {
		return {
			ok: false,
			error: `${config.label} rejected the API key. Add your API key in Settings.`
		};
	}

	const requestedModel = options.model?.trim();
	const availableModels = health.models || [];
	const preferredAutoModel =
		['narration-free', 'ideas-free', 'auto/best-free', 'auto/cheap', 'auto/fast'].find((m) =>
			availableModels.includes(m)
		) ||
		availableModels[0] ||
		'auto';
	const modelToUse =
		requestedModel && requestedModel !== 'auto' ? requestedModel : preferredAutoModel;

	const count = Math.max(1, Math.min(10, Math.floor(Number(options.count) || 5)));
	const mode: IdeaMode =
		ctx.format === 'serialized_interactive'
			? options.mode === 'next_episode'
				? 'next_episode'
				: 'new_story'
			: 'standalone';

	const existingIdeas = await readIdeas(channelId);

	let researchContext = '';
	let researchUsed = false;
	if (options.useWebResearch && ctx.format === 'facts_explainer') {
		const query = options.focusTopic?.trim()
			? `${options.focusTopic.trim()} bizarre true science history discovery`
			: 'strange real scientific discoveries weird true history phenomena';
		const sr = await searchWebViaGateway(query, 5);
		if (sr.ok && sr.results.length > 0) {
			researchContext = formatResearchContext(sr.results);
			researchUsed = Boolean(researchContext);
		}
	}

	const prompts = buildPrompts(
		ctx,
		existingIdeas.map((i) => i.title),
		{
			count,
			mode,
			storyId: options.storyId,
			winningVote: options.winningVote,
			focusTopic: options.focusTopic,
			researchContext
		}
	);

	const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 90000);

	try {
		const res = await fetch(endpoint, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
			},
			body: JSON.stringify({
				model: modelToUse,
				temperature: 0.85,
				messages: [
					{ role: 'system', content: prompts.system },
					{ role: 'user', content: prompts.user }
				]
			}),
			signal: controller.signal
		});

		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			return {
				ok: false,
				error: `${config.label} returned HTTP ${res.status}: ${errText.slice(0, 220) || res.statusText}`
			};
		}

		const data = await res.json();
		const content = data?.choices?.[0]?.message?.content;
		const actualModel = data?.model || modelToUse;

		if (typeof content !== 'string' || !content.trim()) {
			return { ok: false, error: 'Model returned an empty response.' };
		}

		const rawList = extractJsonArray(content);
		const nowIso = new Date().toISOString();

		const added: IdeaItem[] = rawList
			.map((raw: any): IdeaItem | null => {
				const title = String(raw?.title || '').trim();
				const hook = String(raw?.hook || '').trim();
				const premise = String(raw?.premise || raw?.subject || '').trim();
				if (!title || (!hook && !premise)) return null;

				const choices =
					raw?.choices && (raw.choices.A || raw.choices.B)
						? { A: String(raw.choices.A || '').trim(), B: String(raw.choices.B || '').trim() }
						: null;

				const sources = Array.isArray(raw?.sourcesToCheck)
					? raw.sourcesToCheck.map((s: unknown) => String(s).trim()).filter(Boolean)
					: [];

				return {
					id: crypto.randomUUID().slice(0, 8),
					channelId,
					format: ctx.format,
					mode,
					storyId: mode === 'next_episode' ? options.storyId || null : null,
					title,
					hook,
					premise,
					angle: raw?.angle ? String(raw.angle).trim() : undefined,
					visualStyle: raw?.visualStyle ? String(raw.visualStyle).trim() : undefined,
					location: raw?.location ? String(raw.location).trim() : undefined,
					choices,
					sourcesToCheck: sources.length > 0 ? sources : undefined,
					status: 'backlog',
					modelUsed: actualModel,
					createdAt: nowIso
				};
			})
			.filter((x): x is IdeaItem => x !== null);

		if (added.length === 0) {
			return { ok: false, error: 'Parsed response contained no usable ideas.' };
		}

		const nextIdeas = [...added, ...existingIdeas];
		await writeIdeas(channelId, nextIdeas);

		return {
			ok: true,
			added,
			ideas: nextIdeas,
			modelUsed: actualModel,
			skillsUsed: ctx.skillsLoaded,
			researchUsed
		};
	} catch (err) {
		const msg =
			err instanceof Error && err.name === 'AbortError'
				? 'Generation timed out after 90 seconds.'
				: err instanceof Error
					? err.message
					: 'Idea generation failed.';
		return { ok: false, error: msg };
	} finally {
		clearTimeout(timer);
	}
}

export async function promoteIdea(channelId: string, ideaId: string): Promise<{
	ok: boolean;
	promotedProjectId?: string;
	promotedStoryId?: string;
	ideas?: IdeaItem[];
	error?: string;
}> {
	const ideas = await readIdeas(channelId);
	const idx = ideas.findIndex((i) => i.id === ideaId);
	if (idx === -1) return { ok: false, error: 'Idea not found.' };

	const idea = ideas[idx];
	if (idea.status === 'promoted') {
		return { ok: false, error: 'This idea has already been promoted.' };
	}

	const ctx = await getChannelIdeaContext(channelId);
	if (!ctx) return { ok: false, error: 'Channel not found.' };

	// New serialized story arc -> channels/<id>/stories/story-XX-<slug>/story.json
	if (idea.format === 'serialized_interactive' && idea.mode === 'new_story') {
		const storiesDir = path.join(CHANNELS_DIR, channelId, 'stories');
		const existing = await fs.readdir(storiesDir).catch(() => []);
		let maxNum = 0;
		for (const d of existing) {
			const m = /^story-(\d+)/i.exec(d);
			if (m) maxNum = Math.max(maxNum, Number(m[1]));
		}
		const storyId = `story-${String(maxNum + 1).padStart(2, '0')}-${slugify(idea.title)}`;
		const targetPath = path.join(storiesDir, storyId, 'story.json');
		await fs.ensureDir(path.dirname(targetPath));
		await fs.writeJson(
			targetPath,
			{
				storyId,
				channel: channelId,
				title: idea.title,
				genre: 'ps1-ps2-horror-comedy',
				status: 'backlog',
				visualStyle: {
					era: idea.visualStyle || 'ps1-ps2-low-poly',
					location: idea.location || 'TBD'
				},
				premise: idea.premise,
				hook: idea.hook,
				openingChoices: idea.choices || { A: '', B: '' }
			},
			{ spaces: 2 }
		);

		ideas[idx] = { ...idea, status: 'promoted', promotedStoryId: storyId };
		await writeIdeas(channelId, ideas);
		return { ok: true, promotedStoryId: storyId, ideas };
	}

	// Standalone video or next-episode concept -> channels/<id>/projects/NNN-<slug>/video.json
	const projectsDir = path.join(CHANNELS_DIR, channelId, 'projects');
	const existing = await fs.readdir(projectsDir).catch(() => []);
	let maxNum = 0;
	for (const d of existing) {
		const m = /^(\d+)-/.exec(d);
		if (m) maxNum = Math.max(maxNum, Number(m[1]));
	}
	const projectId = `${String(maxNum + 1).padStart(3, '0')}-${slugify(idea.title)}`;
	const manifestPath = path.join(projectsDir, projectId, 'video.json');
	await fs.ensureDir(path.dirname(manifestPath));
	await fs.writeJson(
		manifestPath,
		{
			id: projectId,
			channel: channelId,
			status: 'concept',
			topic: {
				title_working: idea.title,
				subject: idea.premise,
				hook: idea.hook,
				angle: idea.angle || undefined,
				story_id: idea.storyId || undefined,
				verified_sources: idea.sourcesToCheck || []
			},
			content: {
				script: '',
				target_duration_sec: 40
			},
			technical: {
				engine: 'givemotion',
				resolution: [1080, 1920],
				fps: 60
			},
			upload: {
				title: idea.title,
				description: '',
				tags: ['shorts'],
				privacy: 'private',
				scheduled_time_utc: null,
				youtube_id: null
			}
		},
		{ spaces: 2 }
	);

	ideas[idx] = { ...idea, status: 'promoted', promotedProjectId: projectId };
	await writeIdeas(channelId, ideas);
	return { ok: true, promotedProjectId: projectId, ideas };
}
