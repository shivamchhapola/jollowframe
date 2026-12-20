<script lang="ts">
	import { onDestroy } from 'svelte';
	import { page } from '$app/stores';
	import Save from '@lucide/svelte/icons/save';
	import Zap from '@lucide/svelte/icons/zap';
	import Settings from '@lucide/svelte/icons/settings';
	import Check from '@lucide/svelte/icons/check';
	import { useStudio } from '$lib/studio.svelte';
	import { Breadcrumb } from '$lib/components/ui/breadcrumb';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import type { SelectOption } from '$lib/components/ui/select';
	import StageStepper, { type StudioStepId } from '$lib/components/studio/StageStepper.svelte';
	import ConceptGroundingStep from '$lib/components/studio/ConceptGroundingStep.svelte';
	import NarrationStep from '$lib/components/studio/NarrationStep.svelte';
	import AvBlueprintStep from '$lib/components/studio/AvBlueprintStep.svelte';
	import AudioStep from '$lib/components/studio/AudioStep.svelte';
	import VideoStep from '$lib/components/studio/VideoStep.svelte';
	import PublishStep from '$lib/components/studio/PublishStep.svelte';
	import JsonPreviewModal from '$lib/components/studio/JsonPreviewModal.svelte';
	import {
		computeAudioPlanHash,
		computeBlueprintHash,
		computeBriefHash,
		computeNarrationHash,
		computeScriptMetrics,
		isAvBlueprintStale,
		isNarrationStale,
		isPlaceholderSource,
		lintNarration
	} from '$lib/production-utils';
	import { describeStageAutoModel, type GatewayModelStage } from '$lib/gateway-models';
	import type { CustomLookPayload } from '$lib/video-looks';
	import type {
		AudioStatusPayload,
		ProductionDocument,
		TtsEngineId,
		VideoStatusPayload
	} from '$lib/types/production';

	const studio = useStudio();

	let channelId = $derived($page.params.channelId || '');
	let projectId = $derived($page.params.projectId || '');

	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let activeStep = $state<StudioStepId>('narration');

	let doc = $state<ProductionDocument | null>(null);
	let channelMeta = $state.raw<{
		id: string;
		name: string;
		format: string;
		allowedStyles: string[];
	} | null>(null);
	let storyMeta = $state.raw<{
		storyId: string;
		title: string;
		premise: string;
		location: string;
		rulesDiscovered: string[];
		inventory: string[];
		openingChoices: { A?: string; B?: string } | null;
	} | null>(null);
	let projectMeta = $state.raw<{
		id: string;
		status: string;
		hasAudio: boolean;
		hasVideo: boolean;
		youtubeId: string | null;
	} | null>(null);
	let gateway = $state.raw<{
		id?: string;
		label?: string;
		reachable: boolean;
		needsKey: boolean;
		ready: boolean;
		models: string[];
		error?: string;
	} | null>(null);

	let selectedModel = $state('auto');
	let dirty = $state(false);
	let saving = $state(false);
	let saveStatus = $state<{ ok: boolean; text: string } | null>(null);
	let autoRunning = $state(false);
	let generatingScope = $state<'full' | 'hooks' | 'ending' | 'blueprint' | null>(null);
	let genMessage = $state<{ ok: boolean; text: string } | null>(null);
	let researching = $state(false);
	let researchError = $state<string | null>(null);
	let researchProvider = $state<string | null>(null);
	let jsonOpen = $state(false);
	let audioStatus = $state.raw<AudioStatusPayload | null>(null);
	let videoStatus = $state.raw<VideoStatusPayload | null>(null);
	let synthBusyLineId = $state<string | null>(null);
	let synthBusyAll = $state(false);
	let assembling = $state(false);
	let audioMessage = $state<{ ok: boolean; text: string } | null>(null);

	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let genTimer: ReturnType<typeof setTimeout> | null = null;
	let audioTimer: ReturnType<typeof setTimeout> | null = null;

	function setAudioMessage(next: { ok: boolean; text: string } | null) {
		if (audioTimer) clearTimeout(audioTimer);
		audioMessage = next;
		if (next?.ok) {
			audioTimer = setTimeout(() => {
				audioMessage = null;
			}, 5000);
		}
	}

	function setSaveStatus(next: { ok: boolean; text: string } | null) {
		if (saveTimer) clearTimeout(saveTimer);
		saveStatus = next;
		if (next?.ok) {
			saveTimer = setTimeout(() => {
				saveStatus = null;
			}, 5000);
		}
	}

	function setGenMessage(next: { ok: boolean; text: string } | null) {
		if (genTimer) clearTimeout(genTimer);
		genMessage = next;
		if (next?.ok) {
			genTimer = setTimeout(() => {
				genMessage = null;
			}, 5000);
		}
	}

	onDestroy(() => {
		if (saveTimer) clearTimeout(saveTimer);
		if (genTimer) clearTimeout(genTimer);
		if (audioTimer) clearTimeout(audioTimer);
	});

	let metrics = $derived(
		doc ? computeScriptMetrics(doc.narration.lines, doc.narration.outroHoldSec) : computeScriptMetrics([])
	);
	let lintIssues = $derived(doc ? lintNarration(doc, metrics) : []);

	let modelStage = $derived<GatewayModelStage>(
		activeStep === 'video'
			? 'video'
			: activeStep === 'blueprint'
				? 'av_blueprint'
				: activeStep === 'narration'
					? 'narration'
					: 'ideas'
	);
	let modelOptions = $derived.by<SelectOption[]>(() => {
		const models = gateway?.models || [];
		const autoLabel = describeStageAutoModel(modelStage, models);
		return [
			{
				value: 'auto',
				label: autoLabel,
				description:
					modelStage === 'video'
						? 'Stage-specific default: video-free combo (Gemini-first, large-context fallbacks)'
						: modelStage === 'av_blueprint'
							? 'Stage-specific default: av-blueprint-free combo (qwen3.8-27b → gemini-lite; long blueprint JSON)'
							: modelStage === 'narration'
								? 'Stage-specific default: narration-free combo first'
								: 'Stage-specific default: ideas-free combo first'
			},
			...models.map((m) => ({ value: m, label: m }))
		];
	});

	async function loadAudioStatus(cId: string, pId: string) {
		const res = await fetch(`/api/studio/${encodeURIComponent(cId)}/${encodeURIComponent(pId)}/audio`);
		if (!res.ok) return;
		const json = await res.json();
		if (json?.ok) audioStatus = json;
	}

	async function loadVideoStatus(cId: string, pId: string): Promise<VideoStatusPayload | null> {
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(cId)}/${encodeURIComponent(pId)}/video`
			);
			if (!res.ok) return null;
			const json = await res.json();
			if (json?.ok) {
				videoStatus = json;
				return json as VideoStatusPayload;
			}
		} catch {
			// Non-fatal: Publish and Video tab show their own diagnostics.
		}
		return null;
	}

	async function loadProject(cId: string, pId: string) {
		const [res, , vStatus] = await Promise.all([
			fetch(`/api/studio/${encodeURIComponent(cId)}/${encodeURIComponent(pId)}`),
			loadAudioStatus(cId, pId),
			loadVideoStatus(cId, pId)
		]);
		const data = await res.json();
		if (!res.ok) throw new Error(data?.error || `Failed to load project (HTTP ${res.status}).`);
		doc = data.doc;
		channelMeta = data.channel;
		storyMeta = data.story;
		projectMeta = data.project;
		gateway = data.gateway;
		dirty = false;
		setSaveStatus(null);
		setGenMessage(null);
		setAudioMessage(null);
		researchError = null;
		const realSources = (data.doc?.brief?.verifiedSources || []).filter(
			(s: string) => s.trim() && !isPlaceholderSource(s)
		);
		const status = String(data.project?.status || 'concept');
		const hasAudio = Boolean(data.project?.hasAudio);
		const hasVideo = Boolean(data.project?.hasVideo);
		const videoReady = Boolean(
			vStatus?.ok &&
				vStatus.hasComposition &&
				vStatus.check?.ok &&
				vStatus.allApproved &&
				vStatus.output?.exists &&
				!vStatus.stale?.compositionVsTimeline &&
				!vStatus.stale?.renderVsComposition &&
				vStatus.videoLocked
		);
		if (status === 'published' || status === 'scheduled') {
			activeStep = 'publish';
		} else if (data.doc?.avBlueprint?.locked) {
			if (!hasAudio) activeStep = 'audio';
			else if (!hasVideo) activeStep = 'video';
			else if (!videoReady) activeStep = 'video';
			else activeStep = 'publish';
		} else if (data.doc?.narration?.locked) {
			activeStep = 'blueprint';
		} else if (
			data.doc?.narration?.lines?.length === 0 &&
			realSources.length === 0 &&
			data.doc?.brief?.format === 'facts_explainer'
		) {
			activeStep = 'concept';
		} else {
			activeStep = 'narration';
		}
	}

	$effect(() => {
		const cId = channelId;
		const pId = projectId;
		if (!cId || !pId) return;
		let cancelled = false;
		loading = true;
		loadError = null;
		loadProject(cId, pId)
			.then(() => {
				if (!cancelled) loading = false;
			})
			.catch((err) => {
				if (!cancelled) {
					loadError = err instanceof Error ? err.message : 'Failed to load studio project.';
					loading = false;
				}
			});
		return () => {
			cancelled = true;
		};
	});

	function markDirty() {
		dirty = true;
		setSaveStatus(null);
	}

	async function saveDoc(silent = false): Promise<boolean> {
		if (!doc || !channelId || !projectId) return false;
		saving = true;
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}`,
				{
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ doc })
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				setSaveStatus({ ok: false, text: data?.error || 'Could not save changes.' });
				return false;
			}
			doc = data.doc;
			if (projectMeta && data.status) {
				projectMeta = { ...projectMeta, status: data.status };
			}
			dirty = false;
			if (!silent) {
				setSaveStatus({ ok: true, text: 'Saved production.json and synced video.json.' });
			}
			studio.load(true);
			return true;
		} catch (err) {
			setSaveStatus({ ok: false, text: err instanceof Error ? err.message : 'Save failed.' });
			return false;
		} finally {
			saving = false;
		}
	}

	async function handleResearch(query: string) {
		if (!doc || !channelId || !projectId) return;
		researching = true;
		researchError = null;
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/research`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ query, maxResults: 5 })
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				researchError = data?.error || 'Web fact-check failed.';
				return;
			}
			researchProvider = data.provider || null;
			const results = Array.isArray(data.results) ? data.results : [];
			doc.brief.researchQuery = query;
			doc.brief.researchResults = results;
			const urls = results.filter((r: any) => r.selected && r.url).map((r: any) => String(r.url));

			if (urls.length > 0) {
				// Auto-replace placeholder labels once real verified URLs are retrieved
				const placeholderCount = doc.brief.verifiedSources.filter((s) => isPlaceholderSource(s)).length;
				const keptReal = doc.brief.verifiedSources.filter((s) => !isPlaceholderSource(s));
				doc.brief.verifiedSources = [...new Set([...keptReal, ...urls])];
				// Auto-lock Concept once real web sources ground a facts_explainer
				if (doc.brief.format === 'facts_explainer') {
					doc.brief.locked = true;
				}
				markDirty();
				await saveDoc(true);
				setSaveStatus({
					ok: true,
					text:
						placeholderCount > 0
							? `Replaced ${placeholderCount} placeholder source${placeholderCount === 1 ? '' : 's'} with ${urls.length} verified web URL${urls.length === 1 ? '' : 's'} and locked Concept.`
							: `Attached ${urls.length} verified web source${urls.length === 1 ? '' : 's'} via ${data.provider || 'search'}${doc.brief.format === 'facts_explainer' ? ' and locked Concept' : ''}.`
				});
			} else {
				researchError = 'Search returned no usable URLs. Try a more specific query.';
			}
		} catch (err) {
			researchError = err instanceof Error ? err.message : 'Search request failed.';
		} finally {
			researching = false;
		}
	}

	async function handleGenerateNarration(
		scope: 'full' | 'hooks' | 'ending',
		extraPrompt?: string
	): Promise<boolean> {
		if (!doc || !channelId || !projectId) return false;
		generatingScope = scope;
		setGenMessage(null);
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/generate-narration`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						doc,
						scope,
						model: selectedModel,
						...(extraPrompt ? { extraPrompt } : {})
					})
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok || !data.narration) {
				setGenMessage({ ok: false, text: data?.error || 'Narration generation failed.' });
				return false;
			}
			doc = {
				...doc,
				narration: data.narration,
				// Regenerating the script invalidates downstream Audio/Video ready locks (server clears them too).
				audio: { ...(doc.audio || { locked: false }), locked: false, lockedAt: null },
				video: { ...(doc.video || { locked: false }), locked: false, lockedAt: null }
			};
			// If script changed after AV Blueprint existed, auto-unlock AV without wiping it
			if (doc.avBlueprint.visual.scenes.length > 0 && isAvBlueprintStale(doc)) {
				doc = { ...doc, avBlueprint: { ...doc.avBlueprint, locked: false } };
			}
			dirty = false;
			setGenMessage({
				ok: true,
				text:
					scope === 'hooks'
						? `Added 1 new hook option via ${data.modelUsed || selectedModel}.`
						: scope === 'ending'
							? `Rewrote ending via ${data.modelUsed || selectedModel}.`
							: `Generated narration script via ${data.modelUsed || selectedModel}.`
			});
			return true;
		} catch (err) {
			setGenMessage({ ok: false, text: err instanceof Error ? err.message : 'Narration request failed.' });
			return false;
		} finally {
			generatingScope = null;
		}
	}

	async function handleGenerateBlueprint(
		extraPrompt?: string,
		lookId?: string,
		customLook?: CustomLookPayload | null
	): Promise<boolean> {
		if (!doc || !channelId || !projectId) return false;
		generatingScope = 'blueprint';
		setGenMessage(null);
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/generate-blueprint`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						doc,
						model: selectedModel,
						...(extraPrompt ? { extraPrompt } : {}),
						...(lookId && lookId !== 'auto' ? { lookId } : {}),
						...(customLook ? { customLook } : {})
					})
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok || !data.avBlueprint) {
				setGenMessage({ ok: false, text: data?.error || 'AV Blueprint generation failed.' });
				return false;
			}
			doc = {
				...doc,
				avBlueprint: data.avBlueprint,
				audio: { ...(doc.audio || { locked: false }), locked: false, lockedAt: null },
				video: { ...(doc.video || { locked: false }), locked: false, lockedAt: null }
			};
			dirty = false;
			setGenMessage({
				ok: true,
				text: `Generated AV Blueprint (voices, music, ${data.avBlueprint.sfx?.length || 0} SFX, ${data.avBlueprint.visual?.scenes?.length || 0} scenes) via ${data.modelUsed || selectedModel}.`
			});
			return true;
		} catch (err) {
			setGenMessage({ ok: false, text: err instanceof Error ? err.message : 'Blueprint request failed.' });
			return false;
		} finally {
			generatingScope = null;
		}
	}

	async function handleAutoBuildAll() {
		if (!doc || !gateway?.ready || autoRunning) return;
		autoRunning = true;
		try {
			activeStep = 'narration';
			const okScript = await handleGenerateNarration('full');
			if (!okScript) return;
			activeStep = 'blueprint';
			await handleGenerateBlueprint();
		} finally {
			autoRunning = false;
		}
	}

	async function toggleConceptLock() {
		if (!doc) return;
		doc.brief.locked = !doc.brief.locked;
		await saveDoc(false);
	}

	async function toggleNarrationLock() {
		if (!doc) return;
		doc.narration.locked = !doc.narration.locked;
		if (doc.narration.locked) {
			doc.narration.basedOnBriefHash = computeBriefHash(doc.brief);
		}
		await saveDoc(false);
	}

	async function toggleBlueprintLock() {
		if (!doc) return;
		doc.avBlueprint.locked = !doc.avBlueprint.locked;
		if (doc.avBlueprint.locked) {
			doc.avBlueprint.basedOnNarrationHash = computeNarrationHash(doc.narration);
		}
		await saveDoc(false);
	}

	async function toggleAudioLock() {
		if (!doc) return;
		const nextLocked = !doc.audio?.locked;
		doc.audio = {
			locked: nextLocked,
			lockedAt: nextLocked ? new Date().toISOString() : null,
			basedOnNarrationHash: nextLocked
				? computeNarrationHash(doc.narration)
				: doc.audio?.basedOnNarrationHash,
			basedOnBlueprintHash: nextLocked
				? computeAudioPlanHash(doc.avBlueprint)
				: doc.audio?.basedOnBlueprintHash
		};
		await saveDoc(false);
		await loadAudioStatus(channelId, projectId);
	}

	async function toggleVideoLock() {
		if (!doc) return;
		const nextLocked = !doc.video?.locked;
		doc.video = {
			locked: nextLocked,
			lockedAt: nextLocked ? new Date().toISOString() : null,
			basedOnNarrationHash: nextLocked
				? computeNarrationHash(doc.narration)
				: doc.video?.basedOnNarrationHash,
			basedOnBlueprintHash: nextLocked
				? computeBlueprintHash(doc.avBlueprint)
				: doc.video?.basedOnBlueprintHash
		};
		await saveDoc(false);
		await loadVideoStatus(channelId, projectId);
	}

	async function markNarrationSynced() {
		if (!doc) return;
		doc.narration.basedOnBriefHash = computeBriefHash(doc.brief);
		await saveDoc(false);
	}

	async function markBlueprintSynced() {
		if (!doc) return;
		doc.avBlueprint.basedOnNarrationHash = computeNarrationHash(doc.narration);
		await saveDoc(false);
	}

	async function handleSynthAll(opts: { engineOverride?: TtsEngineId; forceAll?: boolean }) {
		if (!doc || !channelId || !projectId) return;
		synthBusyAll = true;
		setAudioMessage(null);
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/audio/synth`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						doc,
						onlyMissingOrStale: !opts.forceAll,
						engineOverride: opts.engineOverride
					})
				}
			);
			const data = await res.json();
			if (data?.status) audioStatus = data.status;
			if (doc && data?.clearedAssembled) {
				doc = {
					...doc,
					audio: { ...(doc.audio || { locked: false }), locked: false, lockedAt: null },
					video: { ...(doc.video || { locked: false }), locked: false, lockedAt: null }
				};
			}
			if (projectMeta && (data.projectStatus || data.clearedAssembled)) {
				projectMeta = {
					...projectMeta,
					status: data.projectStatus || projectMeta.status,
					hasAudio: Boolean(data.status?.timeline)
				};
				studio.load(true);
			}
			dirty = false;
			if (!res.ok || !data?.ok) {
				setAudioMessage({ ok: false, text: data?.error || 'Audio synthesis failed.' });
				return;
			}
			const errNote = data.errors?.length ? ` (${data.errors.length} failed: ${data.errors[0].error})` : '';
			const batchNote = data.batchedCalls ? ` using ${data.batchedCalls} batched Gemini call${data.batchedCalls === 1 ? '' : 's'}` : '';
			const clearNote = data.clearedAssembled ? ' Previous assembled track cleared — click Assemble Master & Timeline.' : '';
			setAudioMessage({
				ok: !data.errors?.length,
				text: `Recorded ${data.synthesizedCount || 0} line clip(s)${batchNote}${errNote}.${clearNote}`
			});
		} catch (err) {
			setAudioMessage({ ok: false, text: err instanceof Error ? err.message : 'Audio synthesis failed.' });
		} finally {
			synthBusyAll = false;
		}
	}

	async function handleSynthLine(lineId: string, engineOverride?: TtsEngineId) {
		if (!doc || !channelId || !projectId) return;
		synthBusyLineId = lineId;
		setAudioMessage(null);
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/audio/synth`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						doc,
						lineIds: [lineId],
						onlyMissingOrStale: false,
						engineOverride
					})
				}
			);
			const data = await res.json();
			if (data?.status) audioStatus = data.status;
			if (doc && data?.clearedAssembled) {
				doc = {
					...doc,
					audio: { ...(doc.audio || { locked: false }), locked: false, lockedAt: null },
					video: { ...(doc.video || { locked: false }), locked: false, lockedAt: null }
				};
			}
			if (projectMeta && (data.projectStatus || data.clearedAssembled)) {
				projectMeta = {
					...projectMeta,
					status: data.projectStatus || projectMeta.status,
					hasAudio: Boolean(data.status?.timeline)
				};
				studio.load(true);
			}
			dirty = false;
			if (!res.ok || !data?.ok) {
				setAudioMessage({ ok: false, text: data?.error || 'Line recording failed.' });
				return;
			}
			setAudioMessage({
				ok: true,
				text: data.clearedAssembled
					? 'Line clip updated. Previous assembled track cleared — re-assemble when ready.'
					: 'Line clip updated.'
			});
		} catch (err) {
			setAudioMessage({ ok: false, text: err instanceof Error ? err.message : 'Line recording failed.' });
		} finally {
			synthBusyLineId = null;
		}
	}

	async function handleAssemble(opts: { includeMusic: boolean; includeSfx: boolean }) {
		if (!doc || !channelId || !projectId) return;
		assembling = true;
		setAudioMessage(null);
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/audio/assemble`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						doc,
						includeMusic: opts.includeMusic,
						includeSfx: opts.includeSfx,
						markAudioReady: true
					})
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				setAudioMessage({ ok: false, text: data?.error || 'Master assembly failed.' });
				return;
			}
			if (data.status) audioStatus = data.status;
			if (doc) {
				const assembledAt = new Date().toISOString();
				doc = {
					...doc,
					audio: {
						locked: true,
						lockedAt: assembledAt,
						basedOnNarrationHash: computeNarrationHash(doc.narration),
						basedOnBlueprintHash: computeAudioPlanHash(doc.avBlueprint)
					},
					video: { ...(doc.video || { locked: false }), locked: false, lockedAt: null }
				};
			}
			if (projectMeta && data.projectStatus) {
				projectMeta = { ...projectMeta, status: data.projectStatus, hasAudio: true };
			}
			dirty = false;
			setAudioMessage({
				ok: true,
				text: `Assembled narration.mp3, words.json & timeline.json (${data.status?.timeline?.totalDurationSec?.toFixed(2) || '?'}s). Audio marked ready.`
			});
			studio.load(true);
		} catch (err) {
			setAudioMessage({ ok: false, text: err instanceof Error ? err.message : 'Assembly failed.' });
		} finally {
			assembling = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			if (doc && !saving) saveDoc(false);
		}
	}

	let isShipped = $derived(
		projectMeta?.status === 'published' || projectMeta?.status === 'scheduled'
	);
	let realSourceCount = $derived(
		doc ? doc.brief.verifiedSources.filter((s) => s.trim() && !isPlaceholderSource(s)).length : 0
	);
	let narrationStale = $derived(doc ? isNarrationStale(doc) : false);
	let blueprintStale = $derived(doc ? isAvBlueprintStale(doc) : false);
	let audioStale = $derived(
		Boolean(
			audioStatus?.timeline &&
				doc &&
				(blueprintStale ||
					doc.narration.lines.some((line) => {
						const meta = audioStatus?.lines?.[line.id];
						return !meta || meta.stale;
					}))
		)
	);
	let videoStale = $derived(
		Boolean(
			projectMeta?.hasVideo &&
				(audioStale ||
					videoStatus?.stale?.compositionVsTimeline ||
					videoStatus?.stale?.renderVsComposition)
		)
	);
</script>

<svelte:window onkeydown={handleKeydown} />

<svelte:head>
	<title>{doc?.brief.title ? `${doc.brief.title} · Studio | Jollowframe` : 'Studio | Jollowframe'}</title>
</svelte:head>

{#if doc}
	<JsonPreviewModal bind:open={jsonOpen} {doc} />
{/if}

<div class="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
	<Breadcrumb
		items={[
			{ label: 'Studio', href: '/studio' },
			{ label: channelMeta?.name || channelId, href: `/studio/${channelId}` },
			{ label: projectId }
		]}
	/>

	{#if loading}
		<div class="flex flex-col gap-4">
			<Skeleton class="h-12 w-full rounded-xl" />
			<Skeleton class="h-14 w-full rounded-xl" />
			<Skeleton class="h-[460px] w-full rounded-xl" />
		</div>
	{:else if loadError || !doc}
		<Alert variant="destructive">{loadError || 'Project not found.'}</Alert>
	{:else}
		<!-- Header -->
		<header class="flex flex-col gap-4 border-b border-border pb-4 lg:flex-row lg:items-start lg:justify-between">
			<div class="min-w-0">
				<div class="flex flex-wrap items-center gap-2.5">
					<h1 class="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
						{doc.brief.title || projectId}
					</h1>
					<StatusBadge status={projectMeta?.status || 'concept'} />
					{#if dirty}
						<Badge variant="warning">Unsaved edits</Badge>
					{/if}
				</div>
				<p class="mt-1 font-mono text-xs text-muted-foreground">
					{channelId}/{projectId} · {doc.brief.format}
					{#if metrics.totalWords > 0}
						· {metrics.totalWords}w · ~{metrics.estimatedDurationSec}s
					{/if}
				</p>
			</div>

			<div class="flex shrink-0 flex-wrap items-center gap-2">
				{#if doc.narration.lines.length === 0 && doc.avBlueprint.visual.scenes.length === 0}
					<Button
						variant="outline"
						size="sm"
						disabled={!gateway?.ready || autoRunning || generatingScope !== null}
						onclick={handleAutoBuildAll}
						title="Generates Script & Narration followed by AV Blueprint back-to-back"
					>
						{#if autoRunning}
							<Spinner class="size-3.5" />
							Auto-Building…
						{:else}
							<Zap data-icon="inline-start" aria-hidden="true" />
							Auto-Build Script + AV
						{/if}
					</Button>
				{/if}
				<Button
					variant={dirty ? 'default' : 'secondary'}
					size="sm"
					disabled={saving}
					onclick={() => saveDoc(false)}
				>
					{#if saving}
						<Spinner class="size-3.5" />
						Saving…
					{:else if !dirty && saveStatus?.ok}
						<Check data-icon="inline-start" aria-hidden="true" />
						Saved
					{:else}
						<Save data-icon="inline-start" aria-hidden="true" />
						Save
					{/if}
				</Button>
			</div>
		</header>

		{#if gateway && !gateway.ready}
			<Alert variant="warning" class="text-xs">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<span>
						{gateway.label || 'AI Gateway'} is {gateway.reachable ? 'reachable but rejected the API key' : 'not running'}.
						You can still edit and save manually, or connect it in Settings for AI auto-generation.
					</span>
					<Button href="/settings" variant="outline" size="sm" class="h-7 shrink-0 text-xs">
						<Settings data-icon="inline-start" aria-hidden="true" />
						Settings
					</Button>
				</div>
			</Alert>
		{/if}

		{#if saveStatus}
			<Alert
				variant={saveStatus.ok ? 'success' : 'destructive'}
				class="text-xs"
				dismissible
				ondismiss={() => setSaveStatus(null)}
			>
				{saveStatus.text}
			</Alert>
		{/if}

		<StageStepper
			{activeStep}
			hasSources={realSourceCount > 0}
			conceptLocked={Boolean(doc.brief.locked)}
			hasScript={doc.narration.lines.length > 0}
			scriptLocked={doc.narration.locked}
			scriptStale={narrationStale}
			hasBlueprint={doc.avBlueprint.visual.scenes.length > 0}
			blueprintLocked={doc.avBlueprint.locked}
			blueprintStale={blueprintStale}
			hasAudio={Boolean(projectMeta?.hasAudio)}
			audioLocked={Boolean(doc.audio?.locked)}
			{audioStale}
			hasVideo={Boolean(projectMeta?.hasVideo)}
			videoLocked={Boolean(doc.video?.locked)}
			{videoStale}
			{isShipped}
			onSelectStep={(step) => {
				activeStep = step;
				setGenMessage(null);
			}}
		/>

		{#if activeStep === 'concept'}
			<ConceptGroundingStep
				bind:doc
				story={storyMeta}
				{researching}
				{researchError}
				{researchProvider}
				onResearch={handleResearch}
				onToggleLock={toggleConceptLock}
				onNextStep={() => (activeStep = 'narration')}
				onDirty={markDirty}
			/>
		{:else if activeStep === 'narration'}
			<NarrationStep
				bind:doc
				{metrics}
				{lintIssues}
				gatewayReady={Boolean(gateway?.ready)}
				{modelOptions}
				bind:selectedModel
				{generatingScope}
				{genMessage}
				isStale={narrationStale}
				onDismissMessage={() => setGenMessage(null)}
				onGenerate={async (scope, extraPrompt) => {
					await handleGenerateNarration(scope, extraPrompt);
				}}
				onKeepAsIs={markNarrationSynced}
				onToggleLock={toggleNarrationLock}
				onNextStep={() => (activeStep = 'blueprint')}
				onDirty={markDirty}
			/>
		{:else if activeStep === 'blueprint'}
			<AvBlueprintStep
				bind:doc
				{metrics}
				allowedStyles={channelMeta?.allowedStyles || ['2d-vector', 'stylized-diagram', 'low-poly-3d']}
				gatewayReady={Boolean(gateway?.ready)}
				{modelOptions}
				bind:selectedModel
				{generatingScope}
				{genMessage}
				isStale={blueprintStale}
				onDismissMessage={() => setGenMessage(null)}
				onGenerateBlueprint={async (extraPrompt, lookId, customLook) => {
					await handleGenerateBlueprint(extraPrompt, lookId, customLook);
				}}
				onKeepAsIs={markBlueprintSynced}
				onLockScript={toggleNarrationLock}
				onToggleLock={toggleBlueprintLock}
				onNextStep={() => (activeStep = 'audio')}
				onOpenJson={() => (jsonOpen = true)}
				onDirty={markDirty}
			/>
		{:else if activeStep === 'audio'}
			<AudioStep
				bind:doc
				{audioStatus}
				{synthBusyLineId}
				{synthBusyAll}
				{assembling}
				{audioMessage}
				isStale={audioStale}
				onDismissMessage={() => setAudioMessage(null)}
				onSynthAll={handleSynthAll}
				onSynthLine={handleSynthLine}
				onAssemble={handleAssemble}
				onToggleLock={toggleAudioLock}
				onNextStep={() => (activeStep = 'video')}
				onDirty={markDirty}
			/>
		{:else if activeStep === 'video'}
			<VideoStep
				bind:doc
				{audioStatus}
				{modelOptions}
				bind:selectedModel
				onVideoChanged={(info) => {
					if (projectMeta) {
						projectMeta = {
							...projectMeta,
							hasVideo: info.hasVideo,
							...(info.status ? { status: info.status } : {})
						};
					}
					void loadVideoStatus(channelId, projectId);
					studio.load(true);
				}}
				onToggleLock={toggleVideoLock}
				onNextStep={() => (activeStep = 'publish')}
				onDirty={markDirty}
			/>
		{:else}
			<PublishStep
				{channelId}
				{projectId}
				{doc}
				gatewayReady={Boolean(gateway?.ready)}
				availableModels={gateway?.models || []}
				onSelectStep={(step) => (activeStep = step)}
				onStatusChanged={(status) => {
					if (projectMeta) projectMeta = { ...projectMeta, status };
				}}
			/>
		{/if}
	{/if}
</div>
