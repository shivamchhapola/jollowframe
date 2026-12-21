<script lang="ts">
	import { onDestroy } from 'svelte';
	import { page } from '$app/stores';
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Check from '@lucide/svelte/icons/check';
	import Play from '@lucide/svelte/icons/play';
	import Film from '@lucide/svelte/icons/film';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Download from '@lucide/svelte/icons/download';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Circle from '@lucide/svelte/icons/circle';
	import Layers from '@lucide/svelte/icons/layers';
	import Camera from '@lucide/svelte/icons/camera';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Lock from '@lucide/svelte/icons/lock';
	import LockOpen from '@lucide/svelte/icons/lock-open';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { Alert } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Label } from '$lib/components/ui/label';
	import ExtraPromptField from './ExtraPromptField.svelte';
	import AiUsageLine from './AiUsageLine.svelte';
	import RunKindBadge from './RunKindBadge.svelte';
	import type {
		AudioStatusPayload,
		ProductionDocument,
		VideoIssue,
		VideoStatusPayload
	} from '$lib/types/production';

	let {
		doc = $bindable(),
		audioStatus = null,
		modelOptions = [],
		selectedModel = $bindable('auto'),
		onVideoChanged,
		onToggleLock,
		onNextStep,
		onDirty
	}: {
		doc: ProductionDocument;
		audioStatus: AudioStatusPayload | null;
		modelOptions?: SelectOption[];
		selectedModel?: string;
		onVideoChanged?: (info: { hasVideo: boolean; status?: string }) => void;
		onToggleLock?: () => void | Promise<void>;
		onNextStep?: () => void;
		onDirty?: () => void;
	} = $props();

	let channelId = $derived($page.params.channelId || '');
	let projectId = $derived($page.params.projectId || '');
	let projectKey = $derived(`${channelId}/${projectId}`);

	let status = $state<VideoStatusPayload | null>(null);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let busy = $state<'visual' | 'compose' | 'check' | 'stills' | 'approve' | 'render' | 'lock' | null>(null);
	let refreshingSceneId = $state<number | null>(null);
	let approvingSceneId = $state<number | null>(null);
	let message = $state<{ ok: boolean; text: string } | null>(null);
	let quality = $state('standard');
	let extraPrompt = $state('');
	let pipeline = $state<any>(null);
	let pipelineLoading = $state(false);
	let visualError = $state<string | null>(null);

	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let lastKey = '';

	const qualityOptions: SelectOption[] = [
		{ value: 'draft', label: 'Draft (fast)', description: 'Lower quality, quick preview render' },
		{ value: 'standard', label: 'Standard', description: 'Default final quality' },
		{ value: 'high', label: 'High', description: 'Higher quality, slower render' }
	];

	const phaseLabels: Record<string, string> = {
		starting: 'Starting renderer…',
		open: 'Opening composition…',
		frames: 'Rendering frames…',
		encode: 'Encoding MP4…',
		done: 'Render complete',
		error: 'Render failed'
	};

	function api(sub: string): string {
		return `/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/video${sub}`;
	}

	function formatBytes(n: number): string {
		if (!Number.isFinite(n) || n <= 0) return '0 B';
		if (n < 1024) return `${n} B`;
		if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
		return `${(n / (1024 * 1024)).toFixed(1)} MB`;
	}

	function fmtTime(t: number | null | undefined): string {
		return typeof t === 'number' && Number.isFinite(t) ? `${t.toFixed(2)}s` : '';
	}

	function fmtDate(iso: string | null | undefined): string {
		if (!iso) return '';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleString();
	}

	let hasAudio = $derived(
		Boolean(status?.hasAudio || audioStatus?.hasAudio || audioStatus?.timeline)
	);
	let totalDuration = $derived(
		Number(status?.timeline?.totalDurationSec || audioStatus?.timeline?.totalDurationSec || 0)
	);
	let scenes = $derived(status?.scenes || []);
	let check = $derived(status?.check || null);
	let render = $derived(status?.render || null);
	let renderRunning = $derived(render?.state === 'running');
	let hasComposition = $derived(Boolean(status?.hasComposition));
	let hasOutput = $derived(Boolean(status?.output?.exists && status?.output?.url));
	let allApproved = $derived(Boolean(status?.allApproved));
	let unapprovedCount = $derived(scenes.filter((s) => !s.approved).length);
	let blueprintSceneCount = $derived(doc?.avBlueprint?.visual?.scenes?.length || 0);

	let composeBlockReason = $derived.by(() => {
		if (!hasAudio) return 'Assemble narration audio (Audio tab) before authoring the composition.';
		if (blueprintSceneCount === 0) return 'Generate the AV Blueprint before authoring the composition.';
		if (!totalDuration) return 'No measured audio timeline found.';
		return '';
	});
	let canCompose = $derived(composeBlockReason === '');

	let renderBlockReason = $derived.by(() => {
		if (!hasComposition) return 'Author the givemotion composition first.';
		if (scenes.length === 0) return 'No scenes found in the AV Blueprint.';
		if (status?.stale?.compositionVsTimeline)
			return 'The audio timeline changed after this composition was authored. Re-author or re-check it.';
		if (status?.stale?.checkVsComposition)
			return 'The composition changed after the last check. Click Re-run Check.';
		if (!check) return 'Run givemotion check before rendering.';
		if (!check.ok) return 'The givemotion check still reports errors.';
		if (status?.stale?.stillsVsComposition)
			return 'Scene stills are older than the current composition. Click Refresh All Stills and re-approve.';
		if (scenes.some((s) => !s.stillUrl)) return 'Generate scene stills first (refresh stills).';
		if (!allApproved)
			return `Approve every scene still before rendering (${unapprovedCount} pending).`;
		return '';
	});
	let canRender = $derived(renderBlockReason === '' && !renderRunning && busy !== 'compose');

	let videoLocked = $derived(Boolean(status?.videoLocked || doc?.video?.locked));
	let staleRender = $derived(Boolean(hasOutput && status?.stale?.renderVsComposition));
	let canLockVideo = $derived(
		hasOutput &&
			!status?.stale?.renderVsComposition &&
			!status?.stale?.compositionVsTimeline &&
			!status?.stale?.checkVsComposition &&
			!status?.stale?.stillsVsComposition &&
			Boolean(status?.check?.ok) &&
			allApproved &&
			!renderRunning
	);

	let primaryAction = $derived.by<{
		label: string;
		kind: 'compose' | 'review' | 'check' | 'stills' | 'render' | 'lock' | 'publish';
		disabled: boolean;
		reason?: string;
	}>(() => {
		if (!hasComposition) {
			return {
				label: busy === 'compose' ? 'Authoring…' : 'Author Composition',
				kind: 'compose',
				disabled: !canCompose || busy !== null || renderRunning,
				reason: composeBlockReason
			};
		}
		if (renderRunning) return { label: 'Rendering…', kind: 'render', disabled: true };
		if (status?.stale?.compositionVsTimeline && canCompose) {
			return {
				label: 'Re-author Composition',
				kind: 'compose',
				disabled: busy !== null || renderRunning,
				reason: 'The audio timeline changed after authoring.'
			};
		}
		if (status?.stale?.checkVsComposition) {
			return {
				label: 'Re-run Check',
				kind: 'check',
				disabled: busy !== null || renderRunning,
				reason: 'Composition changed after the last check.'
			};
		}
		if (status?.stale?.stillsVsComposition) {
			return {
				label: 'Refresh Stills & Re-review',
				kind: 'stills',
				disabled: busy !== null || renderRunning,
				reason: 'Stills are older than the current composition.'
			};
		}
		if (scenes.length > 0 && !allApproved) {
			return {
				label: `Review & Approve Scenes (${unapprovedCount} pending)`,
				kind: 'review',
				disabled: false
			};
		}
		if (renderBlockReason) {
			return { label: 'Render MP4', kind: 'render', disabled: true, reason: renderBlockReason };
		}
		if (!hasOutput || staleRender) {
			return {
				label: staleRender ? 'Re-render MP4 (stale)' : 'Render MP4',
				kind: 'render',
				disabled: !canRender || busy !== null,
				reason: renderBlockReason || undefined
			};
		}
		if (!videoLocked) {
			return {
				label: 'Mark Video Ready',
				kind: 'lock',
				disabled: !canLockVideo || busy !== null,
				reason: canLockVideo ? undefined : 'Check, approvals and a current render are required.'
			};
		}
		return { label: 'Continue to Publish', kind: 'publish', disabled: false };
	});

	let progressPct = $derived.by(() => {
		const r = status?.render;
		if (!r) return 0;
		if (r.state === 'done') return 100;
		if (r.phase === 'encode') return 99;
		if (r.total > 0) return Math.max(0, Math.min(99, Math.round((r.done / r.total) * 100)));
		return r.state === 'running' ? 3 : 0;
	});

	const severityRank: Record<string, number> = { error: 0, warning: 1, info: 2 };
	let sortedIssues = $derived.by<VideoIssue[]>(() =>
		[...(status?.check?.issues || [])].sort(
			(a, b) => (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3)
		)
	);
	let visibleIssues = $derived(sortedIssues.slice(0, 16));
	let hiddenIssueCount = $derived(Math.max(0, sortedIssues.length - visibleIssues.length));

	function issueBadgeVariant(severity: string): 'destructive' | 'warning' | 'muted' {
		if (severity === 'error') return 'destructive';
		if (severity === 'warning') return 'warning';
		return 'muted';
	}

	function clearTimers() {
		if (pollTimer) {
			clearTimeout(pollTimer);
			pollTimer = null;
		}
	}

	function ensurePolling() {
		if (pollTimer) return;
		pollTimer = setTimeout(async () => {
			pollTimer = null;
			await loadStatus(true);
			if (status?.render?.state === 'running') ensurePolling();
		}, 900);
	}

	function applyStatus(next: VideoStatusPayload | null | undefined) {
		if (!next || typeof next !== 'object' || next.ok === false) return;
		const prevState = status?.render?.state ?? null;
		const prevDone = status?.render?.state === 'done' && Boolean(status?.output?.exists);
		status = next;
		const nowState = status.render?.state ?? null;
		if (nowState === 'running') ensurePolling();
		if (prevState === 'running' && nowState === 'done') {
			const frames = status.render?.total || status.render?.done || 0;
			message = {
				ok: true,
				text: `Render complete${frames ? ` (${frames} frames)` : ''}: ${status.output?.fileName || 'MP4'} ready.`
			};
			onVideoChanged?.({ hasVideo: Boolean(status.output?.exists), status: status.status });
		} else if (prevState === 'running' && nowState === 'error') {
			message = { ok: false, text: status.render?.error || 'Render failed.' };
		} else if (!prevDone && nowState === 'done' && status.output?.exists) {
			onVideoChanged?.({ hasVideo: true, status: status.status });
		}
	}

	async function loadStatus(silent = true) {
		if (!channelId || !projectId) return;
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/video`
			);
			const data = await res.json().catch(() => null);
			if (!res.ok || !data?.ok) {
				if (!silent) loadError = data?.error || `Failed to load video status (HTTP ${res.status}).`;
				return;
			}
			loadError = null;
			applyStatus(data);
		} catch (err) {
			if (!silent) loadError = err instanceof Error ? err.message : 'Failed to load video status.';
		}
	}

	async function loadPipeline(silent = true) {
		if (!channelId || !projectId) return;
		if (!silent) pipelineLoading = true;
		try {
			const res = await fetch(api('/pipeline'));
			const data = await res.json().catch(() => null);
			if (data && typeof data === 'object' && (res.ok || data.ok === false)) {
				pipeline = data;
			}
		} catch {
			/* pipeline panel simply stays empty until Generate is clicked */
		} finally {
			if (!silent) pipelineLoading = false;
		}
	}

	$effect(() => {
		const key = projectKey;
		if (!channelId || !projectId || key === lastKey) return;
		lastKey = key;
		status = null;
		pipeline = null;
		message = null;
		loadError = null;
		visualError = null;
		loading = true;
		busy = null;
		refreshingSceneId = null;
		approvingSceneId = null;
		clearTimers();
		void loadStatus(false).finally(() => {
			loading = false;
		});
		void loadPipeline(false);
	});

	onDestroy(() => {
		clearTimers();
	});

	function fitPreview(node: HTMLIFrameElement) {
		const parent = node.parentElement;
		if (!parent) return;
		const update = () => {
			const scale = parent.clientWidth / 1080;
			node.style.transform = `scale(${scale})`;
		};
		const ro = new ResizeObserver(update);
		ro.observe(parent);
		update();
		return { destroy: () => ro.disconnect() };
	}

	async function handleVisualPipeline(forceBlueprint = false) {
		if (busy) return;
		busy = 'visual';
		visualError = null;
		message = null;
		try {
			const res = await fetch(`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/visual`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ forceBlueprint })
			});
			const data = await res.json().catch(() => ({}));
			if (data && (data.factGate || data.summary || data.scenes || data.state)) {
				pipeline = { ...(pipeline || {}), ...data };
			}
			if (!res.ok || !data.ok) {
				visualError = String(data.factGate?.summary || data.error || 'Visual pipeline failed.');
				message = { ok: false, text: visualError };
			} else {
				const parts = [
					`${data.scenes?.length || data.summary?.sceneCount || 0} scenes`,
					data.summary ? `${data.summary.realMediaActualPct}% real media` : '',
					data.summary ? `${data.summary.tokensUsed}/${data.summary.tokenBudget} tokens` : ''
				].filter(Boolean);
				message = {
					ok: true,
					text: `Visual pipeline complete${parts.length ? ` (${parts.join(' · ')})` : ''}. 1080×1920 final MP4 and attribution manifest generated.`
				};
				onVideoChanged?.({ hasVideo: Boolean(data.finalOutputUrl), status: data.state?.finalOutputValid ? 'rendered' : undefined });
				void loadStatus(true);
			}
		} catch (err) {
			visualError = err instanceof Error ? err.message : 'Visual pipeline request failed.';
			message = { ok: false, text: visualError };
		} finally {
			busy = null;
			void loadPipeline(true);
		}
	}

	function kindLabel(kind: string | undefined): string {
		if (kind === 'photo') return 'Verified photo';
		if (kind === 'illustration') return 'Illustration';
		if (kind === 'diagram') return 'Motion graphic';
		return kind || 'Scene';
	}

	async function handleCompose() {
		if (!canCompose || busy) return;
		busy = 'compose';
		message = null;
		try {
			const res = await fetch(api('/compose'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					doc,
					model: selectedModel,
					extraPrompt: extraPrompt.trim() || undefined
				})
			});
			const data = await res.json().catch(() => ({}));
			if (data?.status) applyStatus(data.status);
			if (data?.composed) {
				onVideoChanged?.({
					hasVideo: Boolean(data?.status?.output?.exists),
					status: data?.status?.status
				});
				if (!data.ok && data.error) {
					message = { ok: false, text: data.error };
				} else {
					const extras = [
						data.repairAttempts ? `${data.repairAttempts} repair pass${data.repairAttempts === 1 ? '' : 'es'}` : '',
						data.stillsError ? `Stills warning: ${data.stillsError}` : '',
						data.previewError ? `Preview bundle warning: ${data.previewError}` : ''
					].filter(Boolean);
					message = {
						ok: Boolean(data.ok),
						text: `${data.message || 'Composition authored.'}${extras.length ? ` (${extras.join('; ')})` : ''}`
					};
				}
			} else {
				message = { ok: false, text: data?.error || 'Composition authoring failed.' };
			}
		} catch (err) {
			message = {
				ok: false,
				text: err instanceof Error ? err.message : 'Composition request failed.'
			};
		} finally {
			busy = null;
		}
	}

	async function handleCheck() {
		if (busy || !hasComposition) return;
		busy = 'check';
		message = null;
		try {
			const res = await fetch(api('/check'), { method: 'POST' });
			const data = await res.json().catch(() => ({}));
			if (data?.status) applyStatus(data.status);
			if (!res.ok || !data?.ok) {
				message = { ok: false, text: data?.error || 'Composition check failed.' };
				return;
			}
			const c = data.check;
			message = {
				ok: Boolean(c?.ok),
				text: c?.ok
					? `givemotion check passed — ${c.warnings} warning(s), ${c.notes} note(s).`
					: `givemotion check found ${c?.errors || 0} error(s) and ${c?.warnings || 0} warning(s).`
			};
		} catch (err) {
			message = { ok: false, text: err instanceof Error ? err.message : 'Check request failed.' };
		} finally {
			busy = null;
		}
	}

	async function handleStills(sceneId?: number) {
		if (busy || renderRunning || !hasComposition) return;
		if (sceneId != null) refreshingSceneId = sceneId;
		else busy = 'stills';
		if (sceneId == null) message = null;
		try {
			const res = await fetch(api('/stills'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(sceneId != null ? { sceneId } : {})
			});
			const data = await res.json().catch(() => ({}));
			if (data?.status) applyStatus(data.status);
			if (!res.ok || !data?.ok) {
				message = { ok: false, text: data?.error || 'Could not generate scene stills.' };
				return;
			}
			if (sceneId != null) {
				message = { ok: true, text: `Refreshed still for scene ${sceneId} — approval reset.` };
			} else {
				message = {
					ok: true,
					text: `Captured ${scenes.length || data.stills?.length || 0} scene stills. Review and approve each scene before the final render.`
				};
			}
		} catch (err) {
			message = { ok: false, text: err instanceof Error ? err.message : 'Snapshot request failed.' };
		} finally {
			refreshingSceneId = null;
			if (sceneId == null) busy = null;
		}
	}

	async function handleToggleApprove(sceneId: number, approved: boolean) {
		if (approvingSceneId != null || busy === 'approve' || busy === 'compose' || busy === 'stills') return;
		approvingSceneId = sceneId;
		try {
			const res = await fetch(api('/approve'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ sceneId, approved })
			});
			const data = await res.json().catch(() => ({}));
			if (data?.status) applyStatus(data.status);
			if (!res.ok || !data?.ok) {
				message = { ok: false, text: data?.error || 'Could not update approval.' };
				return;
			}
			if (approved) {
				const st = data.status;
				if (st?.allApproved) message = null;
			}
		} catch (err) {
			message = { ok: false, text: err instanceof Error ? err.message : 'Approval request failed.' };
		} finally {
			approvingSceneId = null;
		}
	}

	async function handleApproveAll() {
		if (busy || renderRunning) return;
		const pending = scenes.filter((s) => !s.approved && s.stillUrl && !s.stillStale);
		if (pending.length === 0) return;
		busy = 'approve';
		message = null;
		try {
			let lastStatus: VideoStatusPayload | null = null;
			for (const scene of pending) {
				const res = await fetch(api('/approve'), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ sceneId: scene.sceneId, approved: true })
				});
				const data = await res.json().catch(() => ({}));
				if (data?.status) lastStatus = data.status;
				if (!res.ok || !data?.ok) {
					message = { ok: false, text: data?.error || `Could not approve scene ${scene.sceneId}.` };
					break;
				}
			}
			if (lastStatus) applyStatus(lastStatus);
			if (!message) {
				message = {
					ok: true,
					text: `Approved ${pending.length} scene${pending.length === 1 ? '' : 's'} — ready for the final render.`
				};
			}
		} catch (err) {
			message = { ok: false, text: err instanceof Error ? err.message : 'Approve all failed.' };
		} finally {
			busy = null;
		}
	}

	async function handleToggleLock() {
		if (!onToggleLock || busy || renderRunning) return;
		const wasLocked = videoLocked;
		busy = 'lock';
		message = null;
		try {
			await onToggleLock();
			await loadStatus(true);
			message = {
				ok: true,
				text: wasLocked ? 'Video unlocked.' : 'Video marked ready — Publish is now unlocked.'
			};
		} catch (err) {
			message = {
				ok: false,
				text: err instanceof Error ? err.message : 'Could not update video lock.'
			};
		} finally {
			busy = null;
		}
	}

	function runPrimary() {
		const action = primaryAction;
		if (action.disabled) return;
		if (action.kind === 'compose') {
			void handleCompose();
		} else if (action.kind === 'check') {
			void handleCheck();
		} else if (action.kind === 'stills') {
			void handleStills();
		} else if (action.kind === 'review') {
			document.getElementById('scene-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		} else if (action.kind === 'render') {
			void handleRender();
		} else if (action.kind === 'lock') {
			void handleToggleLock();
		} else if (action.kind === 'publish') {
			onNextStep?.();
		}
	}

	async function handleRender() {
		if (!canRender || busy) return;
		busy = 'render';
		message = null;
		try {
			const res = await fetch(api('/render'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ quality })
			});
			const data = await res.json().catch(() => ({}));
			if (data?.status) applyStatus(data.status);
			if (!res.ok || !data?.ok) {
				message = { ok: false, text: data?.error || 'Could not start render.' };
				return;
			}
			if (data.job && data.job.state !== 'running') {
				// Apply fresh status to pick up the finished job.
				await loadStatus(true);
			} else {
				ensurePolling();
			}
		} catch (err) {
			message = { ok: false, text: err instanceof Error ? err.message : 'Render request failed.' };
		} finally {
			busy = null;
		}
	}
</script>

<div class="flex flex-col gap-5">
	<!-- Header -->
	<div class="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-start lg:justify-between">
		<div class="flex min-w-0 flex-col gap-1">
			<h2 class="flex items-center gap-2 text-lg font-semibold">
				<Clapperboard size={18} aria-hidden="true" />
				{doc?.brief?.title || 'Video'}
			</h2>
			<p class="text-xs text-muted-foreground">
				givemotion HTML → MP4 · audio-first single composition · scene-by-scene still review before final
				render
			</p>
			<div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
				{#if status?.status}
					<Badge variant="outline">status: {status.status}</Badge>
				{/if}
				{#if totalDuration > 0}
					<Badge variant="muted">{totalDuration.toFixed(2)}s master</Badge>
				{/if}
				<Badge variant="muted">{scenes.length || blueprintSceneCount} scenes</Badge>
				{#if status?.timeline}
					<Badge variant="muted">{status.timeline.clipCount} lines</Badge>
					<Badge variant="muted">{status.timeline.sfxCount} SFX</Badge>
				{/if}
				{#if videoLocked}
					<Badge variant="success">Video Ready</Badge>
				{/if}
				{#if staleRender}
					<Badge variant="warning">MP4 stale</Badge>
				{:else if hasOutput}
					<Badge variant="success">
						{status?.outputSource === 'visual-pipeline' ? 'Pipeline MP4' : 'MP4 rendered'}
					</Badge>
				{:else if hasComposition}
					<Badge variant="info">Composition authored</Badge>
				{/if}
			</div>
		</div>
		{#if hasComposition && busy !== 'compose'}
			<div class="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
				<Button
					variant="default"
					size="sm"
					disabled={primaryAction.disabled}
					onclick={runPrimary}
					title={primaryAction.reason || undefined}
				>
					{#if renderRunning || busy === 'render'}
						<Spinner class="size-3.5" />
						Rendering…
					{:else if primaryAction.kind === 'compose'}
						<Sparkles data-icon="inline-start" aria-hidden="true" />
					{:else if primaryAction.kind === 'render'}
						<Play data-icon="inline-start" aria-hidden="true" />
					{:else if primaryAction.kind === 'check'}
						<Check data-icon="inline-start" aria-hidden="true" />
					{:else if primaryAction.kind === 'lock'}
						<Lock data-icon="inline-start" aria-hidden="true" />
					{:else if primaryAction.kind === 'publish'}
						<ArrowRight data-icon="inline-end" aria-hidden="true" />
					{:else}
						<Camera data-icon="inline-start" aria-hidden="true" />
					{/if}
					{primaryAction.label}
				</Button>
				{#if primaryAction.disabled && primaryAction.reason}
					<p class="max-w-[280px] text-right text-[11px] text-muted-foreground">{primaryAction.reason}</p>
				{/if}
			</div>
		{/if}
	</div>

	{#if loadError}
		<Alert variant="destructive" class="text-xs">{loadError}</Alert>
	{/if}

	{#if message}
		<Alert
			variant={message.ok ? 'success' : 'destructive'}
			class="text-xs"
			dismissible
			ondismiss={() => (message = null)}
		>
			{message.text}
		</Alert>
	{/if}

	{#if !loading}
		{#if !hasAudio}
			<Alert variant="warning" class="text-xs">
				No assembled audio timeline found. Run the Audio tab (synthesize lines → Assemble Master &amp;
				Timeline) before authoring video.
			</Alert>
		{:else if blueprintSceneCount === 0}
			<Alert variant="warning" class="text-xs">
				No scenes found in the AV Blueprint. Add scenes in the AV Blueprint tab before authoring video.
			</Alert>
		{/if}

		{#if hasComposition && status?.stale?.compositionVsTimeline}
			<Alert variant="warning" class="text-xs">
				The audio timeline was re-assembled after this composition was authored. Re-author the
				composition (or edit via prompt and re-check) so scenes and audio stay in sync.
			</Alert>
		{/if}

		{#if hasComposition && status?.stale?.checkVsComposition}
			<Alert variant="warning" class="text-xs">
				<strong>Check is stale:</strong> <code class="font-mono">index.html</code> changed after the last
				givemotion check. Click <strong>Re-run Check</strong> before refreshing stills or rendering.
			</Alert>
		{/if}

		{#if hasComposition && !status?.stale?.checkVsComposition && status?.stale?.stillsVsComposition}
			<Alert variant="warning" class="text-xs">
				<strong>Stills are stale:</strong> the composition changed after these stills were captured, so
				previous approvals no longer count. Click <strong>Refresh All Stills</strong> in Scene Review and
				approve each scene again.
			</Alert>
		{/if}

		<!-- Automated visual production pipeline -->
		<div class="rounded-xl border border-border bg-card p-4">
			<div class="mb-3 flex flex-wrap items-start justify-between gap-3">
				<div class="min-w-0">
					<h3 class="flex items-center gap-2 text-sm font-semibold">
						<Camera size={14} aria-hidden="true" />
						Automated Visual Production
						<RunKindBadge kind="local" label="LLM Director · Verified Photos · GiveMotion" />
					</h3>
					<p class="mt-0.5 max-w-2xl text-[11px] text-muted-foreground">
						Uses the locked timeline and existing audio, validates factual claims, has an LLM visual director plan
						each scene, researches licensed photos (vision-verified; topical matches allowed), fills every other
						scene with a designed GiveMotion motion graphic, and renders the final 1080×1920 MP4 automatically.
					</p>
				</div>
				<div class="flex shrink-0 flex-wrap items-center gap-2">
					{#if pipeline?.hasPipeline}
						<Button
							variant="outline"
							size="sm"
							disabled={busy !== null || renderRunning || !hasAudio}
							onclick={() => handleVisualPipeline(true)}
							title="Re-run the LLM visual director and rebuild the blueprint"
						>
							<RefreshCw data-icon="inline-start" aria-hidden="true" />
							Rebuild Plan
						</Button>
					{/if}
					<Button
						variant="default"
						size="sm"
						disabled={busy !== null || renderRunning || !hasAudio}
						onclick={() => handleVisualPipeline(false)}
					>
						{#if busy === 'visual'}
							<Spinner class="size-3.5" />
							Generating visuals…
						{:else}
							<Sparkles data-icon="inline-start" aria-hidden="true" />
							{pipeline?.hasPipeline ? 'Regenerate Visual Production' : 'Generate Visual Production'}
						{/if}
					</Button>
				</div>
			</div>

			{#if pipelineLoading && !pipeline}
				<div class="flex items-center gap-2 text-xs text-muted-foreground">
					<Spinner class="size-3.5" /> Loading existing visual pipeline…
				</div>
			{/if}

			{#if pipeline?.factGate}
				{#if pipeline.factGate.passed}
					<Alert variant="success" class="text-xs">
						<strong>Factual gate passed</strong> — {pipeline.factGate.verifiedCount}/{pipeline.factGate.totalClaims} claims verified.
					</Alert>
				{:else}
					<Alert variant="warning" class="text-xs">
						<strong>Visual generation blocked by factual validation.</strong>
						<span class="ml-1">{pipeline.factGate.summary}</span>
					</Alert>
				{/if}
			{/if}

			{#if pipeline?.hasPipeline && pipeline?.summary}
				<div class="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
					<Badge variant="outline">{pipeline.summary.sceneCount} scenes</Badge>
					<Badge variant="muted">
						{Number(pipeline.summary.totalDurationSec || 0).toFixed(2)}s · {pipeline.summary.width}×{pipeline.summary.height} · {pipeline.summary.fps}fps
					</Badge>
					<Badge variant="muted">
						{pipeline.summary.realMediaActualPct}% real media (target {pipeline.summary.realMediaTargetPct}%)
					</Badge>
					<Badge variant={pipeline.summary.tokensUsed <= pipeline.summary.tokenBudget ? 'success' : 'warning'}>
						{pipeline.summary.tokensUsed}/{pipeline.summary.tokenBudget} tokens
					</Badge>
					{#if pipeline.summary.directorModel}
						<Badge variant="muted">
							director: {pipeline.summary.directorModel}{pipeline.summary.directorUsedFallback ? ' (fallback)' : ''}
						</Badge>
					{/if}
					{#if pipeline.state?.finalOutputValid}
						<Badge variant="success">Final MP4 valid</Badge>
					{/if}
				</div>
				{#if pipeline.summary.overallDirection}
					<p class="mt-2 text-xs italic text-muted-foreground">“{pipeline.summary.overallDirection}”</p>
				{/if}
				{#if pipeline.summary.lastError}
					<Alert variant="destructive" class="mt-2 text-xs">{pipeline.summary.lastError}</Alert>
				{/if}
			{/if}

			{#if pipeline?.finalOutputUrl}
				<div class="mt-3 overflow-hidden rounded-lg border border-border bg-black">
					<!-- svelte-ignore a11y_media_has_caption (captions are burned into the final MP4) -->
					<video
						controls
						preload="metadata"
						playsinline
						src={pipeline.finalOutputUrl}
						class="mx-auto aspect-[9/16] max-h-[480px] w-full object-contain"
					></video>
				</div>
				<div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
					<span>
						Final MP4: <code class="font-mono">{pipeline.finalOutput?.fileName || pipeline.finalOutputPath || 'final.mp4'}</code>
						{#if pipeline.finalOutput?.bytes} · {formatBytes(pipeline.finalOutput.bytes)}{/if}
						{#if pipeline.finalOutput?.updatedAt} · {fmtDate(pipeline.finalOutput.updatedAt)}{/if}
					</span>
					<span class="flex gap-2">
						<Button variant="outline" size="sm" href={pipeline.finalOutputUrl} target="_blank" rel="noopener">
							<ExternalLink data-icon="inline-start" aria-hidden="true" /> Open
						</Button>
						<Button
							variant="outline"
							size="sm"
							href={pipeline.finalOutputUrl}
							download={pipeline.finalOutput?.fileName || 'final.mp4'}
						>
							<Download data-icon="inline-start" aria-hidden="true" /> Download
						</Button>
					</span>
				</div>
			{/if}

			{#if pipeline?.scenes?.length}
				<div class="mt-4">
					<h4 class="mb-2 text-xs font-semibold">Scenes &amp; Stills ({pipeline.scenes.length})</h4>
					<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
						{#each pipeline.scenes as scene}
							<div class="flex flex-col overflow-hidden rounded-lg border border-border bg-background/50">
								<div class="relative aspect-[9/16] w-full overflow-hidden bg-muted">
									{#if scene.stillUrl}
										<img
											src={scene.stillUrl}
											alt={scene.headline || scene.shotId}
											class="h-full w-full object-cover"
											loading="lazy"
										/>
									{:else}
										<div class="flex h-full items-center justify-center text-[11px] text-muted-foreground">
											{scene.status === 'rendered' ? 'Still extracting…' : 'Not rendered yet'}
										</div>
									{/if}
									<div class="absolute left-2 top-2 flex flex-wrap gap-1">
										<Badge variant={scene.isRealMedia ? 'success' : 'muted'}>{kindLabel(scene.kind)}</Badge>
									</div>
									{#if scene.rendererUsed || scene.rendererRequested}
										<div class="absolute right-2 top-2">
											<Badge variant="outline">{scene.rendererUsed || scene.rendererRequested}</Badge>
										</div>
									{/if}
								</div>
								<div class="flex flex-1 flex-col gap-1.5 p-2.5 text-[11px]">
									<div class="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
										<span>{scene.shotId} · {scene.motif}</span>
										<span>{fmtTime(scene.startSec)}–{fmtTime(scene.endSec)}</span>
									</div>
									{#if scene.eyebrow}
										<div class="font-mono text-[10px] uppercase tracking-wide text-primary">{scene.eyebrow}</div>
									{/if}
									<div class="text-sm font-semibold leading-snug">{scene.headline}</div>
									{#if scene.chips?.length}
										<div class="flex flex-wrap gap-1">
											{#each scene.chips as chip}
												<span class="rounded-full border border-border px-1.5 py-0.5 text-[10px]">{chip}</span>
											{/each}
										</div>
									{/if}
									{#if scene.narration}
										<p class="text-[11px] italic text-muted-foreground">“{scene.narration}”</p>
									{/if}
									{#if scene.artNote}
										<p class="text-[11px] text-muted-foreground">
											<strong class="font-medium text-foreground">Direction:</strong> {scene.artNote}
										</p>
									{/if}
									{#if scene.asset}
										<div class="mt-1 rounded-md border border-border bg-card p-2 text-[10px] leading-relaxed">
											<div class="font-medium text-foreground">{scene.asset.title}</div>
											<div class="text-muted-foreground">
												{scene.asset.creator || 'Unknown creator'} · {scene.asset.license} · {scene.asset.provider}
											</div>
											{#if scene.asset.attributionText}
												<div class="text-muted-foreground">{scene.asset.attributionText}</div>
											{/if}
											{#if scene.asset.verification}
												<div class="mt-0.5 text-muted-foreground">
													Vision score {scene.asset.verification.score}
													{#if scene.asset.verification.matchLevel}
														· {scene.asset.verification.matchLevel} match
													{/if}
													· {scene.asset.verification.modelUsed || 'vision model'}
												</div>
											{/if}
											{#if scene.asset.originalUrl}
												<a
													href={scene.asset.originalUrl}
													target="_blank"
													rel="noopener"
													class="text-primary underline-offset-2 hover:underline"
												>
													Source
												</a>
											{/if}
										</div>
									{:else if !scene.isRealMedia}
										<div class="mt-1 rounded-md border border-dashed border-border p-2 text-[10px] text-muted-foreground">
											Designed GiveMotion scene — {scene.visualDescription || scene.illustrationBrief || scene.motif}
										</div>
									{/if}
									<div class="mt-auto flex items-center justify-between gap-2 pt-1 text-[10px] text-muted-foreground">
										<span>status: {scene.status}{scene.attempts > 1 ? ` (${scene.attempts} attempts)` : ''}</span>
										{#if scene.videoUrl}
											<a href={scene.videoUrl} target="_blank" rel="noopener" class="underline-offset-2 hover:underline">
												Shot MP4 ↗
											</a>
										{/if}
									</div>
									{#if scene.lastError}
										<div class="text-[10px] text-destructive">{scene.lastError}</div>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			{#if pipeline?.summary?.tokenUsage?.length}
				<details class="mt-3 text-[11px]">
					<summary class="cursor-pointer select-none text-muted-foreground">
						Token usage by call ({pipeline.summary.tokenUsage.length})
					</summary>
					<table class="mt-2 w-full text-left text-[10px]">
						<thead class="text-muted-foreground">
							<tr>
								<th class="py-1 pr-2 font-medium">Stage</th>
								<th class="py-1 pr-2 font-medium">Model</th>
								<th class="py-1 pr-2 text-right font-medium">Prompt</th>
								<th class="py-1 pr-2 text-right font-medium">Completion</th>
								<th class="py-1 text-right font-medium">Total</th>
							</tr>
						</thead>
						<tbody>
							{#each pipeline.summary.tokenUsage as u}
								<tr class="border-t border-border/60">
									<td class="py-1 pr-2 font-mono">{u.stage}</td>
									<td class="py-1 pr-2 font-mono">{u.model}</td>
									<td class="py-1 pr-2 text-right font-mono">{u.promptTokens}</td>
									<td class="py-1 pr-2 text-right font-mono">{u.completionTokens}</td>
									<td class="py-1 text-right font-mono">{u.totalTokens}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</details>
			{/if}

			{#if visualError && !message}
				<Alert variant="destructive" class="mt-2 text-xs">{visualError}</Alert>
			{/if}
			{#if !pipelineLoading && !pipeline?.hasPipeline && !visualError}
				<p class="text-[11px] text-muted-foreground">
					No automated visual production exists for this project yet. Click
					<strong>Generate Visual Production</strong> to plan scenes, source verified photos, render designed
					motion graphics, and compose the final MP4.
				</p>
			{/if}
		</div>

		<!-- Legacy Givemotion authoring controls (optional fallback) -->
		<div class="rounded-xl border border-border bg-card p-4">
			<div class="mb-3 flex flex-wrap items-start justify-between gap-2">
				<div>
					<h3 class="flex items-center gap-2 text-sm font-semibold">
						<Sparkles size={14} aria-hidden="true" />
						Author Composition
						<RunKindBadge kind="ai" label="AI · LLM · uses tokens" />
					</h3>
					<p class="mt-0.5 text-[11px] text-muted-foreground">
						AI writes the complete <code class="font-mono">index.html</code> from the blueprint + audio
						timeline, then auto-runs the local check. Re-authoring replaces the composition, clears scene
						approvals, and makes any existing MP4 stale.
					</p>
				</div>
			</div>
			<div class="flex flex-wrap items-end gap-3">
				<div class="min-w-[210px] flex-1">
					<Label class="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
						AI model for composition
						<RunKindBadge kind="ai" label="AI · LLM" />
					</Label>
					<Select
						value={selectedModel}
						options={modelOptions}
						ariaLabel="Model for composition authoring"
						onchange={(v) => (selectedModel = v)}
					/>
				</div>
				<Button
					variant={hasComposition ? 'outline' : 'default'}
					size="sm"
					disabled={!canCompose || busy !== null || renderRunning}
					onclick={handleCompose}
					title="Ask the AI model to author index.html (uses model tokens)"
				>
					{#if busy === 'compose'}
						<Spinner class="size-3.5" />
						Authoring…
					{:else}
						<Sparkles data-icon="inline-start" aria-hidden="true" />
						{hasComposition ? 'Re-author Composition' : 'Author Composition'}
					{/if}
				</Button>
			</div>

			<div class="mt-3">
				<ExtraPromptField
					id="video-extra-prompt"
					class="border-t border-border/60 pt-3"
					bind:value={extraPrompt}
					disabled={busy === 'compose' || renderRunning}
					placeholder='Optional: "paper-cut collage look", "rising line chart in the data scene", "punchier hook".'
					onSubmit={handleCompose}
				/>
			</div>

			{#if composeBlockReason}
				<p class="mt-2 text-[11px] text-muted-foreground">{composeBlockReason}</p>
			{/if}

			{#if busy === 'compose'}
				<Alert variant="info" class="mt-3 text-xs">
					<div class="flex items-start gap-2">
						<Spinner class="mt-0.5 size-3.5 shrink-0" />
						<span>
							Authoring <code class="font-mono">index.html</code> via
							<span class="font-mono">{selectedModel || 'auto'}</span> → running
							<code class="font-mono">givemotion check</code> → repairing errors if any → capturing scene
							stills &amp; playable preview. This can take 1–3 minutes.
						</span>
					</div>
				</Alert>
			{/if}

			{#if hasComposition}
				<div class="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
					<span class="text-muted-foreground">
						Composition file:
						<a
							class="font-mono text-primary underline-offset-2 hover:underline"
							href={status?.compositionUrl || '#'}
							target="_blank"
							rel="noopener"
						>
							index.html
						</a>
						({formatBytes(status?.compositionBytes || 0)} · updated {fmtDate(
							status?.compositionUpdatedAt
						)})
					</span>
				</div>
			{/if}
		</div>

		{#if loading && !status}
			<div class="flex items-center gap-2 rounded-xl border border-dashed border-border bg-card/50 p-8 text-xs text-muted-foreground">
				<Spinner class="size-4" />
				Loading video status…
			</div>
		{:else if !hasComposition}
			<div
				class="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/50 px-6 py-14 text-center"
			>
				<Layers size={28} class="text-muted-foreground/60" aria-hidden="true" />
				<p class="text-sm font-medium">No givemotion composition yet</p>
				<p class="max-w-lg text-xs text-muted-foreground">
					Click <strong>Author Composition</strong> to have the studio author a real givemotion
					<code class="font-mono">index.html</code> from the AV Blueprint, narration timeline and word
					transcript. It is validated with <code class="font-mono">givemotion check</code>, repaired
					automatically, and snapshotted per scene for your approval before rendering one MP4.
				</p>
			</div>
		{:else}
			<!-- Preview + check report -->
			<div class="grid gap-4 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
				<div class="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
					<div class="flex items-center justify-between gap-2">
						<h3 class="flex items-center gap-2 text-sm font-semibold">
							<Play size={14} aria-hidden="true" />
							Playable Composition Preview
						</h3>
						{#if status?.previewUrl}
							<Button variant="ghost" size="sm" href={status.previewUrl} target="_blank" rel="noopener">
								<ExternalLink data-icon="inline-start" aria-hidden="true" />
								Open
							</Button>
						{/if}
					</div>
					{#if status?.previewUrl}
						<div class="flex justify-center">
							<div class="relative aspect-[9/16] w-full max-w-[315px] overflow-hidden rounded-lg border border-border bg-black">
								<iframe
									use:fitPreview
									src={status.previewUrl}
									title="Playable givemotion composition preview"
									class="absolute left-0 top-0 h-[1920px] w-[1080px] origin-top-left border-0 bg-black"
									sandbox="allow-scripts allow-same-origin allow-popups"
									allow="autoplay; fullscreen"
								></iframe>
							</div>
						</div>
						<p class="text-[11px] text-muted-foreground">
							Standalone givemotion bundle (runtime inlined, assets copied). Click inside to play; this
							is the exact composition that will render.
						</p>
					{:else}
						<div class="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background/40 px-4 py-12 text-center text-xs text-muted-foreground">
							<Film size={22} aria-hidden="true" />
							Playable preview bundle is not available yet. Click
							<strong>Refresh All Stills</strong> in Scene Review below, or re-author the composition.
						</div>
					{/if}
				</div>

				<div class="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
					<div class="flex flex-wrap items-start justify-between gap-2">
						<div>
							<h3 class="flex flex-wrap items-center gap-2 text-sm font-semibold">
								<AlertTriangle size={14} aria-hidden="true" />
								givemotion check
								<RunKindBadge kind="local" label="Local · free" />
							</h3>
							<p class="mt-0.5 text-[11px] text-muted-foreground">
								Free local validator for layout, contrast, safe zones, holds and timing. Does not edit
								files. Run after manual edits to <code class="font-mono">index.html</code>.
							</p>
						</div>
						<div class="flex flex-wrap items-center gap-2">
							{#if status?.stale?.checkVsComposition}
								<Badge variant="warning">STALE — re-run check</Badge>
							{/if}
							{#if check}
								<Badge variant={check.ok ? 'success' : 'destructive'}>
									{check.ok ? 'PASSED' : 'ERRORS'}
								</Badge>
								<Badge variant={check.errors > 0 ? 'destructive' : 'muted'}>
									{check.errors} error{check.errors === 1 ? '' : 's'}
								</Badge>
								<Badge variant={check.warnings > 0 ? 'warning' : 'muted'}>
									{check.warnings} warning{check.warnings === 1 ? '' : 's'}
								</Badge>
								<Badge variant="muted">{check.notes} note{check.notes === 1 ? '' : 's'}</Badge>
								{#if check.attempts && check.attempts > 1}
									<Badge variant="outline">{check.attempts - 1} repair pass{check.attempts - 1 === 1 ? '' : 'es'}</Badge>
								{/if}
							{:else}
								<Badge variant="muted">not checked yet</Badge>
							{/if}
							<Button
								variant="outline"
								size="sm"
								disabled={busy !== null || renderRunning}
								onclick={handleCheck}
								title="Run givemotion check locally (free, no tokens)"
							>
								{#if busy === 'check'}
									<Spinner class="size-3.5" />
									Checking…
								{:else}
									<Check data-icon="inline-start" aria-hidden="true" />
									Re-run Check
								{/if}
							</Button>
						</div>
					</div>
					{#if check}
						<p class="text-[11px] text-muted-foreground">
							{check.modelUsed ? `Authored via ${check.modelUsed} · ` : ''}
							{check.ranAt ? `checked ${fmtDate(check.ranAt)}` : 'stored check report'}
						</p>
						<AiUsageLine
							usage={check.usage}
							modelUsed={check.modelUsed}
							at={check.ranAt}
							class="border-t border-border/60 pt-2"
						/>
						{#if sortedIssues.length === 0}
							<Alert variant="success" class="text-xs">
								No issues reported. Layout, contrast, safe-zone, holds and pacing all look good.
							</Alert>
						{:else}
							<div class="flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-1">
								{#each visibleIssues as issue}
									<div class="rounded-lg border border-border/70 bg-background/40 p-2.5 text-xs">
										<div class="flex flex-wrap items-center gap-2">
											<Badge variant={issueBadgeVariant(issue.severity)}>{issue.severity}</Badge>
											{#if issue.code}
												<span class="font-mono text-[10px] text-muted-foreground">{issue.code}</span>
											{/if}
											{#if issue.time != null}
												<span class="font-mono text-[10px] text-muted-foreground">
													{fmtTime(issue.time)}{issue.until != null && issue.until !== issue.time
														? `–${fmtTime(issue.until)}`
														: ''}
												</span>
											{/if}
											{#if issue.selector}
												<span class="truncate font-mono text-[10px] text-muted-foreground/80">
													{issue.selector}
												</span>
											{/if}
										</div>
										<p class="mt-1 text-foreground/90">{issue.message}</p>
										{#if issue.fix}
											<p class="mt-0.5 text-[11px] text-muted-foreground">Fix: {issue.fix}</p>
										{/if}
									</div>
								{/each}
								{#if hiddenIssueCount > 0}
									<p class="text-[11px] text-muted-foreground">
										…and {hiddenIssueCount} more issue{hiddenIssueCount === 1 ? '' : 's'}.
									</p>
								{/if}
							</div>
						{/if}
					{:else}
						<Alert variant="info" class="text-xs">
							No stored check report yet. Click <strong>Re-run Check</strong> to run
							<code class="font-mono">givemotion check --json</code>.
						</Alert>
					{/if}
				</div>
			</div>

			<!-- Scene review / approval gallery -->
			<div id="scene-review" class="flex scroll-mt-4 flex-col gap-3 rounded-xl border border-border bg-card p-4">
				<div class="flex flex-wrap items-start justify-between gap-2">
					<div>
						<h3 class="flex flex-wrap items-center gap-2 text-sm font-semibold">
							<Camera size={14} aria-hidden="true" />
							Scene Review
							<RunKindBadge kind="local" label="Local · free snapshots" />
						</h3>
						<p class="mt-0.5 text-[11px] text-muted-foreground">
							Each still is rendered from the settled hold of its scene. Approve every scene to unlock
							the final MP4 render. <strong>Refresh All Stills</strong> re-captures every scene from the
							current composition and resets approvals.
						</p>
					</div>
					<div class="flex flex-wrap items-center gap-2">
						<Badge variant={allApproved ? 'success' : unapprovedCount > 0 ? 'warning' : 'muted'}>
							{scenes.filter((s) => s.approved).length} / {scenes.length} approved
						</Badge>
						<Button
							variant="outline"
							size="sm"
							disabled={busy !== null || renderRunning}
							onclick={() => handleStills()}
							title="Re-capture every scene still locally (free) and reset approvals"
						>
							{#if busy === 'stills'}
								<Spinner class="size-3.5" />
								Capturing stills…
							{:else}
								<Camera data-icon="inline-start" aria-hidden="true" />
								Refresh All Stills
							{/if}
						</Button>
						{#if unapprovedCount > 0 && scenes.every((s) => s.stillUrl && !s.stillStale)}
							<Button
								variant="outline"
								size="sm"
								disabled={busy !== null || renderRunning}
								onclick={handleApproveAll}
								title="Approve every scene still at once"
							>
								{#if busy === 'approve'}
									<Spinner class="size-3.5" />
									Approving…
								{:else}
									<CheckCircle2 data-icon="inline-start" aria-hidden="true" />
									Approve All
								{/if}
							</Button>
						{/if}
					</div>
				</div>

				{#if scenes.some((s) => !s.stillUrl)}
					<Alert variant="warning" class="text-xs">
						Some scenes do not have stills yet ({scenes.filter((s) => !s.stillUrl).length} missing).
						Click <strong>Refresh All Stills</strong> to capture them.
					</Alert>
				{:else if scenes.some((s) => s.stillStale)}
					<Alert variant="warning" class="text-xs">
						{scenes.filter((s) => s.stillStale).length} still(s) were captured before the current
						composition. Click <strong>Refresh All Stills</strong> (or refresh each stale scene) before
						approving.
					</Alert>
				{/if}

				<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
					{#each scenes as scene (scene.sceneId)}
						<div class="flex flex-col overflow-hidden rounded-xl border border-border bg-background/40">
							<div class="flex items-start justify-between gap-2 px-3 py-2">
								<div class="min-w-0">
									<p class="truncate text-xs font-semibold">Scene {scene.sceneId}</p>
									<p class="truncate text-[11px] text-muted-foreground" title={scene.title}>
										{scene.title}
									</p>
								</div>
								{#if scene.stillStale}
									<Badge variant="warning">Stale still</Badge>
								{:else if scene.approved}
									<Badge variant="success">Approved</Badge>
								{:else if scene.stillUrl}
									<Badge variant="warning">Needs review</Badge>
								{:else}
									<Badge variant="muted">No still</Badge>
								{/if}
							</div>

							{#if scene.stillUrl}
								<a
									href={scene.stillUrl}
									target="_blank"
									rel="noopener"
									class="block overflow-hidden border-y border-border bg-black"
									title="Open still at full size"
								>
									<img
										src={scene.stillUrl}
										alt={`Scene ${scene.sceneId} still: ${scene.title}`}
										class="aspect-[9/16] w-full object-cover"
										loading="lazy"
									/>
								</a>
							{:else}
								<div class="flex aspect-[9/16] w-full flex-col items-center justify-center gap-1 border-y border-border bg-black/40 text-xs text-muted-foreground">
									<Camera size={20} aria-hidden="true" />
									No still captured
								</div>
							{/if}

							<div class="flex flex-col gap-2 px-3 py-2.5">
								<div class="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
									<span class="font-mono">
										{scene.startSec.toFixed(2)}s – {scene.endSec.toFixed(2)}s
									</span>
									<span class="font-mono">still @ {scene.stillTimeSec.toFixed(2)}s</span>
								</div>
								<div class="flex flex-wrap items-center gap-2">
									<Button
										variant={scene.approved ? 'default' : 'outline'}
										size="sm"
										disabled={!scene.stillUrl ||
											scene.stillStale ||
											busy !== null ||
											approvingSceneId !== null ||
											refreshingSceneId !== null ||
											renderRunning}
										title={scene.stillStale
											? 'Refresh this stale still before approving it'
											: undefined}
										onclick={() => handleToggleApprove(scene.sceneId, !scene.approved)}
									>
										{#if approvingSceneId === scene.sceneId}
											<Spinner class="size-3.5" />
										{:else if scene.approved}
											<Check data-icon="inline-start" aria-hidden="true" />
										{:else}
											<Circle data-icon="inline-start" aria-hidden="true" />
										{/if}
										{scene.approved ? 'Approved' : 'Approve Scene'}
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={busy !== null ||
											refreshingSceneId !== null ||
											approvingSceneId !== null ||
											renderRunning}
										onclick={() => handleStills(scene.sceneId)}
										title="Re-capture this scene's still (resets its approval)"
									>
										{#if refreshingSceneId === scene.sceneId}
											<Spinner class="size-3.5" />
										{:else}
											<RefreshCw data-icon="inline-start" aria-hidden="true" />
										{/if}
										Refresh still
									</Button>
								</div>
								{#if scene.approved && scene.approvedAt}
									<p class="text-[10px] text-muted-foreground">
										Approved {fmtDate(scene.approvedAt)}
									</p>
								{:else if scene.approved}
									<p class="text-[10px] text-muted-foreground">Approved</p>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>

			<!-- Final render -->
			<div class="flex flex-col gap-4 rounded-xl border border-border bg-card p-4">
				<div class="flex flex-wrap items-end justify-between gap-3">
					<div>
						<h3 class="flex flex-wrap items-center gap-2 text-sm font-semibold">
							<Film size={14} aria-hidden="true" />
							Final Render
							<RunKindBadge kind="local" label="Local · free (CPU/GPU time)" />
						</h3>
						<p class="mt-0.5 text-[11px] text-muted-foreground">
							One givemotion render of the whole composition to MP4 (audio muxed in). Requires a passing
							check and all scenes approved. <strong>Mark Video Ready</strong> locks this render and
							unlocks Publish.
						</p>
					</div>
					<div class="flex flex-wrap items-end gap-2">
						<div class="min-w-[170px]">
							<Label class="mb-1 block text-[11px] text-muted-foreground">Quality</Label>
							<Select
								value={quality}
								options={qualityOptions}
								ariaLabel="Render quality"
								onchange={(v) => (quality = v)}
							/>
						</div>
						<Button
							size="sm"
							disabled={!canRender || busy !== null}
							onclick={handleRender}
						>
							{#if renderRunning || busy === 'render'}
								<Spinner class="size-3.5" />
								Rendering…
							{:else}
								<Play data-icon="inline-start" aria-hidden="true" />
								Render MP4
							{/if}
						</Button>
						{#if hasOutput && onToggleLock}
							<Button
								variant={videoLocked ? 'secondary' : 'outline'}
								size="sm"
								disabled={busy !== null || renderRunning || (!videoLocked && !canLockVideo)}
								onclick={handleToggleLock}
								title={!videoLocked && !canLockVideo ? 'Approve all scenes and pass check first' : undefined}
							>
								{#if busy === 'lock'}
									<Spinner class="size-3.5" />
								{:else if videoLocked}
									<Lock data-icon="inline-start" aria-hidden="true" class="text-success" />
								{:else}
									<LockOpen data-icon="inline-start" aria-hidden="true" />
								{/if}
								{videoLocked ? 'Video Ready (Unlock)' : 'Mark Video Ready'}
							</Button>
						{/if}
					</div>
				</div>

				{#if staleRender}
					<Alert variant="warning" class="text-xs">
						<strong>Rendered MP4 is stale:</strong> the composition changed after this MP4 was rendered.
						Re-render below to update the video before publishing.
					</Alert>
				{/if}

				{#if renderBlockReason && !renderRunning}
					<p class="text-[11px] text-muted-foreground">{renderBlockReason}</p>
				{/if}

				{#if renderRunning || busy === 'render'}
					<div class="flex flex-col gap-2 rounded-lg border border-border bg-background/50 p-3">
						<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
							<span class="flex items-center gap-2 font-medium">
								<Spinner class="size-3.5" />
								{phaseLabels[render?.phase || 'starting'] || render?.phase || 'Rendering…'}
							</span>
							<span class="font-mono text-[11px] text-muted-foreground">
								{progressPct}%
								{#if render && render.total > 0}
									· {render.done}/{render.total} frames
								{/if}
								{#if render?.fps}
									· {render.fps.toFixed(1)} fps
								{/if}
								{#if render?.etaSec != null}
									· ETA {Math.max(0, Math.round(render.etaSec))}s
								{/if}
							</span>
						</div>
						<div class="h-2 w-full overflow-hidden rounded-full bg-muted">
							<div class="h-full rounded-full bg-primary transition-all" style={`width: ${progressPct}%`}></div>
						</div>
						{#if render?.warnings?.length}
							<div class="flex flex-col gap-1 text-[11px] text-warning">
								{#each render.warnings.slice(0, 4) as w}
									<span>⚠ {w}</span>
								{/each}
							</div>
						{/if}
						{#if render?.log?.length}
							<details class="text-[11px] text-muted-foreground">
								<summary class="cursor-pointer select-none">Render log ({render.log.length})</summary>
								<pre class="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[10px]">{render.log.slice(-12).join('\n')}</pre>
							</details>
						{/if}
					</div>
				{:else if render?.state === 'error'}
					<Alert variant="destructive" class="text-xs">
						{render.error || 'The last render failed.'}
					</Alert>
				{/if}

				{#if hasOutput && status?.output?.url}
					<div class="grid gap-4 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
						<!-- svelte-ignore a11y_media_has_caption (captions are burned into the rendered MP4; no separate track) -->
						<div class="mx-auto w-full max-w-[300px] overflow-hidden rounded-lg border border-border bg-black">
							<video
								src={status.output.url}
								controls
								playsinline
								preload="metadata"
								class="block aspect-[9/16] w-full bg-black"
							></video>
						</div>
						<div class="flex flex-col gap-2 text-xs">
							<div class="flex flex-wrap items-center gap-2">
								<Badge variant={staleRender ? 'warning' : 'success'}>
									{staleRender ? 'Stale render' : 'Rendered'}
								</Badge>
								{#if status?.outputSource === 'visual-pipeline'}
									<Badge variant="info">Automated visual pipeline output</Badge>
								{/if}
								{#if videoLocked}
									<Badge variant="success">Video Ready · Publish unlocked</Badge>
								{:else}
									<Badge variant="warning">Not marked ready</Badge>
								{/if}
								<span class="font-mono text-[11px] text-muted-foreground">{status.output.fileName}</span>
							</div>
							<dl class="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
								<div>
									<dt class="text-muted-foreground">Size</dt>
									<dd class="font-mono">{formatBytes(status.output.bytes)}</dd>
								</div>
								<div>
									<dt class="text-muted-foreground">Rendered</dt>
									<dd class="font-mono">{fmtDate(status.output.updatedAt)}</dd>
								</div>
								{#if status?.technical?.resolution}
									<dt class="text-muted-foreground">Resolution</dt>
									<dd class="font-mono">
										{Array.isArray(status.technical.resolution)
											? status.technical.resolution.join('×')
											: status.technical.resolution}
									</dd>
								{/if}
								{#if status?.technical?.fps}
									<dt class="text-muted-foreground">FPS</dt>
									<dd class="font-mono">{status.technical.fps}</dd>
								{/if}
								{#if status?.technical?.duration_frames}
									<dt class="text-muted-foreground">Frames</dt>
									<dd class="font-mono">{status.technical.duration_frames}</dd>
								{/if}
								{#if status?.technical?.duration_sec}
									<dt class="text-muted-foreground">Duration</dt>
									<dd class="font-mono">{Number(status.technical.duration_sec).toFixed(2)}s</dd>
								{/if}
								{#if status?.technical?.quality}
									<dt class="text-muted-foreground">Quality</dt>
									<dd class="font-mono">{status.technical.quality}</dd>
								{/if}
							</dl>
							<div class="mt-1 flex flex-wrap gap-2">
								<Button variant="outline" size="sm" href={status.output.url} target="_blank" rel="noopener">
									<ExternalLink data-icon="inline-start" aria-hidden="true" />
									Open MP4
								</Button>
								<Button variant="outline" size="sm" href={status.output.url} download={status.output.fileName}>
									<Download data-icon="inline-start" aria-hidden="true" />
									Download
								</Button>
							</div>
							<p class="text-[11px] text-muted-foreground">
								Saved to project root as <code class="font-mono">{status.output.fileName}</code>.
							</p>
						</div>
					</div>
				{/if}
			</div>
		{/if}
	{:else}
		<div class="flex items-center gap-2 rounded-xl border border-dashed border-border bg-card/50 p-8 text-xs text-muted-foreground">
			<Spinner class="size-4" />
			Loading video status…
		</div>
	{/if}
</div>
