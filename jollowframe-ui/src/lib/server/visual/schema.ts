import type { ShotTemplateId, VisualBlueprint, VisualRenderer, VisualShot, VisualType } from './types';

export const VALID_VISUAL_TYPES: ReadonlySet<VisualType> = new Set([
	'photo',
	'footage',
	'map',
	'diagram',
	'illustration',
	'typography',
	'animation',
]);

export const VALID_RENDERERS: ReadonlySet<VisualRenderer> = new Set(['ffmpeg', 'givemotion', 'manim']);

export const VALID_TEMPLATES: ReadonlySet<ShotTemplateId> = new Set([
	'photo_ken_burns_editorial',
	'fullscreen_footage_captions',
	'map_location_markers',
	'scientific_cross_section',
	'timeline_sequence',
	'animated_stats_data',
	'editorial_title_hook',
	'split_screen_comparison',
	'archival_photo_labels',
]);

export const REAL_MEDIA_VISUAL_TYPES: ReadonlySet<VisualType> = new Set(['photo', 'footage']);

export type ValidationIssue = {
	path: string;
	message: string;
};

export type SchemaValidationResult = {
	valid: boolean;
	issues: ValidationIssue[];
};

function isFinitePositive(n: unknown): n is number {
	return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function isFiniteNonNegative(n: unknown): n is number {
	return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

/**
 * Compute real-media percentage across a list of shots measured by screen time.
 */
export function computeRealMediaPct(shots: VisualShot[], totalDurationSec: number): number {
	if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 0) return 0;
	let realSec = 0;
	for (const shot of shots) {
		const dur = Math.max(0, Number(shot.endTime) - Number(shot.startTime));
		if (shot.isRealMedia && !shot.usesIllustrativeFallback) {
			realSec += dur;
		}
	}
	return Math.round((realSec / totalDurationSec) * 1000) / 10;
}

/**
 * Deterministic validator for a VisualBlueprint JSON object.
 * Catches timing gaps, overlaps, invalid enums, missing required fields, and
 * mismatched total duration against the locked audio timeline.
 */
export function validateVisualBlueprint(
	blueprint: unknown,
	expectedDurationSec?: number,
	timingToleranceSec = 0.25,
): SchemaValidationResult {
	const issues: ValidationIssue[] = [];
	const push = (path: string, message: string) => issues.push({ path, message });

	if (!blueprint || typeof blueprint !== 'object') {
		return { valid: false, issues: [{ path: '$', message: 'VisualBlueprint must be an object.' }] };
	}

	const bp = blueprint as Partial<VisualBlueprint>;

	if (bp.version !== 1) push('version', `Expected version 1, got ${String(bp.version)}.`);
	if (!bp.projectId || typeof bp.projectId !== 'string') push('projectId', 'projectId is required.');
	if (!bp.channelId || typeof bp.channelId !== 'string') push('channelId', 'channelId is required.');
	if (!isFinitePositive(bp.totalDurationSec)) {
		push('totalDurationSec', 'totalDurationSec must be a positive finite number.');
	}
	if (
		!Array.isArray(bp.resolution) ||
		bp.resolution.length !== 2 ||
		!isFinitePositive(bp.resolution[0]) ||
		!isFinitePositive(bp.resolution[1])
	) {
		push('resolution', 'resolution must be a [width, height] tuple of positive numbers.');
	}
	if (!isFinitePositive(bp.fps)) push('fps', 'fps must be a positive number.');

	if (!Array.isArray(bp.shots) || bp.shots.length === 0) {
		push('shots', 'shots must be a non-empty array.');
		return { valid: false, issues };
	}

	const seenIds = new Set<string>();
	let prevEnd = 0;

	bp.shots.forEach((shot, i) => {
		const p = `shots[${i}]`;
		if (!shot || typeof shot !== 'object') {
			push(p, 'Shot must be an object.');
			return;
		}
		if (!shot.shotId || typeof shot.shotId !== 'string') {
			push(`${p}.shotId`, 'shotId is required.');
		} else if (seenIds.has(shot.shotId)) {
			push(`${p}.shotId`, `Duplicate shotId "${shot.shotId}".`);
		} else {
			seenIds.add(shot.shotId);
		}

		if (!isFiniteNonNegative(shot.startTime)) {
			push(`${p}.startTime`, 'startTime must be a non-negative finite number.');
		}
		if (!isFinitePositive(shot.endTime)) {
			push(`${p}.endTime`, 'endTime must be a positive finite number.');
		}
		if (
			isFiniteNonNegative(shot.startTime) &&
			isFinitePositive(shot.endTime) &&
			shot.endTime <= shot.startTime
		) {
			push(`${p}.endTime`, `endTime (${shot.endTime}) must be greater than startTime (${shot.startTime}).`);
		}

		if (isFiniteNonNegative(shot.startTime)) {
			if (i === 0 && shot.startTime > timingToleranceSec) {
				push(`${p}.startTime`, `First shot starts at ${shot.startTime}s instead of ~0s.`);
			}
			if (i > 0) {
				const gap = shot.startTime - prevEnd;
				if (Math.abs(gap) > timingToleranceSec) {
					push(
						`${p}.startTime`,
						gap > 0
							? `Gap of ${gap.toFixed(3)}s before shot ${shot.shotId} (prev end ${prevEnd.toFixed(3)}s).`
							: `Overlap of ${Math.abs(gap).toFixed(3)}s before shot ${shot.shotId} (prev end ${prevEnd.toFixed(3)}s).`,
					);
				}
			}
		}
		if (isFinitePositive(shot.endTime)) {
			prevEnd = shot.endTime;
		}

		if (!Array.isArray(shot.narrationLineIds)) {
			push(`${p}.narrationLineIds`, 'narrationLineIds must be an array.');
		}
		if (!VALID_VISUAL_TYPES.has(shot.visualType)) {
			push(`${p}.visualType`, `Invalid visualType "${String(shot.visualType)}".`);
		}
		if (!VALID_RENDERERS.has(shot.renderer)) {
			push(`${p}.renderer`, `Invalid renderer "${String(shot.renderer)}".`);
		}
		if (!VALID_TEMPLATES.has(shot.templateId)) {
			push(`${p}.templateId`, `Invalid templateId "${String(shot.templateId)}".`);
		}
		if (!shot.visualDescription || typeof shot.visualDescription !== 'string') {
			push(`${p}.visualDescription`, 'visualDescription is required.');
		}
		if (!Array.isArray(shot.assetSearchQueries)) {
			push(`${p}.assetSearchQueries`, 'assetSearchQueries must be an array.');
		}
		if (!shot.assetSourceRequirements || typeof shot.assetSourceRequirements !== 'object') {
			push(`${p}.assetSourceRequirements`, 'assetSourceRequirements is required.');
		}
		if (!Array.isArray(shot.selectedAssets)) {
			push(`${p}.selectedAssets`, 'selectedAssets must be an array.');
		}
		if (!shot.composition || typeof shot.composition !== 'object') {
			push(`${p}.composition`, 'composition is required.');
		}
		if (!shot.cameraMovement || typeof shot.cameraMovement !== 'object') {
			push(`${p}.cameraMovement`, 'cameraMovement is required.');
		}
		if (!shot.animationInstructions || typeof shot.animationInstructions !== 'object') {
			push(`${p}.animationInstructions`, 'animationInstructions is required.');
		}
		if (!shot.textOverlay || typeof shot.textOverlay !== 'object') {
			push(`${p}.textOverlay`, 'textOverlay is required.');
		}
		if (!shot.fallbackStrategy || typeof shot.fallbackStrategy !== 'object') {
			push(`${p}.fallbackStrategy`, 'fallbackStrategy is required.');
		} else if (!VALID_TEMPLATES.has(shot.fallbackStrategy.templateId)) {
			push(
				`${p}.fallbackStrategy.templateId`,
				`Invalid fallback templateId "${String(shot.fallbackStrategy.templateId)}".`,
			);
		}
	});

	if (isFinitePositive(bp.totalDurationSec)) {
		const endDrift = Math.abs(prevEnd - bp.totalDurationSec);
		if (endDrift > timingToleranceSec) {
			push(
				'shots',
				`Last shot ends at ${prevEnd.toFixed(3)}s, drifting ${endDrift.toFixed(3)}s from totalDurationSec (${bp.totalDurationSec.toFixed(3)}s).`,
			);
		}
	}

	if (isFinitePositive(expectedDurationSec) && isFinitePositive(bp.totalDurationSec)) {
		const drift = Math.abs(bp.totalDurationSec - expectedDurationSec);
		if (drift > timingToleranceSec) {
			push(
				'totalDurationSec',
				`VisualBlueprint duration (${bp.totalDurationSec.toFixed(3)}s) drifts ${drift.toFixed(3)}s from audio timeline (${expectedDurationSec.toFixed(3)}s).`,
			);
		}
	}

	return { valid: issues.length === 0, issues };
}
