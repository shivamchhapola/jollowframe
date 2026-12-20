import type { ChannelFormat, VisualDirection } from '$lib/types/production';

export interface VideoLook {
	id: string;
	name: string;
	bestFor: string;
	paletteName: string;
	palette: VisualDirection['palette'];
	typography: VisualDirection['typography'];
	motion: string;
}

/**
 * Curated looks adapted from givemotion's `references/styles.md`.
 * Palettes are deliberately small and contrast-checked so every video starts
 * from a coherent system instead of an LLM-invented color set.
 */
export const VIDEO_LOOKS: VideoLook[] = [
	{
		id: 'editorial',
		name: 'Editorial',
		bestFor: 'Fact explainers, documentaries, data stories, science',
		paletteName: 'Editorial',
		palette: {
			bg: '#f3eee4',
			surface: '#fffaf0',
			ink: '#1b1a17',
			accent: '#c2410c',
			secondary: '#1e40af',
			danger: '#b91c1c'
		},
		typography: {
			displayFont: 'Playfair Display',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'calm and confident: out-quart 0.8-1.0s, mask-up lines, wipe/push transitions, slow camera push'
	},
	{
		id: 'midnight-tech',
		name: 'Midnight Tech',
		bestFor: 'Tech, AI, space, engineering, product launches',
		paletteName: 'Midnight Tech',
		palette: {
			bg: '#0b0d12',
			surface: '#151a23',
			ink: '#f2f4f8',
			accent: '#5b8cff',
			secondary: '#38e1c7',
			danger: '#ff5c7a'
		},
		typography: {
			displayFont: 'Space Grotesk',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'crisp: expo.out 0.5-0.7s entrances, mask-up word reveals, push/whip transitions, camera push 1.06'
	},
	{
		id: 'paper-whiteboard',
		name: 'Paper Whiteboard',
		bestFor: 'How-it-works, teaching, sketch-note explanations',
		paletteName: 'Paper Whiteboard',
		palette: {
			bg: '#fbfaf6',
			surface: '#f1ede2',
			ink: '#1e1e1e',
			accent: '#1971c2',
			secondary: '#e8590c',
			danger: '#c92a2a'
		},
		typography: {
			displayFont: 'Caveat',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'drawn, not animated: sketch/draw-on reveals, write-on labels, slow camera between steps'
	},
	{
		id: 'bold-pop',
		name: 'Bold Pop',
		bestFor: 'High-energy vertical shorts, recaps, youth/entertainment',
		paletteName: 'Bold Pop',
		palette: {
			bg: '#fff7e8',
			surface: '#ffe8c2',
			ink: '#1a1a2e',
			accent: '#e11d74',
			secondary: '#2a6df4',
			danger: '#d62828'
		},
		typography: {
			displayFont: 'Bebas Neue',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'punchy: back.out(1.8), fast cover/push transitions on beats, pop and elastic landings'
	},
	{
		id: 'swiss-grid',
		name: 'Swiss Grid',
		bestFor: 'Finance, B2B, architecture, clean information design',
		paletteName: 'Swiss Grid',
		palette: {
			bg: '#f5f5f2',
			surface: '#e8e8e2',
			ink: '#111111',
			accent: '#d62828',
			secondary: '#1d3557',
			danger: '#b91c1c'
		},
		typography: {
			displayFont: 'Space Grotesk',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'precise and mechanical: in-out-cubic/out-quart, wipe transitions, straight camera moves, no overshoot'
	},
	{
		id: 'neon-night',
		name: 'Neon Night',
		bestFor: 'Gaming, music, events, hype trailers',
		paletteName: 'Neon Night',
		palette: {
			bg: '#07060d',
			surface: '#15111f',
			ink: '#f5f3ff',
			accent: '#ff2bd6',
			secondary: '#00e5ff',
			danger: '#ff5c7a'
		},
		typography: {
			displayFont: 'Space Grotesk',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'aggressive: beat-cut whip/zoom-through, glitch/scramble reveals, shake hits, neon glow'
	},
	{
		id: 'soft-saas',
		name: 'Soft SaaS',
		bestFor: 'Apps, UI walkthroughs, friendly consumer products',
		paletteName: 'Soft SaaS',
		palette: {
			bg: '#f5f3ff',
			surface: '#ffffff',
			ink: '#1e1b4b',
			accent: '#4f46e5',
			secondary: '#db2777',
			danger: '#dc2626'
		},
		typography: {
			displayFont: 'Inter',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'friendly: spring/gentle, pop for chips and toasts, gliding camera and morph hand-overs'
	},
	{
		id: 'terminal',
		name: 'Terminal',
		bestFor: 'Code explainers, CLI demos, security and infra topics',
		paletteName: 'Terminal',
		palette: {
			bg: '#0d1117',
			surface: '#161b22',
			ink: '#e6edf3',
			accent: '#3fb950',
			secondary: '#58a6ff',
			danger: '#ff7b72'
		},
		typography: {
			displayFont: 'JetBrains Mono',
			bodyFont: 'Inter',
			monoFont: 'JetBrains Mono'
		},
		motion: 'typewriter and scramble reveals, blinking carets, focused camera pushes into the active line'
	}
];

export function getVideoLook(id: string | null | undefined): VideoLook | undefined {
	if (!id) return undefined;
	return VIDEO_LOOKS.find((l) => l.id === id);
}

/** Deterministic subject-fit look when the user leaves the selector on Auto. */
export function pickDefaultLookId(
	format: ChannelFormat,
	title = '',
	subject = '',
	style = ''
): string {
	const text = `${title} ${subject} ${style}`.toLowerCase();
	if (/\b(code|coding|program|developer|cli|terminal|linux|security|hack|software|api)\b/.test(text)) {
		return 'terminal';
	}
	if (/\b(ai|robot|space|quantum|computer|cyber|tech|engineering|physics|satellite|chip)\b/.test(text)) {
		return 'midnight-tech';
	}
	if (format === 'serialized_interactive') return 'bold-pop';
	if (format === 'facts_explainer') return 'editorial';
	return 'midnight-tech';
}

export function hexToRgb(hex: string): [number, number, number] | null {
	const s = String(hex || '').trim().replace('#', '');
	const full =
		s.length === 3
			? s
					.split('')
					.map((c) => c + c)
					.join('')
			: s;
	if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
	return [
		parseInt(full.slice(0, 2), 16),
		parseInt(full.slice(2, 4), 16),
		parseInt(full.slice(4, 6), 16)
	];
}

function channelLum(c: number): number {
	const v = c / 255;
	return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function contrastRatio(a: string, b: string): number {
	const ra = hexToRgb(a);
	const rb = hexToRgb(b);
	if (!ra || !rb) return 1;
	const la = 0.2126 * channelLum(ra[0]) + 0.7152 * channelLum(ra[1]) + 0.0722 * channelLum(ra[2]);
	const lb = 0.2126 * channelLum(rb[0]) + 0.7152 * channelLum(rb[1]) + 0.0722 * channelLum(rb[2]);
	const hi = Math.max(la, lb);
	const lo = Math.min(la, lb);
	return (hi + 0.05) / (lo + 0.05);
}

/** Ink must stay readable on both background and surface (WCAG AA large/body). */
export function palettePassesContrast(palette: VisualDirection['palette']): boolean {
	return contrastRatio(palette.ink, palette.bg) >= 4.5 && contrastRatio(palette.ink, palette.surface) >= 4.5;
}

// ---------------------------------------------------------------------------
// Procedural look generator
// ---------------------------------------------------------------------------
// The 8 curated looks stay as proven presets. The generator below encodes the
// same design rules those presets follow so a video never has to reuse the same
// palette: pick a color-wheel relationship + tone + energy, then derive every
// token from its ROLE with contrast enforced by math (not vibes):
//   bg/surface -> quiet stage, low saturation, far from accent in lightness
//   ink        -> >= 4.5:1 on bg AND surface (body copy)
//   accent     -> >= 3:1 on bg AND surface (large type, shapes, captions)
//   secondary  -> >= 3:1 on bg AND surface (supporting data / diagrams)
//   danger     -> red-family, >= 3:1 on bg AND surface (alerts only)
// Typography + motion personality come from the energy preset, so palette and
// motion stay coherent without a fixed scene template.

export type LookScheme = 'analogous' | 'complementary' | 'split' | 'triadic' | 'monochrome';
export type LookTone = 'light' | 'dark';
export type LookEnergy = 'calm' | 'crisp' | 'punchy' | 'friendly' | 'sketch' | 'terminal' | 'precise';

export interface LookRecipe {
	scheme: LookScheme;
	tone: LookTone;
	/** Base accent hue 0-360. */
	hue: number;
	energy: LookEnergy;
	/** Small deterministic variation seed (keeps a recipe reproducible). */
	seed: number;
}

export interface GeneratedVideoLook extends VideoLook {
	recipe: LookRecipe;
	contrast: {
		inkBg: number;
		inkSurface: number;
		accentBg: number;
		accentSurface: number;
		secondaryBg: number;
		secondarySurface: number;
	};
}

export const LOOK_SCHEMES: Array<{ id: LookScheme; label: string; description: string }> = [
	{ id: 'analogous', label: 'Analogous', description: 'Accent + neighbour hue — calm, cohesive' },
	{ id: 'complementary', label: 'Complementary', description: 'Opposite hues — high contrast tension' },
	{ id: 'split', label: 'Split complementary', description: 'Accent + two neighbours of opposite — vibrant' },
	{ id: 'triadic', label: 'Triadic', description: 'Three evenly spaced hues — playful, bold' },
	{ id: 'monochrome', label: 'Monochrome', description: 'One hue family — restrained, editorial' }
];

export const LOOK_TONES: Array<{ id: LookTone; label: string }> = [
	{ id: 'light', label: 'Light / paper' },
	{ id: 'dark', label: 'Dark / night' }
];

export const LOOK_ENERGIES: Array<{
	id: LookEnergy;
	label: string;
	description: string;
	typography: VisualDirection['typography'];
	motion: string;
}> = [
	{
		id: 'calm',
		label: 'Calm / Editorial',
		description: 'Playfair Display + measured, confident motion',
		typography: { displayFont: 'Playfair Display', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
		motion: 'calm and confident: out-quart 0.8-1.0s, mask-up lines, wipe/push transitions, slow camera push'
	},
	{
		id: 'crisp',
		label: 'Crisp / Tech',
		description: 'Space Grotesk + fast expo reveals',
		typography: { displayFont: 'Space Grotesk', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
		motion: 'crisp: expo.out 0.5-0.7s entrances, mask-up word reveals, push/whip transitions, camera push 1.06'
	},
	{
		id: 'punchy',
		label: 'Punchy / Pop',
		description: 'Bebas Neue + elastic overshoot and beat cuts',
		typography: { displayFont: 'Bebas Neue', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
		motion: 'punchy: back.out(1.8), fast cover/push transitions on beats, pop and elastic landings'
	},
	{
		id: 'friendly',
		label: 'Friendly / SaaS',
		description: 'Nunito + springy chips and gliding camera',
		typography: { displayFont: 'Nunito', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
		motion: 'friendly: spring/gentle, pop for chips and toasts, gliding camera and morph hand-overs'
	},
	{
		id: 'sketch',
		label: 'Sketch / Whiteboard',
		description: 'Caveat + draw-on reveals and write-on labels',
		typography: { displayFont: 'Caveat', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
		motion: 'drawn, not animated: sketch/draw-on reveals, write-on labels, slow camera between steps'
	},
	{
		id: 'terminal',
		label: 'Terminal / Code',
		description: 'JetBrains Mono + typewriter and caret reveals',
		typography: { displayFont: 'JetBrains Mono', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
		motion: 'typewriter and scramble reveals, blinking carets, focused camera pushes into the active line'
	},
	{
		id: 'precise',
		label: 'Precise / Swiss',
		description: 'Space Grotesk + mechanical, no-overshoot moves',
		typography: { displayFont: 'Space Grotesk', bodyFont: 'Inter', monoFont: 'JetBrains Mono' },
		motion: 'precise and mechanical: in-out-cubic/out-quart, wipe transitions, straight camera moves, no overshoot'
	}
];

export const DEFAULT_LOOK_RECIPE: LookRecipe = {
	scheme: 'split',
	tone: 'light',
	hue: 18,
	energy: 'calm',
	seed: 7
};

function clamp(n: number, lo: number, hi: number): number {
	return Math.min(hi, Math.max(lo, n));
}

function normalizeHue(h: number): number {
	return ((h % 360) + 360) % 360;
}

function hslToHex(h: number, s: number, l: number): string {
	const hh = normalizeHue(h) / 360;
	const ss = clamp(s, 0, 100) / 100;
	const ll = clamp(l, 0, 100) / 100;
	const hueToRgb = (p: number, q: number, t: number): number => {
		let tt = t;
		if (tt < 0) tt += 1;
		if (tt > 1) tt -= 1;
		if (tt < 1 / 6) return p + (q - p) * 6 * tt;
		if (tt < 1 / 2) return q;
		if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
		return p;
	};
	let r: number;
	let g: number;
	let b: number;
	if (ss === 0) {
		r = g = b = ll;
	} else {
		const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
		const p = 2 * ll - q;
		r = hueToRgb(p, q, hh + 1 / 3);
		g = hueToRgb(p, q, hh);
		b = hueToRgb(p, q, hh - 1 / 3);
	}
	const toHex = (v: number) =>
		Math.round(clamp(v, 0, 1) * 255)
			.toString(16)
			.padStart(2, '0');
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Small deterministic PRNG so the same recipe always produces the same look. */
function seededRandom(seed: number): () => number {
	let t = (Math.floor(Math.abs(seed)) + 0x6d2b79f5) >>> 0;
	return () => {
		t += 0x6d2b79f5;
		let r = Math.imul(t ^ (t >>> 15), 1 | t);
		r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
		return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
	};
}

function fitRoleColor(
	hue: number,
	sat: number,
	lightStart: number,
	backgrounds: string[],
	minRatio: number,
	tone: LookTone
): string {
	const start = clamp(lightStart, 0, 100);
	const first = hslToHex(hue, sat, start);
	if (backgrounds.every((bg) => contrastRatio(first, bg) >= minRatio)) return first;
	// On light stages push the role darker; on dark stages push it lighter.
	const dir = tone === 'light' ? -1 : 1;
	for (let step = 1; step <= 70; step++) {
		const l = clamp(start + dir * step, 0, 100);
		const hex = hslToHex(hue, sat, l);
		if (backgrounds.every((bg) => contrastRatio(hex, bg) >= minRatio)) return hex;
	}
	// Guaranteed readable extremes if the requested hue cannot reach the target.
	return tone === 'light' ? '#1b1a17' : '#f7f7f2';
}

function schemeSecondaryHue(scheme: LookScheme, baseHue: number): number {
	switch (scheme) {
		case 'analogous':
			return baseHue + 34;
		case 'complementary':
			return baseHue + 180;
		case 'split':
			return baseHue + 150;
		case 'triadic':
			return baseHue + 120;
		case 'monochrome':
		default:
			return baseHue;
	}
}

export function generateVideoLook(recipeInput: Partial<LookRecipe> = {}): GeneratedVideoLook {
	const recipe: LookRecipe = {
		scheme: recipeInput.scheme || DEFAULT_LOOK_RECIPE.scheme,
		tone: recipeInput.tone || DEFAULT_LOOK_RECIPE.tone,
		hue: normalizeHue(Number.isFinite(Number(recipeInput.hue)) ? Number(recipeInput.hue) : DEFAULT_LOOK_RECIPE.hue),
		energy: recipeInput.energy || DEFAULT_LOOK_RECIPE.energy,
		seed: Number.isFinite(Number(recipeInput.seed)) ? Math.round(Number(recipeInput.seed)) : DEFAULT_LOOK_RECIPE.seed
	};
	const energy = LOOK_ENERGIES.find((e) => e.id === recipe.energy) || LOOK_ENERGIES[0];
	const rng = seededRandom(recipe.seed * 97 + recipe.hue * 13 + recipe.scheme.length);
	const jitter = (amount: number) => (rng() * 2 - 1) * amount;

	const accentHue = normalizeHue(recipe.hue + jitter(8));
	const secondaryHue = normalizeHue(schemeSecondaryHue(recipe.scheme, recipe.hue) + jitter(10));
	const bgHue = normalizeHue(recipe.hue + (recipe.tone === 'dark' ? 12 : 4) + jitter(6));
	const dangerHue = normalizeHue((rng() > 0.5 ? 2 : 354) + jitter(6));
	const accentSat = clamp((recipe.tone === 'light' ? 76 : 82) + jitter(8), 55, 94);
	const secondarySat =
		recipe.scheme === 'monochrome' ? clamp(24 + jitter(8), 12, 42) : clamp(72 + jitter(8), 52, 92);

	const isLight = recipe.tone === 'light';
	const bg = isLight
		? hslToHex(bgHue, clamp(24 + jitter(6), 12, 38), clamp(94.5 + jitter(1.4), 91, 97))
		: hslToHex(bgHue, clamp(26 + jitter(6), 14, 40), clamp(7 + jitter(1.2), 5, 10));
	const surface = isLight
		? hslToHex(bgHue, clamp(18 + jitter(5), 8, 30), clamp(98.4 + jitter(0.6), 97, 99.5))
		: hslToHex(bgHue, clamp(24 + jitter(5), 12, 38), clamp(12 + jitter(1.5), 9.5, 15.5));

	const ink = fitRoleColor(
		bgHue,
		clamp(14 + jitter(6), 6, 28),
		isLight ? 11 : 95,
		[bg, surface],
		4.5,
		recipe.tone
	);
	const accent = fitRoleColor(accentHue, accentSat, isLight ? 43 : 66, [bg, surface], 3, recipe.tone);
	const secondary = fitRoleColor(
		secondaryHue,
		secondarySat,
		isLight ? 41 : 68,
		[bg, surface],
		3,
		recipe.tone
	);
	const danger = fitRoleColor(dangerHue, clamp(74 + jitter(8), 58, 90), isLight ? 45 : 66, [bg, surface], 3, recipe.tone);

	const toneLabel = isLight ? 'Light' : 'Dark';
	const schemeLabel = LOOK_SCHEMES.find((s) => s.id === recipe.scheme)?.label || recipe.scheme;
	const energyShort = energy.label.split('/')[0].trim();
	const name = `${energyShort} ${schemeLabel} (${toneLabel})`;
	const id = `custom-${recipe.energy}-${recipe.scheme}-${recipe.tone}-${Math.round(recipe.hue)}-${recipe.seed}`.toLowerCase();

	const palette = { bg, surface, ink, accent, secondary, danger };
	return {
		id,
		name,
		bestFor: `Generated ${energy.label.toLowerCase()} look · ${schemeLabel.toLowerCase()} palette`,
		paletteName: name,
		palette,
		typography: { ...energy.typography },
		motion: energy.motion,
		recipe,
		contrast: {
			inkBg: contrastRatio(ink, bg),
			inkSurface: contrastRatio(ink, surface),
			accentBg: contrastRatio(accent, bg),
			accentSurface: contrastRatio(accent, surface),
			secondaryBg: contrastRatio(secondary, bg),
			secondarySurface: contrastRatio(secondary, surface)
		}
	};
}

export interface CustomLookPayload {
	id: string;
	name: string;
	paletteName: string;
	palette: VisualDirection['palette'];
	typography: VisualDirection['typography'];
	motion: string;
	bestFor?: string;
}

/** Normalize a client-supplied custom look before it is stored in a blueprint. */
export function sanitizeCustomLook(input: unknown): CustomLookPayload | null {
	if (!input || typeof input !== 'object') return null;
	const raw = input as Record<string, any>;
	const hex = (v: unknown, fallback: string): string => {
		const s = String(v || '').trim();
		return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
	};
	const rawPalette = raw.palette && typeof raw.palette === 'object' ? raw.palette : {};
	const palette: VisualDirection['palette'] = {
		bg: hex(rawPalette.bg, '#f3eee4'),
		surface: hex(rawPalette.surface, '#fffaf0'),
		ink: hex(rawPalette.ink, '#1b1a17'),
		accent: hex(rawPalette.accent, '#c2410c'),
		secondary: hex(rawPalette.secondary, '#1e40af'),
		danger: hex(rawPalette.danger, '#b91c1c')
	};
	const rawTypo = raw.typography && typeof raw.typography === 'object' ? raw.typography : {};
	const allowedFonts = new Set(['Space Grotesk', 'Inter', 'Bebas Neue', 'Playfair Display', 'JetBrains Mono', 'Nunito', 'Caveat']);
	const font = (v: unknown, fallback: string): string => {
		const s = String(v || '').trim();
		return allowedFonts.has(s) ? s : fallback;
	};
	const idRaw = String(raw.id || 'custom').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 64);
	const name = String(raw.name || 'Custom Look').trim().slice(0, 60) || 'Custom Look';
	return {
		id: idRaw.startsWith('custom') ? idRaw : `custom-${idRaw}`,
		name,
		paletteName: String(raw.paletteName || name).trim().slice(0, 60) || name,
		palette,
		typography: {
			displayFont: font(rawTypo.displayFont, 'Space Grotesk'),
			bodyFont: font(rawTypo.bodyFont, 'Inter'),
			monoFont: font(rawTypo.monoFont, 'JetBrains Mono')
		},
		motion: String(raw.motion || LOOK_ENERGIES[1].motion).trim().slice(0, 240),
		bestFor: String(raw.bestFor || '').trim().slice(0, 120)
	};
}
