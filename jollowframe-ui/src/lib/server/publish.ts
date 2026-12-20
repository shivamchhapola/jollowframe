import fs from 'fs-extra';
import path from 'path';
import { spawn } from 'node:child_process';
import { CHANNELS_DIR, isValidId, resolveSafeChild, slugFromProjectId } from './paths';
import { callGatewayJson, loadOrCreateProductionDoc } from './production';
import { getVideoLook } from '$lib/video-looks';
import type { AiUsage, ProductionDocument, VisualDirection } from '$lib/types/production';

const CLI_REL = path.join('node_modules', 'givemotion', 'src', 'cli.js');

function getUiRoot(): string {
	const cwd = process.cwd();
	if (fs.existsSync(path.join(cwd, CLI_REL))) return cwd;
	const parent = path.resolve(cwd, '..');
	if (fs.existsSync(path.join(parent, CLI_REL))) return parent;
	return cwd;
}

function projectDirFor(channelId: string, projectId: string): string | null {
	if (!isValidId(channelId) || !isValidId(projectId)) return null;
	return resolveSafeChild(CHANNELS_DIR, channelId, 'projects', projectId);
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
	'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'can', 'for', 'from', 'has', 'have',
	'how', 'in', 'into', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'their', 'them', 'then',
	'there', 'these', 'they', 'this', 'to', 'was', 'we', 'were', 'what', 'when', 'where', 'which',
	'who', 'why', 'will', 'with', 'you', 'your', 'not', 'than', 'too', 'very', 'just', 'about'
]);

function clipWords(text: string, max: number): string {
	const clean = String(text || '').replace(/\s+/g, ' ').trim();
	if (clean.length <= max) return clean;
	const cut = clean.slice(0, max);
	const lastSpace = cut.lastIndexOf(' ');
	return `${(lastSpace > max * 0.55 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function extractKeywords(texts: string[], limit = 12): string[] {
	const counts = new Map<string, number>();
	for (const text of texts) {
		const words = String(text || '')
			.toLowerCase()
			.replace(/[^a-z0-9\s-]/g, ' ')
			.split(/\s+/)
			.map((w) => w.replace(/^-+|-+$/g, ''))
			.filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
		for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
		.map(([w]) => w)
		.slice(0, limit);
}

function hookText(doc: ProductionDocument): string {
	const selected = doc.narration.hookVariants?.find((h) => h.id === doc.narration.selectedHookId);
	return (
		selected?.spoken?.trim() ||
		doc.narration.hookVariants?.[0]?.spoken?.trim() ||
		doc.narration.lines[0]?.text?.trim() ||
		doc.brief.title ||
		''
	);
}

function cleanModelText(value: unknown, max: number): string {
	return String(value ?? '')
		.replace(/^["'`\s]+|["'`\s]+$/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);
}

function sanitizeTags(input: unknown, fallback: string[]): string[] {
	const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of raw) {
		const tag = String(item || '')
			.toLowerCase()
			.replace(/^#/, '')
			.replace(/[^a-z0-9\s-]/g, '')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 28);
		if (!tag || seen.has(tag)) continue;
		seen.add(tag);
		out.push(tag);
		if (out.length >= 14) break;
	}
	for (const tag of fallback) {
		if (out.length >= 14) break;
		if (!seen.has(tag)) {
			seen.add(tag);
			out.push(tag);
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// Publish metadata (title / description / tags)
// ---------------------------------------------------------------------------

export interface PublishMetadataResult {
	ok: boolean;
	title?: string;
	description?: string;
	tags?: string[];
	modelUsed?: string;
	usage?: AiUsage;
	mode?: 'ai' | 'local';
	error?: string;
}

export function buildLocalPublishMetadata(
	doc: ProductionDocument,
	channelName: string
): { title: string; description: string; tags: string[] } {
	const rawTitle = doc.brief.title || doc.narration.lines[0]?.text || 'Untitled Short';
	let title = clipWords(rawTitle, 92);
	if (title.endsWith('…')) title = `${title.slice(0, -1).trim()}`;
	title = title.slice(0, 100);

	const hook = hookText(doc);
	const lines = doc.narration.lines.map((l) => l.text.trim()).filter(Boolean);
	const summaryLines = lines.slice(1, 4).length ? lines.slice(1, 4) : lines.slice(0, 3);
	const subject = clipWords(doc.brief.subject || doc.brief.angle || '', 240);
	const summary = clipWords(summaryLines.join(' '), 420);
	const keywords = extractKeywords(
		[doc.brief.title, doc.brief.subject, doc.brief.angle, ...lines.slice(0, 5)].filter(Boolean),
		10
	);
	const hashtags = ['#shorts', ...keywords.slice(0, 3).map((k) => `#${k.replace(/[^a-z0-9]/g, '')}`)]
		.filter((h) => h.length > 1)
		.slice(0, 4);
	const description = [hook, subject, summary, hashtags.join(' ')]
		.filter(Boolean)
		.join('\n\n')
		.slice(0, 4500);
	const channelTag = channelName
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, '')
		.trim();
	const tags = sanitizeTags([...keywords, channelTag, 'shorts', 'short video'], ['shorts']);
	return { title, description, tags };
}

export async function generatePublishMetadata(
	channelId: string,
	projectId: string,
	options: { model?: string; extraPrompt?: string; mode?: 'ai' | 'local' } = {}
): Promise<PublishMetadataResult> {
	const projectDir = projectDirFor(channelId, projectId);
	if (!projectDir) return { ok: false, error: 'Invalid project.' };
	const manifestPath = path.join(projectDir, 'video.json');
	const manifest = await fs.readJson(manifestPath).catch(() => null);
	if (!manifest) return { ok: false, error: 'Project manifest not found.' };

	const loaded = await loadOrCreateProductionDoc(channelId, projectId);
	if (!loaded) return { ok: false, error: 'Project not found.' };
	const doc = loaded.doc;
	const channelName = loaded.channel.name;
	const local = buildLocalPublishMetadata(doc, channelName);
	const mode = options.mode || 'ai';

	let title = local.title;
	let description = local.description;
	let tags = local.tags;
	let modelUsed: string | undefined;
	let usage: AiUsage | undefined;

	if (mode === 'ai') {
		const extraPrompt = options.extraPrompt?.trim().slice(0, 400) || '';
		const lines = doc.narration.lines.map((l) => l.text.trim()).filter(Boolean);
		const scriptBlock = clipWords(lines.join(' '), 1300);
		const system = [
			'You write YouTube Shorts publishing metadata that is accurate to the script and irresistible without lying.',
			'Rules:',
			'- Title: <= 90 characters, curiosity-driven, no ALL CAPS clickbait, no emoji spam, no quotes.',
			'- Description: 300-650 characters, 2-4 short paragraphs, grounded ONLY in the provided script/brief, ending with 3-5 relevant hashtags.',
			'- Tags: 8-12 lowercase search terms (1-3 words each), no hashtags, no duplicates.',
			'- Never invent statistics, studies, places, or claims that are not in the brief/script.',
			'- Banned slop words: delve, tapestry, testament, realm, embark, beacon, seamless, game-changer, unleash, unlock, elevate, "Did you know", "In this video", "Let that sink in".',
			'Respond with ONLY a JSON object: {"title":"...","description":"...","tags":["..."]}'
		].join('\n');
		const user = [
			`Channel: ${channelName}`,
			`Working title: ${doc.brief.title || manifest.topic?.title_working || projectId}`,
			doc.brief.subject ? `Subject: ${clipWords(doc.brief.subject, 420)}` : '',
			doc.brief.angle ? `Angle: ${doc.brief.angle}` : '',
			`Hook: ${hookText(doc)}`,
			`Script: ${scriptBlock}`,
			manifest.upload?.title ? `Existing title: ${manifest.upload.title}` : '',
			extraPrompt ? `Extra instruction (follow closely): ${extraPrompt}` : '',
			'Return the JSON object now.'
		]
			.filter(Boolean)
			.join('\n');

		const res = await callGatewayJson(system, user, {
			model: options.model,
			stage: 'publish',
			temperature: 0.65,
			maxTokens: 700,
			timeoutMs: 45000
		});
		if (!res.ok || !res.data) {
			return { ok: false, error: res.error || 'Metadata generation failed.', usage: res.usage };
		}
		modelUsed = res.modelUsed;
		usage = res.usage;
		const data = res.data;
		const aiTitle = cleanModelText(data.title, 100);
		const aiDescription = String(data.description ?? '')
			.replace(/\r\n/g, '\n')
			.replace(/\n{3,}/g, '\n\n')
			.trim()
			.slice(0, 4500);
		if (aiTitle) title = aiTitle;
		if (aiDescription) description = aiDescription;
		tags = sanitizeTags(data.tags, local.tags);
	}

	const nextManifest = {
		...manifest,
		upload: {
			...(manifest.upload || {}),
			title,
			description,
			tags
		}
	};
	await fs.writeJson(manifestPath, nextManifest, { spaces: 2 });

	return { ok: true, title, description, tags, modelUsed, usage, mode };
}

// ---------------------------------------------------------------------------
// Thumbnail generator (tiny LLM concept + local HTML/SVG render)
// ---------------------------------------------------------------------------

type ThumbMotif = 'tree' | 'quake' | 'space' | 'ocean' | 'microbe' | 'clock' | 'code' | 'brain' | 'generic';
const THUMB_MOTIFS: ThumbMotif[] = ['tree', 'quake', 'space', 'ocean', 'microbe', 'clock', 'code', 'brain', 'generic'];

export interface ThumbnailConcept {
	headline: string;
	kicker: string;
	subline: string;
	motif: ThumbMotif;
	highlight: string;
}

export interface ThumbnailResult {
	ok: boolean;
	thumbFile?: string;
	concept?: ThumbnailConcept;
	modelUsed?: string;
	usage?: AiUsage;
	mode?: 'ai' | 'local';
	renderMs?: number;
	error?: string;
}

function detectMotif(text: string): ThumbMotif {
	const t = String(text || '').toLowerCase();
	if (/\b(tree|trees|root|roots|plant|plants|leaf|leaves|forest|eucalyptus|oak|sap|resin|flower|seed)\b/.test(t)) return 'tree';
	if (/\b(quake|earthquake|seismic|fault|tremor|volcano|magma|ground|soil)\b/.test(t)) return 'quake';
	if (/\b(space|planet|star|galaxy|orbit|moon|mars|jupiter|satellite|asteroid|cosmos|black hole)\b/.test(t)) return 'space';
	if (/\b(ocean|sea|wave|whale|shark|fish|brine|coral|water|deep|tide|marine)\b/.test(t)) return 'ocean';
	if (/\b(cell|microbe|bacteria|virus|tardigrade|protein|dna|gene|immune|blood|brain|neuron)\b/.test(t)) return 'microbe';
	if (/\b(time|clock|hour|minute|second|century|year|history|ancient|medieval)\b/.test(t)) return 'clock';
	if (/\b(code|coding|program|developer|cli|terminal|linux|software|api|hack|security|ai|algorithm)\b/.test(t)) return 'code';
	return 'generic';
}

function fallbackHeadline(title: string, thumbnailConcept: string): string {
	const quoted = /["'“”‘’]([^"'“”‘’]{3,32})["'“”‘’]/.exec(thumbnailConcept || '');
	if (quoted) return quoted[1].replace(/[^\w\s-]/g, '').trim().toUpperCase().split(/\s+/).slice(0, 4).join(' ');
	const words = String(title || '')
		.replace(/[^\w\s-]/g, ' ')
		.split(/\s+/)
		.filter((w) => w && !STOPWORDS.has(w.toLowerCase()));
	const picked = words.length <= 3 ? words : [words[0], words[words.length - 1]];
	const phrase = (picked.length ? picked : ['Watch', 'This']).join(' ').toUpperCase();
	return phrase.split(/\s+/).slice(0, 4).join(' ');
}

export function deriveLocalThumbnailConcept(
	doc: ProductionDocument,
	channelName: string
): ThumbnailConcept {
	const title = doc.brief.title || 'Untitled Short';
	const hook = hookText(doc);
	const heroTexts = (doc.avBlueprint.visual.scenes || [])
		.slice(0, 3)
		.map((s) => `${s.heroVisual} ${s.focalWord || ''}`)
		.join(' ');
	const motif = detectMotif(
		`${title} ${doc.brief.subject} ${doc.brief.angle} ${heroTexts} ${doc.avBlueprint.visual.thumbnailConcept || ''}`
	);
	const headline = fallbackHeadline(title, doc.avBlueprint.visual.thumbnailConcept || '');
	const headlineWords = headline.split(/\s+/).filter(Boolean);
	const highlight = headlineWords[headlineWords.length - 1] || headline;
	const angle = String(doc.brief.angle || '').trim();
	const kickerSource = angle || String(doc.brief.subject || '').trim() || channelName;
	const kicker = kickerSource
		.replace(/[^\w\s-]/g, ' ')
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 4)
		.join(' ')
		.toUpperCase();
	const subline = clipWords(
		hook || String(doc.narration.lines[0]?.text || doc.brief.subject || 'Watch the full story'),
		46
	);
	return { headline, kicker: kicker || 'WATCH NOW', subline, motif, highlight };
}

function normalizeThumbConcept(input: Partial<ThumbnailConcept>, fallback: ThumbnailConcept): ThumbnailConcept {
	const words = (v: unknown, maxWords: number, maxChars: number): string =>
		String(v || '')
			.replace(/["'“”‘’]/g, '')
			.replace(/[^\w\s?!&%-]/g, ' ')
			.replace(/\s+/g, ' ')
			.trim()
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, maxWords)
			.join(' ')
			.slice(0, maxChars)
			.toUpperCase();
	const headline = words(input.headline, 5, 34) || fallback.headline;
	const kicker = words(input.kicker, 5, 30) || fallback.kicker;
	const sublineRaw = String(input.subline || '')
		.replace(/["'“”‘’]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 52);
	const motif = THUMB_MOTIFS.includes(input.motif as ThumbMotif)
		? (input.motif as ThumbMotif)
		: fallback.motif;
	const hlRaw = String(input.highlight || '')
		.replace(/[^\w-]/g, '')
		.toUpperCase();
	const hl = headline.split(/\s+/).find((w) => w.replace(/[^\w-]/g, '').toUpperCase() === hlRaw);
	const highlight = hl || headline.split(/\s+/).pop() || headline;
	return { headline, kicker, subline: sublineRaw || fallback.subline, motif, highlight };
}

function escHtml(s: string): string {
	return String(s || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function hexAlpha(hex: string, alpha: number): string {
	const s = String(hex || '').replace('#', '');
	const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
	if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(0,0,0,${alpha})`;
	const r = parseInt(full.slice(0, 2), 16);
	const g = parseInt(full.slice(2, 4), 16);
	const b = parseInt(full.slice(4, 6), 16);
	return `rgba(${r},${g},${b},${alpha})`;
}

function headlineHtml(concept: ThumbnailConcept, accent: string): string {
	const words = concept.headline.split(/\s+/).filter(Boolean);
	const target = concept.highlight.replace(/[^\w-]/g, '').toLowerCase();
	let matched = false;
	return words
		.map((w) => {
			const clean = w.replace(/[^\w-]/g, '').toLowerCase();
			if (!matched && clean && clean === target) {
				matched = true;
				return `<span style="color:${accent}">${escHtml(w)}</span>`;
			}
			return escHtml(w);
		})
		.join(' ');
}

function motifSvg(motif: ThumbMotif, p: VisualDirection['palette']): string {
	const common = `stroke-linecap="round" stroke-linejoin="round"`;
	switch (motif) {
		case 'tree':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <circle cx="450" cy="285" r="245" fill="${hexAlpha(p.surface, 0.9)}" stroke="${p.ink}" stroke-width="12"/>
  <circle cx="330" cy="240" r="128" fill="${p.secondary}" opacity="0.92"/>
  <circle cx="575" cy="245" r="138" fill="${p.accent}" opacity="0.92"/>
  <circle cx="455" cy="155" r="124" fill="${p.secondary}" opacity="0.72"/>
  <path d="M418 585 C418 470 410 395 400 330 C435 348 468 348 502 330 C492 400 484 470 484 585 Z" fill="${p.ink}"/>
  <path d="M418 520 C350 555 290 575 205 585 M484 520 C555 555 615 575 700 585 M430 460 C380 500 340 525 300 540 M472 460 C520 500 560 525 600 540" fill="none" stroke="${p.ink}" stroke-width="18" ${common}/>
  <path d="M60 585 L170 585 L210 520 L250 635 L302 485 L354 600 L402 585 L840 585" fill="none" stroke="${p.accent}" stroke-width="20" ${common}/>
  <circle cx="492" cy="392" r="17" fill="${p.accent}" stroke="${p.ink}" stroke-width="6"/>
  <circle cx="470" cy="445" r="12" fill="${p.accent}" stroke="${p.ink}" stroke-width="5"/>
  <path d="M690 120 L760 120 M725 85 L725 155" stroke="${p.accent}" stroke-width="14" ${common}/>
</svg>`;
		case 'quake':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <circle cx="450" cy="300" r="235" fill="none" stroke="${p.accent}" stroke-width="22" opacity="0.9"/>
  <circle cx="450" cy="300" r="160" fill="none" stroke="${p.secondary}" stroke-width="18" opacity="0.85"/>
  <circle cx="450" cy="300" r="86" fill="${p.accent}"/>
  <path d="M40 520 L190 520 L240 450 L292 570 L350 400 L410 545 L470 465 L540 545 L605 420 L665 560 L720 480 L860 520" fill="none" stroke="${p.ink}" stroke-width="24" ${common}/>
  <path d="M130 180 L210 240 M770 180 L690 240 M90 350 L180 340 M810 350 L720 340" stroke="${p.secondary}" stroke-width="16" ${common}/>
  <rect x="640" y="120" width="90" height="90" rx="14" fill="${p.ink}" transform="rotate(18 685 165)"/>
  <rect x="160" y="110" width="70" height="70" rx="12" fill="${p.danger}" transform="rotate(-16 195 145)"/>
</svg>`;
		case 'space':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <circle cx="450" cy="320" r="190" fill="${p.accent}"/>
  <circle cx="395" cy="265" r="46" fill="${hexAlpha(p.bg, 0.25)}"/>
  <circle cx="515" cy="370" r="70" fill="${hexAlpha(p.bg, 0.18)}"/>
  <ellipse cx="450" cy="320" rx="330" ry="92" fill="none" stroke="${p.secondary}" stroke-width="24" transform="rotate(-18 450 320)"/>
  <circle cx="130" cy="150" r="16" fill="${p.ink}"/><circle cx="760" cy="120" r="22" fill="${p.accent}"/>
  <circle cx="800" cy="520" r="14" fill="${p.ink}"/><circle cx="160" cy="500" r="20" fill="${p.secondary}"/>
  <path d="M690 200 L760 270 M760 200 L690 270" stroke="${p.ink}" stroke-width="14" ${common}/>
</svg>`;
		case 'ocean':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <circle cx="450" cy="280" r="235" fill="${hexAlpha(p.secondary, 0.18)}"/>
  <path d="M40 360 Q150 270 260 360 T480 360 T700 360 T860 360" fill="none" stroke="${p.secondary}" stroke-width="26" ${common}/>
  <path d="M40 440 Q150 350 260 440 T480 440 T700 440 T860 440" fill="none" stroke="${p.accent}" stroke-width="26" ${common}/>
  <path d="M40 520 Q150 430 260 520 T480 520 T700 520 T860 520" fill="none" stroke="${p.ink}" stroke-width="22" ${common}/>
  <circle cx="300" cy="190" r="38" fill="none" stroke="${p.ink}" stroke-width="14"/>
  <circle cx="560" cy="150" r="26" fill="none" stroke="${p.accent}" stroke-width="12"/>
  <circle cx="700" cy="230" r="18" fill="${p.accent}"/>
</svg>`;
		case 'microbe':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <circle cx="450" cy="320" r="225" fill="${hexAlpha(p.surface, 0.9)}" stroke="${p.ink}" stroke-width="14"/>
  <path d="M450 100 C560 130 610 220 610 320 C610 440 540 540 450 545 C350 540 290 440 290 320 C290 220 340 130 450 100 Z" fill="${p.accent}" opacity="0.9"/>
  <circle cx="400" cy="275" r="42" fill="${p.bg}"/><circle cx="520" cy="370" r="54" fill="${p.bg}" opacity="0.9"/>
  <circle cx="455" cy="460" r="26" fill="${p.secondary}"/>
  ${Array.from({ length: 14 }, (_, i) => {
		const a = (i / 14) * Math.PI * 2;
		const x1 = 450 + Math.cos(a) * 240;
		const y1 = 320 + Math.sin(a) * 240;
		const x2 = 450 + Math.cos(a) * 292;
		const y2 = 320 + Math.sin(a) * 292;
		return `<line x1="${x1.toFixed(0)}" y1="${y1.toFixed(0)}" x2="${x2.toFixed(0)}" y2="${y2.toFixed(0)}" stroke="${p.secondary}" stroke-width="12" ${common}/>`;
	}).join('')}
</svg>`;
		case 'clock':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <circle cx="450" cy="320" r="235" fill="${p.surface}" stroke="${p.ink}" stroke-width="18"/>
  <circle cx="450" cy="320" r="180" fill="none" stroke="${p.secondary}" stroke-width="10" stroke-dasharray="18 22"/>
  <path d="M450 320 L450 175" stroke="${p.ink}" stroke-width="24" ${common}/>
  <path d="M450 320 L565 390" stroke="${p.accent}" stroke-width="24" ${common}/>
  <circle cx="450" cy="320" r="26" fill="${p.accent}"/>
  <path d="M90 190 A250 250 0 0 1 250 80 M810 450 A250 250 0 0 1 650 560" fill="none" stroke="${p.accent}" stroke-width="18" ${common}/>
</svg>`;
		case 'code':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <rect x="90" y="90" width="720" height="460" rx="28" fill="${p.surface}" stroke="${p.ink}" stroke-width="14"/>
  <rect x="90" y="90" width="720" height="86" rx="28" fill="${p.ink}"/>
  <circle cx="150" cy="133" r="14" fill="${p.danger}"/><circle cx="195" cy="133" r="14" fill="${p.accent}"/><circle cx="240" cy="133" r="14" fill="${p.secondary}"/>
  <path d="M175 255 L125 300 L175 345 M265 255 L315 300 L265 345 M380 245 L350 355" fill="none" stroke="${p.accent}" stroke-width="18" ${common}/>
  <rect x="390" y="285" width="330" height="24" rx="12" fill="${p.ink}" opacity="0.85"/>
  <rect x="390" y="345" width="250" height="24" rx="12" fill="${p.secondary}"/>
  <rect x="390" y="405" width="300" height="24" rx="12" fill="${p.ink}" opacity="0.5"/>
  <rect x="390" y="465" width="170" height="24" rx="12" fill="${p.accent}"/>
</svg>`;
		case 'brain':
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <path d="M300 530 C190 520 140 430 160 340 C110 250 160 140 270 130 C320 70 450 60 520 115 C630 90 740 160 735 270 C800 340 770 460 680 495 C650 560 520 585 450 540 C390 585 320 565 300 530 Z" fill="${p.accent}" opacity="0.92"/>
  <path d="M360 220 L470 310 L610 230 M470 310 L430 450 M470 310 L600 420" fill="none" stroke="${p.bg}" stroke-width="18" ${common}/>
  <circle cx="360" cy="220" r="26" fill="${p.secondary}"/><circle cx="610" cy="230" r="26" fill="${p.ink}"/>
  <circle cx="430" cy="450" r="26" fill="${p.ink}"/><circle cx="600" cy="420" r="26" fill="${p.secondary}"/>
</svg>`;
		default:
			return `<svg viewBox="0 0 900 640" width="900" height="640" xmlns="http://www.w3.org/2000/svg">
  <circle cx="450" cy="320" r="235" fill="${hexAlpha(p.surface, 0.92)}" stroke="${p.ink}" stroke-width="14"/>
  <circle cx="450" cy="320" r="165" fill="none" stroke="${p.secondary}" stroke-width="18"/>
  <path d="M500 130 L330 350 L455 350 L405 520 L610 285 L480 285 Z" fill="${p.accent}" stroke="${p.ink}" stroke-width="12" ${common}/>
  <path d="M100 180 L200 180 M100 240 L160 240 M740 470 L840 470 M780 530 L840 530" stroke="${p.ink}" stroke-width="14" ${common}/>
</svg>`;
	}
}

function buildThumbnailHtml(params: {
	concept: ThumbnailConcept;
	doc: ProductionDocument;
	channelName: string;
}): string {
	const { concept, doc, channelName } = params;
	const visual = doc.avBlueprint.visual;
	const look = getVideoLook(visual.lookId);
	const p = visual.palette;
	const display = visual.typography?.displayFont || look?.typography.displayFont || 'Space Grotesk';
	const body = visual.typography?.bodyFont || look?.typography.bodyFont || 'Inter';
	const headlineLen = concept.headline.length;
	const baseHeadlineSize =
		headlineLen <= 11 ? 190 : headlineLen <= 17 ? 158 : headlineLen <= 25 ? 130 : headlineLen <= 34 ? 106 : 92;
	const longestWord = concept.headline
		.split(/\s+/)
		.reduce((max, w) => Math.max(max, w.replace(/[^\w-]/g, '').length), 1);
	// Keep the longest word inside the 924px safe text column (avoids clipped display serifs).
	const headlineSize = Math.max(68, Math.min(baseHeadlineSize, Math.floor(860 / (longestWord * 0.66))));
	const sublineSize = concept.subline.length <= 26 ? 52 : concept.subline.length <= 40 ? 44 : 38;
	const isDark = (() => {
		const s = String(p.bg || '').replace('#', '');
		if (!/^[0-9a-fA-F]{6}$/.test(s)) return false;
		const r = parseInt(s.slice(0, 2), 16);
		const g = parseInt(s.slice(2, 4), 16);
		const b = parseInt(s.slice(4, 6), 16);
		return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.45;
	})();
	const shadow = isDark ? hexAlpha(p.ink, 0.35) : hexAlpha(p.ink, 0.22);
	const kicker = escHtml(concept.kicker || channelName);
	const brand = escHtml(channelName || doc.brief.format || '');
	const subline = escHtml(concept.subline);
	const headline = headlineHtml(concept, p.accent);
	const svg = motifSvg(concept.motif, p);

	return `<!doctype html>
<html lang="en" data-width="1080" data-height="1920" data-fps="30" data-duration="1">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1080px; height: 1920px; overflow: hidden; }
  body { background: ${p.bg}; color: ${p.ink}; }
  .thumb {
    position: relative; width: 1080px; height: 1920px; overflow: hidden;
    background:
      radial-gradient(circle at 84% 12%, ${hexAlpha(p.accent, isDark ? 0.34 : 0.22)} 0%, transparent 42%),
      radial-gradient(circle at 8% 86%, ${hexAlpha(p.secondary, isDark ? 0.28 : 0.2)} 0%, transparent 46%),
      ${p.bg};
    font-family: '${body}', Inter, sans-serif;
  }
  .grid {
    position: absolute; inset: 0; opacity: ${isDark ? 0.16 : 0.1};
    background-image: linear-gradient(${p.ink} 2px, transparent 2px), linear-gradient(90deg, ${p.ink} 2px, transparent 2px);
    background-size: 90px 90px;
    mask-image: radial-gradient(circle at 50% 46%, black 0%, transparent 78%);
    -webkit-mask-image: radial-gradient(circle at 50% 46%, black 0%, transparent 78%);
  }
  .frame { position: absolute; inset: 34px; border: 8px solid ${p.ink}; border-radius: 34px; pointer-events: none; }
  .corner { position: absolute; width: 150px; height: 150px; border: 16px solid ${p.accent}; }
  .corner.tl { top: 54px; left: 54px; border-right: 0; border-bottom: 0; border-top-left-radius: 28px; }
  .corner.br { bottom: 54px; right: 54px; border-left: 0; border-top: 0; border-bottom-right-radius: 28px; border-color: ${p.secondary}; }
  header { position: absolute; top: 92px; left: 82px; right: 82px; display: flex; align-items: flex-start; justify-content: space-between; gap: 26px; }
  .kicker {
    display: inline-block; max-width: 650px; background: ${p.accent}; color: ${isDark ? p.bg : p.surface};
    font-family: '${body}', Inter, sans-serif; font-weight: 900; font-size: 36px; line-height: 1.05;
    letter-spacing: 0.07em; text-transform: uppercase; padding: 18px 26px; border-radius: 16px;
    box-shadow: 9px 9px 0 ${p.ink};
  }
  .brand {
    max-width: 300px; text-align: right; font-weight: 800; font-size: 24px; line-height: 1.2;
    letter-spacing: 0.1em; text-transform: uppercase; opacity: 0.72; padding-top: 8px;
  }
  .headline {
    position: absolute; top: 250px; left: 78px; right: 78px;
    font-family: '${display}', '${body}', sans-serif; font-weight: 900;
    font-size: ${headlineSize}px; line-height: 0.9; letter-spacing: -0.025em;
    text-transform: uppercase; color: ${p.ink};
    text-shadow: 0 7px 0 ${shadow};
    overflow-wrap: normal; word-break: normal;
  }
  .hero { position: absolute; top: 800px; left: 70px; right: 70px; height: 660px; display: flex; align-items: center; justify-content: center; }
  .hero svg { width: 900px; height: 640px; filter: drop-shadow(14px 16px 0 ${shadow}); }
  footer { position: absolute; left: 78px; right: 78px; bottom: 88px; display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; }
  .subline {
    max-width: 820px; background: ${p.surface}; color: ${p.ink}; border: 7px solid ${p.ink};
    border-radius: 24px; padding: 22px 30px; font-weight: 800; font-size: ${sublineSize}px; line-height: 1.1;
    box-shadow: 13px 13px 0 ${p.accent};
  }
  .mark {
    flex: 0 0 auto; width: 124px; height: 124px; border-radius: 50%; background: ${p.accent};
    border: 7px solid ${p.ink}; display: flex; align-items: center; justify-content: center;
    box-shadow: 9px 9px 0 ${p.secondary};
  }
  .mark svg { width: 52px; height: 52px; margin-left: 7px; }
  .stamp {
    position: absolute; right: 68px; top: 640px; transform: rotate(6deg);
    background: ${p.secondary}; color: ${isDark ? p.bg : p.surface};
    font-weight: 900; font-size: 24px; letter-spacing: 0.12em; text-transform: uppercase;
    padding: 12px 18px; border-radius: 12px; border: 5px solid ${p.ink};
  }
</style>
</head>
<body>
  <div class="thumb">
    <div class="grid"></div>
    <div class="frame"></div>
    <div class="corner tl"></div>
    <div class="corner br"></div>
    <header>
      <div class="kicker">${kicker}</div>
      <div class="brand">${brand}</div>
    </header>
    <div class="headline">${headline}</div>
    <div class="stamp">${escHtml(doc.brief.format === 'serialized_interactive' ? 'Interactive' : 'Explained')}</div>
    <section class="hero">${svg}</section>
    <footer>
      <div class="subline">${subline}</div>
      <div class="mark" aria-hidden="true">
        <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><path d="M18 8 L92 50 L18 92 Z" fill="${isDark ? p.bg : p.surface}"/></svg>
      </div>
    </footer>
  </div>
</body>
</html>
`;
}

interface RunResult {
	code: number | null;
	stdout: string;
	stderr: string;
	error?: string;
}

function runStill(htmlPath: string, outPath: string): Promise<RunResult> {
	return new Promise((resolve) => {
		const uiRoot = getUiRoot();
		const cliPath = path.join(uiRoot, CLI_REL);
		const child = spawn(
			process.execPath,
			[cliPath, 'still', htmlPath, '-t', '0', '-o', outPath, '--width', '1080', '--height', '1920', '--json'],
			{ cwd: uiRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
		);
		let stdout = '';
		let stderr = '';
		let done = false;
		const timer = setTimeout(() => {
			if (done) return;
			done = true;
			try {
				spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
			} catch {
				/* ignore */
			}
			resolve({ code: null, stdout, stderr, error: 'Thumbnail render timed out.' });
		}, 60000);
		child.stdout?.on('data', (d) => {
			stdout += String(d);
		});
		child.stderr?.on('data', (d) => {
			stderr += String(d);
		});
		child.on('error', (err) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			resolve({ code: null, stdout, stderr, error: err.message });
		});
		child.on('close', (code) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			resolve({ code, stdout, stderr });
		});
	});
}

export async function generateThumbnail(
	channelId: string,
	projectId: string,
	options: { model?: string; extraPrompt?: string; mode?: 'ai' | 'local' } = {}
): Promise<ThumbnailResult> {
	const projectDir = projectDirFor(channelId, projectId);
	if (!projectDir) return { ok: false, error: 'Invalid project.' };
	const manifestPath = path.join(projectDir, 'video.json');
	const manifest = await fs.readJson(manifestPath).catch(() => null);
	if (!manifest) return { ok: false, error: 'Project manifest not found.' };

	const loaded = await loadOrCreateProductionDoc(channelId, projectId);
	if (!loaded) return { ok: false, error: 'Project not found.' };
	const doc = loaded.doc;
	const channelName = loaded.channel.name;
	const fallback = deriveLocalThumbnailConcept(doc, channelName);
	const mode = options.mode || 'ai';

	let concept = fallback;
	let modelUsed: string | undefined;
	let usage: AiUsage | undefined;

	if (mode === 'ai') {
		const extraPrompt = options.extraPrompt?.trim().slice(0, 300) || '';
		const heroTexts = (doc.avBlueprint.visual.scenes || [])
			.slice(0, 4)
			.map((s) => s.heroVisual)
			.filter(Boolean)
			.join('; ');
		const system = [
			'You are a YouTube Shorts thumbnail art director. Output ONLY compact JSON, no prose.',
			'JSON shape: {"headline":"2-4 UPPERCASE WORDS","kicker":"2-5 UPPERCASE WORDS","subline":"3-7 words","motif":"tree|quake|space|ocean|microbe|clock|code|brain|generic","highlight":"ONE WORD FROM HEADLINE"}.',
			'Rules: headline must be accurate to the script, readable at phone size, max 26 characters, no punctuation/quotes; highlight must be an exact word in headline; kicker frames the stakes or topic; subline adds a curiosity hook; pick the single best visual motif. Avoid slop words and lies.'
		].join('\n');
		const user = [
			`Channel: ${channelName}`,
			`Title: ${doc.brief.title}`,
			doc.brief.subject ? `Subject: ${clipWords(doc.brief.subject, 300)}` : '',
			doc.brief.angle ? `Angle: ${doc.brief.angle}` : '',
			`Hook: ${clipWords(hookText(doc), 200)}`,
			heroTexts ? `Key visuals: ${clipWords(heroTexts, 300)}` : '',
			doc.avBlueprint.visual.thumbnailConcept
				? `Thumbnail concept note: ${clipWords(doc.avBlueprint.visual.thumbnailConcept, 160)}`
				: '',
			extraPrompt ? `Extra instruction (follow closely): ${extraPrompt}` : '',
			'Return the JSON object now.'
		]
			.filter(Boolean)
			.join('\n');

		const res = await callGatewayJson(system, user, {
			model: options.model,
			stage: 'thumbnail',
			temperature: 0.85,
			maxTokens: 400,
			timeoutMs: 35000
		});
		if (!res.ok || !res.data) {
			return { ok: false, error: res.error || 'Thumbnail concept generation failed.', usage: res.usage };
		}
		modelUsed = res.modelUsed;
		usage = res.usage;
		concept = normalizeThumbConcept(res.data as Partial<ThumbnailConcept>, fallback);
	}

	// Render locally: tiny HTML -> givemotion still (Chrome headless) -> 1080x1920 PNG.
	const assetsDir = path.join(projectDir, 'assets');
	const reviewDir = path.join(projectDir, 'review');
	await fs.ensureDir(assetsDir);
	await fs.ensureDir(reviewDir);
	const slug = slugFromProjectId(projectId);
	const thumbFile = `${slug}-thumb.png`;
	const outPath = path.join(assetsDir, thumbFile);
	const htmlPath = path.join(reviewDir, 'thumbnail-source.html');
	const html = buildThumbnailHtml({ concept, doc, channelName });
	await fs.writeFile(htmlPath, html, 'utf8');
	const started = Date.now();
	const run = await runStill(htmlPath, outPath);
	const renderMs = Date.now() - started;
	const exists = await fs.pathExists(outPath);
	const stat = exists ? await fs.stat(outPath) : null;
	if (!exists || !stat || stat.size < 1000) {
		const detail = [run.error, run.stderr, run.stdout].filter(Boolean).join(' ').slice(0, 300);
		return {
			ok: false,
			error: `Local thumbnail render failed${detail ? `: ${detail}` : '.'}`,
			modelUsed,
			usage,
			mode
		};
	}

	const nextManifest = {
		...manifest,
		thumbnail: {
			file: thumbFile,
			headline: concept.headline,
			kicker: concept.kicker,
			subline: concept.subline,
			motif: concept.motif,
			highlight: concept.highlight,
			generatedAt: new Date().toISOString(),
			modelUsed: modelUsed || undefined,
			mode
		}
	};
	await fs.writeJson(manifestPath, nextManifest, { spaces: 2 });

	return {
		ok: true,
		thumbFile,
		concept,
		modelUsed,
		usage,
		mode,
		renderMs
	};
}
