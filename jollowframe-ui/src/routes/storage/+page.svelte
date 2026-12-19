<script lang="ts">
	import { onMount } from 'svelte';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import Film from '@lucide/svelte/icons/film';
	import Music from '@lucide/svelte/icons/music';
	import FolderArchive from '@lucide/svelte/icons/folder-archive';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { useStudio } from '$lib/studio.svelte';
	import GitSyncCard from '$lib/components/GitSyncCard.svelte';
	import StorageTreemap from '$lib/components/StorageTreemap.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Card from '$lib/components/ui/card';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Empty } from '$lib/components/ui/empty';
	import * as Table from '$lib/components/ui/table';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import { ConfirmDialog } from '$lib/components/ui/dialog';
	import { cn, formatBytes, formatDate } from '$lib/utils';

	type CatKey = 'video' | 'audio' | 'review' | 'images' | 'thumbnails';

	interface CategoryStats {
		files: number;
		bytes: number;
	}

	interface ProjectEntry {
		channelId: string;
		channelName: string;
		projectId: string;
		title: string;
		status: string;
		ageDays: number;
		referenceDate: string;
		dateSource: 'published_or_scheduled' | 'last_synced' | 'file_mtime';
		eligibleForPurge: boolean;
		isProtected: boolean;
		categories: Record<CatKey, CategoryStats>;
		totalBytes: number;
	}

	interface ChannelExtra {
		channelId: string;
		channelName: string;
		folder: string;
		files: number;
		bytes: number;
	}

	interface StorageReport {
		retentionDays: number;
		summary: {
			totalBytes: number;
			videoBytes: number;
			audioBytes: number;
			reviewBytes: number;
			imageBytes: number;
			thumbnailBytes: number;
			purgeableOlderCount: number;
			purgeableOlderBytes: number;
		};
		projects: ProjectEntry[];
		channelExtras: ChannelExtra[];
	}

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

	const retentionOptions: SelectOption[] = [
		{ value: '14', label: 'Older than 14 days' },
		{ value: '30', label: 'Older than 30 days' },
		{ value: '60', label: 'Older than 60 days' },
		{ value: '90', label: 'Older than 90 days' },
		{ value: '0', label: 'All published' }
	];

	function keyFor(p: ProjectEntry) {
		return `${p.channelId}/${p.projectId}`;
	}

	function extraKey(e: ChannelExtra) {
		return `${e.channelId}/${e.folder}`;
	}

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
			if (!res.ok) {
				throw new Error(data?.error || 'Could not scan storage.');
			}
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
		projects.filter((p) => selectedKeys.includes(keyFor(p)) && !p.isProtected)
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
		const k = keyFor(p);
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

	function selectOlderPublished() {
		selectedKeys = eligibleProjects.map(keyFor);
	}

	function selectAllExtras() {
		selectedExtras = extras.map(extraKey);
	}

	function clearSelection() {
		selectedKeys = [];
		selectedExtras = [];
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
				resultMessage = {
					ok: false,
					text: data.error || 'Cleanup failed.'
				};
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

	const categoryOptions: Array<{ key: CatKey; label: string; hint: string }> = [
		{ key: 'video', label: 'Videos', hint: '.mp4, .mov, .webm' },
		{ key: 'audio', label: 'Audio', hint: '.wav, .mp3, .m4a' },
		{ key: 'review', label: 'Review & temp outputs', hint: 'review/, out/' },
		{ key: 'images', label: 'Other assets images', hint: 'Non-thumbnail art in assets/' },
		{ key: 'thumbnails', label: 'Thumbnails', hint: '*-thumb.* (keep to preview)' }
	];

	function dateSourceLabel(src: ProjectEntry['dateSource']): string {
		if (src === 'published_or_scheduled') return 'Publish date';
		if (src === 'last_synced') return 'Last synced';
		return 'File date';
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
	<!-- Header -->
	<div class="flex flex-wrap items-end justify-between gap-4">
		<div class="min-w-0">
			<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
				Storage & Cleanup
			</h1>
			<p class="mt-1 max-w-2xl text-sm text-muted-foreground">
				Videos and audio stay local (skipped by GitHub). Purge heavy media from older published Shorts while keeping manifests, scripts, and source code backed up.
			</p>
		</div>
		<div class="flex items-center gap-2">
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
	</div>

	{#if error}
		<Alert variant="destructive">{error}</Alert>
	{/if}

	{#if resultMessage}
		<Alert variant={resultMessage.ok ? 'success' : 'destructive'}>
			{resultMessage.text}
		</Alert>
	{/if}

	<!-- Summary Strip -->
	<section aria-label="Disk usage summary">
		<div class="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Total Media</span>
					<HardDrive aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-24" />
				{:else}
					<p class="text-2xl font-bold tracking-tight text-foreground tabular-nums">
						{formatBytes(report?.summary.totalBytes)}
					</p>
					<p class="text-xs text-muted-foreground">Across {projects.length} projects</p>
				{/if}
			</div>

			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Videos</span>
					<Film aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-24" />
				{:else}
					<p class="text-2xl font-bold tracking-tight text-foreground tabular-nums">
						{formatBytes(report?.summary.videoBytes)}
					</p>
					<p class="text-xs text-muted-foreground">Ignored by Git (.mp4, .mov)</p>
				{/if}
			</div>

			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Audio</span>
					<Music aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-24" />
				{:else}
					<p class="text-2xl font-bold tracking-tight text-foreground tabular-nums">
						{formatBytes(report?.summary.audioBytes)}
					</p>
					<p class="text-xs text-muted-foreground">Ignored by Git (.wav, .mp3)</p>
				{/if}
			</div>

			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Eligible to Purge</span>
					<FolderArchive aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-24" />
				{:else}
					<p
						class={cn(
							'text-2xl font-bold tracking-tight tabular-nums',
							(report?.summary.purgeableOlderCount || 0) > 0 ? 'text-warning' : 'text-foreground'
						)}
					>
						{formatBytes(report?.summary.purgeableOlderBytes)}
					</p>
					<p class="text-xs text-muted-foreground tabular-nums">
						{report?.summary.purgeableOlderCount || 0} published · ≥ {retentionDays}d old
					</p>
				{/if}
			</div>
		</div>
	</section>

	<!-- GitHub Backup & Sync -->
	<GitSyncCard onSynced={() => (treeRefreshKey += 1)} />

	<!-- Visual Repository & Disk Treemap (Apache ECharts) -->
	<StorageTreemap refreshKey={treeRefreshKey} />

	<!-- Policy & Category Controls -->
	<Card.Root>
		<Card.Header class="flex-row flex-wrap items-center justify-between gap-4 pb-4">
			<div>
				<Card.Title>Cleanup Policy</Card.Title>
				<Card.Description class="mt-0.5 text-xs">
					Scheduled and draft videos are always protected. Documented in <span class="font-mono">STORAGE.md</span>.
				</Card.Description>
			</div>
			<div class="w-48">
				<Select
					value={retentionDays}
					options={retentionOptions}
					ariaLabel="Retention window"
					align="end"
					onchange={(v) => {
						retentionDays = v;
						loadStorage(v);
					}}
				/>
			</div>
		</Card.Header>
		<Card.Content class="flex flex-col gap-4">
			<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
				{#each categoryOptions as cat (cat.key)}
					<label
						class={cn(
							'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition-colors',
							purgeCats[cat.key]
								? 'border-primary/40 bg-primary/5'
								: 'border-border bg-background hover:bg-muted/40'
						)}
					>
						<Checkbox bind:checked={purgeCats[cat.key]} class="mt-0.5" />
						<span class="min-w-0">
							<span class="block font-medium text-foreground">{cat.label}</span>
							<span class="block text-[11px] text-muted-foreground">{cat.hint}</span>
						</span>
					</label>
				{/each}
			</div>

			<div class="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
				<div class="flex flex-wrap items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						onclick={selectOlderPublished}
						disabled={eligibleProjects.length === 0}
					>
						Select Eligible Published ({eligibleProjects.length})
					</Button>
					{#if extras.length > 0}
						<Button variant="outline" size="sm" onclick={selectAllExtras}>
							Select Temp Folders ({extras.length})
						</Button>
					{/if}
					{#if selectedKeys.length > 0 || selectedExtras.length > 0}
						<Button variant="ghost" size="sm" onclick={clearSelection}>Clear</Button>
					{/if}
				</div>

				<Button
					variant="destructive"
					size="sm"
					disabled={purging || reclaimableFiles === 0}
					onclick={() => (confirmOpen = true)}
				>
					{#if purging}
						<Spinner class="size-3.5" />
						Purging…
					{:else}
						<Trash2 data-icon="inline-start" aria-hidden="true" />
						Purge Selected ({formatBytes(reclaimableBytes)})
					{/if}
				</Button>
			</div>
		</Card.Content>
	</Card.Root>

	<!-- Channel-level temp folders (out/, review/) -->
	{#if extras.length > 0}
		<Card.Root class="overflow-hidden">
			<Card.Header class="pb-3">
				<Card.Title>Channel Review & Temp Folders</Card.Title>
				<Card.Description class="text-xs">
					Regenerable contact sheets and staging renders outside individual projects (also ignored by Git).
				</Card.Description>
			</Card.Header>
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head class="w-10 px-3"><span class="sr-only">Select</span></Table.Head>
						<Table.Head class="px-3">Folder</Table.Head>
						<Table.Head class="px-3">Channel</Table.Head>
						<Table.Head class="px-3 text-right">Files</Table.Head>
						<Table.Head class="px-3 text-right">Size</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each extras as extra (extraKey(extra))}
						{@const isSelected = selectedExtras.includes(extraKey(extra))}
						<Table.Row data-selected={isSelected}>
							<Table.Cell class="px-3">
								<Checkbox
									checked={isSelected}
									onchange={() => toggleExtra(extra)}
									aria-label="Select {extra.channelName} {extra.folder}"
								/>
							</Table.Cell>
							<Table.Cell class="px-3 font-mono text-xs text-foreground">
								channels/{extra.channelId}/{extra.folder}/
							</Table.Cell>
							<Table.Cell class="px-3 text-xs text-muted-foreground">{extra.channelName}</Table.Cell>
							<Table.Cell class="px-3 text-right text-xs tabular-nums text-muted-foreground">
								{extra.files}
							</Table.Cell>
							<Table.Cell class="px-3 text-right text-xs font-medium tabular-nums text-foreground">
								{formatBytes(extra.bytes)}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</Card.Root>
	{/if}

	<!-- Per-project media table -->
	<Card.Root class="overflow-hidden">
		<Card.Header class="pb-3">
			<Card.Title>Project Media</Card.Title>
			<Card.Description class="text-xs">
				Sorted oldest first. Published Shorts meeting the retention threshold are highlighted for cleanup.
			</Card.Description>
		</Card.Header>
		{#if loading}
			<div class="flex flex-col gap-3 px-5 pb-5">
				{#each [1, 2, 3, 4] as row (row)}
					<Skeleton class="h-12 w-full" />
				{/each}
			</div>
		{:else if projects.length === 0}
			<Empty
				title="No projects found"
				description="Channel projects will appear here with their disk usage breakdown."
				class="rounded-none border-0"
			>
				{#snippet icon()}<HardDrive aria-hidden="true" />{/snippet}
			</Empty>
		{:else}
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head class="w-10 px-3"><span class="sr-only">Select</span></Table.Head>
						<Table.Head class="px-3">Video</Table.Head>
						<Table.Head class="hidden whitespace-nowrap px-3 md:table-cell">Channel</Table.Head>
						<Table.Head class="whitespace-nowrap px-3">Status</Table.Head>
						<Table.Head class="hidden whitespace-nowrap px-3 sm:table-cell">Age</Table.Head>
						<Table.Head class="hidden whitespace-nowrap px-3 text-right lg:table-cell">Video</Table.Head>
						<Table.Head class="hidden whitespace-nowrap px-3 text-right lg:table-cell">Audio</Table.Head>
						<Table.Head class="hidden whitespace-nowrap px-3 text-right lg:table-cell">Review</Table.Head>
						<Table.Head class="whitespace-nowrap px-3 text-right">Reclaimable</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each projects as project (keyFor(project))}
						{@const isSelected = selectedKeys.includes(keyFor(project))}
						{@const reclaim = bytesForProject(project)}
						<Table.Row data-selected={isSelected}>
							<Table.Cell class="px-3">
								{#if project.isProtected}
									<span title="Protected ({project.status}) — only published videos can be purged here">
										<ShieldCheck aria-hidden="true" class="size-4 text-muted-foreground/50" />
									</span>
								{:else}
									<Checkbox
										checked={isSelected}
										disabled={reclaim === 0}
										onchange={() => toggleProject(project)}
										aria-label="Select {project.title} for cleanup"
									/>
								{/if}
							</Table.Cell>
							<Table.Cell class="max-w-[260px] px-3 sm:max-w-[320px]">
								<a
									href="/channel/{project.channelId}/project/{project.projectId}"
									class="block truncate text-sm font-medium text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
									title={project.title}
								>
									{project.title}
								</a>
								<p class="mt-0.5 truncate font-mono text-xs text-muted-foreground">
									{project.projectId}
								</p>
							</Table.Cell>
							<Table.Cell class="hidden whitespace-nowrap px-3 text-xs text-muted-foreground md:table-cell">
								{project.channelName}
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap px-3">
								<div class="flex items-center gap-1.5">
									<StatusBadge status={project.status} />
									{#if project.eligibleForPurge}
										<Badge variant="warning">Due</Badge>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell class="hidden whitespace-nowrap px-3 text-xs tabular-nums sm:table-cell">
								<span class="font-medium text-foreground">{project.ageDays}d</span>
								<span class="ml-1 text-muted-foreground" title={dateSourceLabel(project.dateSource)}>
									{formatDate(project.referenceDate)}
								</span>
							</Table.Cell>
							<Table.Cell class="hidden whitespace-nowrap px-3 text-right text-xs tabular-nums text-muted-foreground lg:table-cell">
								{project.categories.video.bytes > 0 ? formatBytes(project.categories.video.bytes) : '—'}
							</Table.Cell>
							<Table.Cell class="hidden whitespace-nowrap px-3 text-right text-xs tabular-nums text-muted-foreground lg:table-cell">
								{project.categories.audio.bytes > 0 ? formatBytes(project.categories.audio.bytes) : '—'}
							</Table.Cell>
							<Table.Cell class="hidden whitespace-nowrap px-3 text-right text-xs tabular-nums text-muted-foreground lg:table-cell">
								{project.categories.review.bytes > 0 ? formatBytes(project.categories.review.bytes) : '—'}
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap px-3 text-right text-xs font-medium tabular-nums text-foreground">
								{#if project.isProtected}
									<span class="text-muted-foreground">Protected</span>
								{:else if reclaim > 0}
									{formatBytes(reclaim)}
								{:else}
									<span class="text-muted-foreground">Clean</span>
								{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</Card.Root>
</div>
