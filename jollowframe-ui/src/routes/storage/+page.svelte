<script lang="ts">
	import { onMount } from 'svelte';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import { useStudio } from '$lib/studio.svelte';
	import GitSyncCard from '$lib/components/GitSyncCard.svelte';
	import StorageTreemap from '$lib/components/StorageTreemap.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import { ConfirmDialog } from '$lib/components/ui/dialog';
	import StorageSummaryStrip from '$lib/components/storage/StorageSummaryStrip.svelte';
	import CleanupPolicyCard from '$lib/components/storage/CleanupPolicyCard.svelte';
	import ProjectMediaTable from '$lib/components/storage/ProjectMediaTable.svelte';
	import {
		extraKey,
		projectKey,
		type CatKey,
		type ChannelExtra,
		type ProjectEntry,
		type StorageReport
	} from '$lib/components/storage/types';
	import { formatBytes } from '$lib/utils';

	const studio = useStudio();

	let retentionDays = $state('30');
	let report = $state.raw<StorageReport | null>(null);
	let loading = $state(true);
	let purging = $state(false);
	let error = $state<string | null>(null);
	let resultMessage = $state<{ ok: boolean; text: string } | null>(null);
	let confirmOpen = $state(false);
	let treeRefreshKey = $state(0);

	let purgeCats = $state<Record<CatKey, boolean>>({
		video: true,
		audio: true,
		review: true,
		images: false,
		thumbnails: false
	});

	let selectedKeys = $state<string[]>([]);
	let selectedExtras = $state<string[]>([]);

	function bytesForProject(p: ProjectEntry): number {
		let total = 0;
		for (const k of Object.keys(purgeCats) as CatKey[]) {
			if (purgeCats[k]) total += p.categories[k]?.bytes || 0;
		}
		return total;
	}

	function filesForProject(p: ProjectEntry): number {
		let total = 0;
		for (const k of Object.keys(purgeCats) as CatKey[]) {
			if (purgeCats[k]) total += p.categories[k]?.files || 0;
		}
		return total;
	}

	async function loadStorage(days = retentionDays) {
		loading = true;
		error = null;
		try {
			const res = await fetch(`/api/storage?days=${encodeURIComponent(days)}`);
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Could not scan storage.');
			report = data;
			selectedKeys = [];
			selectedExtras = [];
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not scan storage.';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		loadStorage();
	});

	let projects = $derived(report?.projects || []);
	let extras = $derived(report?.channelExtras || []);
	let eligibleProjects = $derived(projects.filter((p) => p.eligibleForPurge && !p.isProtected));
	let selectedProjects = $derived(
		projects.filter((p) => selectedKeys.includes(projectKey(p)) && !p.isProtected)
	);
	let selectedExtraItems = $derived(extras.filter((e) => selectedExtras.includes(extraKey(e))));

	let reclaimableBytes = $derived(
		selectedProjects.reduce((acc, p) => acc + bytesForProject(p), 0) +
			selectedExtraItems.reduce((acc, e) => acc + e.bytes, 0)
	);
	let reclaimableFiles = $derived(
		selectedProjects.reduce((acc, p) => acc + filesForProject(p), 0) +
			selectedExtraItems.reduce((acc, e) => acc + e.files, 0)
	);

	function toggleProject(p: ProjectEntry) {
		if (p.isProtected) return;
		const k = projectKey(p);
		selectedKeys = selectedKeys.includes(k)
			? selectedKeys.filter((x) => x !== k)
			: [...selectedKeys, k];
	}

	function toggleExtra(e: ChannelExtra) {
		const k = extraKey(e);
		selectedExtras = selectedExtras.includes(k)
			? selectedExtras.filter((x) => x !== k)
			: [...selectedExtras, k];
	}

	async function executePurge() {
		if (selectedProjects.length === 0 && selectedExtraItems.length === 0) return;
		purging = true;
		resultMessage = null;
		try {
			const res = await fetch('/api/storage/purge', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					targets: selectedProjects.map((p) => ({
						channelId: p.channelId,
						projectId: p.projectId
					})),
					channelExtras: selectedExtraItems.map((e) => ({
						channelId: e.channelId,
						folder: e.folder
					})),
					categories: purgeCats,
					allowUnpublished: false
				})
			});
			const data = await res.json();
			if (data.ok) {
				resultMessage = {
					ok: true,
					text: `Purged ${data.deletedFiles} file${data.deletedFiles === 1 ? '' : 's'} and freed ${formatBytes(data.freedBytes)}. Manifests, scripts, and source code were kept intact.`
				};
				treeRefreshKey += 1;
				await Promise.all([loadStorage(), studio.load(true)]);
			} else {
				resultMessage = { ok: false, text: data.error || 'Cleanup failed.' };
			}
		} catch (err) {
			resultMessage = {
				ok: false,
				text: err instanceof Error ? err.message : 'Cleanup request failed.'
			};
		} finally {
			purging = false;
		}
	}
</script>

<svelte:head>
	<title>Storage & Cleanup | Jollowframe</title>
</svelte:head>

<ConfirmDialog
	bind:open={confirmOpen}
	title="Purge selected local media?"
	description="This permanently deletes {reclaimableFiles} file{reclaimableFiles === 1 ? '' : 's'} ({formatBytes(reclaimableBytes)}) across {selectedProjects.length} published project{selectedProjects.length === 1 ? '' : 's'}{selectedExtraItems.length > 0 ? ` and ${selectedExtraItems.length} temp folder${selectedExtraItems.length === 1 ? '' : 's'}` : ''}. Manifests (video.json), scripts, src/ files, and channel auth are never deleted."
	confirmLabel="Purge Media"
	cancelLabel="Cancel"
	variant="destructive"
	onconfirm={executePurge}
/>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<div class="flex flex-wrap items-end justify-between gap-4">
		<div class="min-w-0">
			<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
				Storage & Cleanup
			</h1>
			<p class="mt-1 max-w-2xl text-sm text-muted-foreground">
				Videos and audio stay local (skipped by GitHub). Purge heavy media from older published Shorts while keeping manifests, scripts, and source code backed up.
			</p>
		</div>
		<Button variant="outline" size="sm" onclick={() => loadStorage()} disabled={loading || purging}>
			{#if loading}
				<Spinner class="size-3.5" />
				Scanning…
			{:else}
				<RefreshCw data-icon="inline-start" aria-hidden="true" />
				Rescan
			{/if}
		</Button>
	</div>

	{#if error}
		<Alert variant="destructive">{error}</Alert>
	{/if}

	{#if resultMessage}
		<Alert variant={resultMessage.ok ? 'success' : 'destructive'}>
			{resultMessage.text}
		</Alert>
	{/if}

	<StorageSummaryStrip {loading} {report} projectCount={projects.length} {retentionDays} />

	<GitSyncCard onSynced={() => (treeRefreshKey += 1)} />

	<StorageTreemap refreshKey={treeRefreshKey} />

	<CleanupPolicyCard
		bind:retentionDays
		bind:purgeCats
		eligibleCount={eligibleProjects.length}
		extrasCount={extras.length}
		hasSelection={selectedKeys.length > 0 || selectedExtras.length > 0}
		{reclaimableFiles}
		{reclaimableBytes}
		{purging}
		onRetentionChange={(days) => loadStorage(days)}
		onSelectEligible={() => (selectedKeys = eligibleProjects.map(projectKey))}
		onSelectExtras={() => (selectedExtras = extras.map(extraKey))}
		onClearSelection={() => {
			selectedKeys = [];
			selectedExtras = [];
		}}
		onRequestPurge={() => (confirmOpen = true)}
	/>

	<ProjectMediaTable
		{loading}
		{projects}
		{extras}
		{selectedKeys}
		{selectedExtras}
		{bytesForProject}
		onToggleProject={toggleProject}
		onToggleExtra={toggleExtra}
	/>
</div>
