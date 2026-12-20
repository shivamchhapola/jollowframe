import fs from 'fs-extra';
import path from 'path';
import { BASE_DIR, CHANNELS_DIR, isValidId, resolveSafeChild } from './paths';

const GLOBAL_SKILLS_DIR = path.join(BASE_DIR, 'global', 'engine', 'skills');

export interface LoadedSkillBrief {
	id: string;
	source: 'global' | 'channel';
	path: string;
	excerpt: string;
}

function stripFrontmatter(raw: string): string {
	const trimmed = raw.trimStart();
	if (!trimmed.startsWith('---')) return raw;
	const end = trimmed.indexOf('\n---', 3);
	if (end === -1) return raw;
	return trimmed.slice(end + 4).trim();
}

function compactMarkdown(raw: string, maxChars: number): string {
	const cleaned = stripFrontmatter(raw)
		.replace(/\r\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	if (cleaned.length <= maxChars) return cleaned;
	const sliced = cleaned.slice(0, maxChars);
	const lastBreak = sliced.lastIndexOf('\n');
	return (lastBreak > maxChars * 0.65 ? sliced.slice(0, lastBreak) : sliced).trim();
}

async function readSkillFile(
	filePath: string,
	id: string,
	source: 'global' | 'channel',
	maxChars: number
): Promise<LoadedSkillBrief | null> {
	if (!(await fs.pathExists(filePath))) return null;
	const raw = await fs.readFile(filePath, 'utf8').catch(() => '');
	if (!raw.trim()) return null;
	return {
		id,
		source,
		path: path.relative(BASE_DIR, filePath).replace(/\\/g, '/'),
		excerpt: compactMarkdown(raw, maxChars)
	};
}

export async function loadChannelSkills(channelId: string, maxCharsPerSkill = 1800): Promise<LoadedSkillBrief[]> {
	if (!isValidId(channelId)) return [];
	const skillsDir = resolveSafeChild(CHANNELS_DIR, channelId, 'skills');
	if (!skillsDir || !(await fs.pathExists(skillsDir))) return [];

	const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch(() => []);
	const loaded: LoadedSkillBrief[] = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const skillFile = path.join(skillsDir, entry.name, 'SKILL.md');
		const brief = await readSkillFile(skillFile, entry.name, 'channel', maxCharsPerSkill);
		if (brief) loaded.push(brief);
	}
	return loaded;
}

export async function loadGlobalSkill(skillId: string, maxChars = 1400): Promise<LoadedSkillBrief | null> {
	if (!isValidId(skillId)) return null;
	const skillFile = resolveSafeChild(GLOBAL_SKILLS_DIR, skillId, 'SKILL.md');
	if (!skillFile) return null;
	return readSkillFile(skillFile, skillId, 'global', maxChars);
}

export async function loadSkillsForStage(
	stage: 'ideas' | 'narration' | 'av_blueprint' | 'video',
	channelId: string,
	format: 'facts_explainer' | 'serialized_interactive' | 'general_shorts'
): Promise<LoadedSkillBrief[]> {
	const budget: Array<[string, number]> =
		stage === 'video'
			? [
					['givemotion', 9000],
					['narration-av-blueprint', 600]
				]
			: stage === 'ideas'
			? format === 'serialized_interactive'
				? [
						['video-hook-writer', 900],
						['youtube-shorts', 700],
						['story-interactive-fiction', 650],
						['story-series-continuity', 550]
					]
				: [
						['video-hook-writer', 950],
						['youtube-shorts', 800],
						['storytelling-and-narrative', 650]
					]
			: stage === 'narration'
				? format === 'serialized_interactive'
					? [
							['narration-av-blueprint', 1400],
							['short-form-video-script', 900],
							['video-hook-writer', 850],
							['story-interactive-fiction', 700],
							['story-series-continuity', 600]
						]
					: [
							['narration-av-blueprint', 1600],
							['short-form-video-script', 1000],
							['video-hook-writer', 900],
							['youtube-shorts', 700],
							['storytelling-and-narrative', 650]
						]
				: [
						['narration-av-blueprint', 1900],
						['scripting-and-storyboarding', 950],
						['givemotion', 750]
					];

	const [globals, channelSkills] = await Promise.all([
		Promise.all(budget.map(([id, max]) => loadGlobalSkill(id, max))),
		loadChannelSkills(channelId, stage === 'ideas' ? 1600 : 1800)
	]);

	return [...channelSkills, ...globals.filter((g): g is LoadedSkillBrief => g !== null)];
}

export function formatSkillsPromptBlock(skills: LoadedSkillBrief[]): string {
	if (skills.length === 0) return '';
	return skills
		.map((s) => `### Skill: ${s.id} (${s.source})\n${s.excerpt}`)
		.join('\n\n');
}

export async function listEngineSkillsSummary(): Promise<Array<{ id: string; path: string }>> {
	const entries = await fs.readdir(GLOBAL_SKILLS_DIR, { withFileTypes: true }).catch(() => []);
	const list: Array<{ id: string; path: string }> = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const skillFile = path.join(GLOBAL_SKILLS_DIR, entry.name, 'SKILL.md');
		if (await fs.pathExists(skillFile)) {
			list.push({ id: entry.name, path: `global/engine/skills/${entry.name}/SKILL.md` });
		}
	}
	return list.sort((a, b) => a.id.localeCompare(b.id));
}
