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
	import PublishStep from '$lib/components/studio/PublishStep.svelte';
	import JsonPreviewModal from '$lib/components/studio/JsonPreviewModal.svelte';
	import { computeScriptMetrics, isPlaceholderSource, lintNarration } from '$lib/production-utils';
	import type { ProductionDocument } from '$lib/types/production';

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

	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let genTimer: ReturnType<typeof setTimeout> | null = null;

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
	});

	let metrics = $derived(
		doc ? computeScriptMetrics(doc.narration.lines) : computeScriptMetrics([])
	);
	let lintIssues = $derived(doc ? lintNarration(doc, metrics) : []);

	let modelOptions = $derived.by<SelectOption[]>(() => {
		const models = gateway?.models || [];
		const preferred =
			['narration-free', 'ideas-free', 'auto/best-free', 'auto/cheap', 'auto/fast'].find((m) =>
				models.includes(m)
			) || models[0];
		return [
			{
				value: 'auto',
				label:
					preferred === 'narration-free'
						? 'Auto (narration-free combo)'
						: preferred
							? `Auto (${preferred})`
							: 'Auto',
				description:
					preferred === 'narration-free'
						? 'Verified 8-model free fallback chain across 6 providers'
						: 'Uses best available free gateway model'
			},
			...models.map((m) => ({ value: m, label: m }))
		];
	});

	async function loadProject(cId: string, pId: string) {
		const res = await fetch(`/api/studio/${encodeURIComponent(cId)}/${encodeURIComponent(pId)}`);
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
		researchError = null;
		const realSources = (data.doc?.brief?.verifiedSources || []).filter(
			(s: string) => s.trim() && !isPlaceholderSource(s)
		);
		const status = String(data.project?.status || 'concept');
		if (status === 'published' || status === 'scheduled' || data.doc?.avBlueprint?.locked) {
			activeStep = 'publish';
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
				markDirty();
				await saveDoc(true);
				setSaveStatus({
					ok: true,
					text:
						placeholderCount > 0
							? `Replaced ${placeholderCount} placeholder source${placeholderCount === 1 ? '' : 's'} with ${urls.length} verified web URL${urls.length === 1 ? '' : 's'}.`
							: `Attached ${urls.length} verified web source${urls.length === 1 ? '' : 's'} via ${data.provider || 'search'}.`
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

	async function handleGenerateNarration(scope: 'full' | 'hooks' | 'ending'): Promise<boolean> {
		if (!doc || !channelId || !projectId) return false;
		generatingScope = scope;
		setGenMessage(null);
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/generate-narration`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ doc, scope, model: selectedModel })
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok || !data.narration) {
				setGenMessage({ ok: false, text: data?.error || 'Narration generation failed.' });
				return false;
			}
			doc = { ...doc, narration: data.narration };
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

	async function handleGenerateBlueprint(): Promise<boolean> {
		if (!doc || !channelId || !projectId) return false;
		generatingScope = 'blueprint';
		setGenMessage(null);
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/generate-blueprint`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ doc, model: selectedModel })
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok || !data.avBlueprint) {
				setGenMessage({ ok: false, text: data?.error || 'AV Blueprint generation failed.' });
				return false;
			}
			doc = { ...doc, avBlueprint: data.avBlueprint };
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

	async function toggleNarrationLock() {
		if (!doc) return;
		doc.narration.locked = !doc.narration.locked;
		await saveDoc(false);
	}

	async function toggleBlueprintLock() {
		if (!doc) return;
		doc.avBlueprint.locked = !doc.avBlueprint.locked;
		await saveDoc(false);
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
			hasScript={doc.narration.lines.length > 0}
			scriptLocked={doc.narration.locked}
			hasBlueprint={doc.avBlueprint.visual.scenes.length > 0}
			blueprintLocked={doc.avBlueprint.locked}
			hasAudio={Boolean(projectMeta?.hasAudio)}
			hasVideo={Boolean(projectMeta?.hasVideo)}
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
				onDismissMessage={() => setGenMessage(null)}
				onGenerate={async (scope) => {
					await handleGenerateNarration(scope);
				}}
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
				onDismissMessage={() => setGenMessage(null)}
				onGenerateBlueprint={async () => {
					await handleGenerateBlueprint();
				}}
				onLockScript={toggleNarrationLock}
				onToggleLock={toggleBlueprintLock}
				onOpenJson={() => (jsonOpen = true)}
				onDirty={markDirty}
			/>
		{:else}
			<PublishStep
				{channelId}
				{projectId}
				onStatusChanged={(status) => {
					if (projectMeta) projectMeta = { ...projectMeta, status };
				}}
			/>
		{/if}
	{/if}
</div>
