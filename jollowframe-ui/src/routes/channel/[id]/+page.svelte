<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Link2 from '@lucide/svelte/icons/link-2';
	import Search from '@lucide/svelte/icons/search';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import List from '@lucide/svelte/icons/list';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Film from '@lucide/svelte/icons/film';
	import Eye from '@lucide/svelte/icons/eye';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import Play from '@lucide/svelte/icons/play';
	import CheckSquare from '@lucide/svelte/icons/check-square';
	import Lightbulb from '@lucide/svelte/icons/lightbulb';
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import X from '@lucide/svelte/icons/x';
	import { useStudio } from '$lib/studio.svelte';
	import { VideoTable } from '$lib/components';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Breadcrumb } from '$lib/components/ui/breadcrumb';
	import { DropdownMenu, type DropdownMenuItem } from '$lib/components/ui/dropdown-menu';
	import { Pagination, clampPageSize } from '$lib/components/ui/pagination';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Avatar } from '$lib/components/ui/avatar';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Empty } from '$lib/components/ui/empty';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import {
		cn,
		formatDateTime,
		formatDuration,
		formatNumber,
		getStatusMeta,
		type StatusGroup
	} from '$lib/utils';
	import type { ChannelDetail, YouTubeStatus } from '$lib/types';

	const studio = useStudio();

	let channelId = $derived($page.params.id);
	let justConnected = $derived($page.url.searchParams.get('yt') === 'connected');
	let currentPage = $derived(Math.max(1, Number($page.url.searchParams.get('page')) || 1));
	let pageSize = $derived(clampPageSize($page.url.searchParams.get('limit'), 10));

	let channel = $state.raw<ChannelDetail | null>(null);
	let ytStatus = $state.raw<YouTubeStatus | null>(null);
	let loading = $state(true);
	let syncing = $state(false);
	let selectMode = $state(false);
	let selectedIds = $state<string[]>([]);
	let syncMessage = $state<{ ok: boolean; text: string } | null>(null);
	let statusTab = $state<'live_scheduled' | 'published' | 'scheduled' | 'in_studio' | 'all'>('live_scheduled');
	let searchQuery = $state('');
	let viewMode = $state<'grid' | 'list'>('grid');

	function updateQuery(next: Record<string, string | number | null>) {
		const url = new URL($page.url);
		for (const [k, v] of Object.entries(next)) {
			const str = v === null || v === undefined ? '' : String(v);
			if (!str || (k === 'page' && str === '1') || (k === 'limit' && str === '10')) {
				url.searchParams.delete(k);
			} else {
				url.searchParams.set(k, str);
			}
		}
		goto(url.pathname + url.search, { replaceState: true, noScroll: true, keepFocus: true });
	}

	async function loadChannel(id: string) {
		const [data, yt] = await Promise.all([
			fetch(`/api/channels/${id}`).then((res) => res.json()),
			fetch(`/api/youtube/status/${id}`).then((res) => res.json()).catch(() => null)
		]);
		channel = data;
		ytStatus = yt;
	}

	$effect(() => {
		const id = channelId;
		if (!id) return;

		let cancelled = false;
		loading = true;
		channel = null;
		ytStatus = null;
		syncMessage = null;
		selectMode = false;
		selectedIds = [];
		statusTab = 'live_scheduled';
		searchQuery = '';

		loadChannel(id)
			.then(() => {
				if (!cancelled) loading = false;
			})
			.catch((err) => {
				if (!cancelled) {
					channel = { error: err instanceof Error ? err.message : 'Failed to load channel' };
					loading = false;
				}
			});

		return () => {
			cancelled = true;
		};
	});

	let allProjects = $derived(channel?.projects || []);
	let counts = $derived.by(() => {
		const c = { live_scheduled: 0, published: 0, scheduled: 0, in_studio: 0, all: allProjects.length };
		for (const p of allProjects) {
			const g = getStatusMeta(p.status).group;
			if (g === 'published' || g === 'scheduled') {
				c.live_scheduled++;
				c[g]++;
			} else {
				c.in_studio++;
			}
		}
		return c;
	});

	let filteredProjects = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return allProjects.filter((p) => {
			const g = getStatusMeta(p.status).group;
			if (statusTab === 'live_scheduled' && g !== 'published' && g !== 'scheduled') return false;
			if (statusTab === 'in_studio' && (g === 'published' || g === 'scheduled')) return false;
			if ((statusTab === 'published' || statusTab === 'scheduled') && g !== statusTab) return false;
			if (q) {
				const haystack = [p.id, p.upload?.title, p.topic?.title_working, p.topic?.subject]
					.filter(Boolean)
					.join(' ')
					.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			return true;
		});
	});

	let totalPages = $derived(Math.max(1, Math.ceil(filteredProjects.length / pageSize)));
	let safePage = $derived(Math.min(currentPage, totalPages));
	let paginatedProjects = $derived(
		filteredProjects.slice((safePage - 1) * pageSize, safePage * pageSize)
	);

	// Keep selections strictly scoped to videos visible on the current page
	let pageIds = $derived(paginatedProjects.map((p) => p.id));
	let visibleSelectedIds = $derived(selectedIds.filter((id) => pageIds.includes(id)));
	let allPageSelected = $derived(
		pageIds.length > 0 && pageIds.every((id) => visibleSelectedIds.includes(id))
	);

	function toggleSelect(id: string) {
		selectedIds = selectedIds.includes(id)
			? selectedIds.filter((x) => x !== id)
			: [...selectedIds, id];
	}

	function toggleSelectAllOnPage() {
		if (allPageSelected) {
			selectedIds = [];
		} else {
			selectedIds = [...pageIds];
		}
	}

	function toggleSelectMode() {
		selectMode = !selectMode;
		if (!selectMode) selectedIds = [];
	}

	function handlePageChange(nextPage: number) {
		selectedIds = [];
		updateQuery({ page: nextPage });
	}

	function handlePageSizeChange(nextSize: number) {
		selectedIds = [];
		updateQuery({ limit: nextSize, page: 1 });
	}

	function handleTabChange(nextTab: 'live_scheduled' | 'published' | 'scheduled' | 'in_studio' | 'all') {
		statusTab = nextTab;
		selectedIds = [];
		updateQuery({ page: 1 });
	}

	async function handleSyncOnPage() {
		if (!channelId || !ytStatus?.connected) return;
		const targetIds = visibleSelectedIds.length > 0 ? visibleSelectedIds : pageIds;
		if (targetIds.length === 0) return;

		syncing = true;
		syncMessage = null;
		try {
			const res = await fetch(`/api/youtube/sync/${channelId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ projectIds: targetIds })
			});
			const data = await res.json();
			if (data.ok) {
				await Promise.all([loadChannel(channelId), studio.load(true)]);
				selectedIds = [];
				syncMessage = {
					ok: true,
					text: `Synced ${data.syncedCount} video${data.syncedCount === 1 ? '' : 's'} from this page (checked ${data.totalYoutubeVideos} on YouTube).`
				};
			} else {
				syncMessage = {
					ok: false,
					text: data.error || 'Sync failed. Check your YouTube connection and try again.'
				};
			}
		} catch (err) {
			syncMessage = {
				ok: false,
				text: err instanceof Error ? err.message : 'Sync request failed.'
			};
		} finally {
			syncing = false;
		}
	}

	let actionMenuItems = $derived<DropdownMenuItem[]>([
		{
			id: 'sync-videos',
			label:
				visibleSelectedIds.length > 0
					? `Sync selected (${visibleSelectedIds.length})`
					: `Sync videos on this page (${pageIds.length})`,
			description: ytStatus?.connected
				? 'Updates YouTube status, thumbnails, and view stats.'
				: 'Connect YouTube to enable syncing.',
			icon: RefreshCw,
			disabled:
				syncing ||
				!ytStatus?.connected ||
				pageIds.length === 0 ||
				(selectMode && visibleSelectedIds.length === 0),
			onselect: handleSyncOnPage
		}
	]);

	const tabs: Array<{ id: 'live_scheduled' | 'published' | 'scheduled' | 'in_studio' | 'all'; label: string }> = [
		{ id: 'live_scheduled', label: 'Live & Scheduled' },
		{ id: 'published', label: 'Published' },
		{ id: 'scheduled', label: 'Scheduled' },
		{ id: 'in_studio', label: 'In Studio' },
		{ id: 'all', label: 'All' }
	];
</script>

<svelte:head>
	<title>{channel && !channel.error ? `${channel.name} | Jollowframe` : 'Channel | Jollowframe'}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<!-- Breadcrumb (clean trail, no arrows on parent items) -->
	<Breadcrumb
		items={[
			{ label: 'Dashboard', href: '/' },
			{ label: channel?.name || channelId || 'Channel' }
		]}
	/>

	{#if loading}
		<div class="flex flex-col gap-6">
			<div class="flex items-center gap-4">
				<Skeleton class="size-14 rounded-full" />
				<div class="flex flex-1 flex-col gap-2">
					<Skeleton class="h-7 w-64" />
					<Skeleton class="h-4 w-96 max-w-full" />
				</div>
			</div>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				{#each [1, 2, 3, 4] as item (item)}
					<Skeleton class="h-48 w-full rounded-xl" />
				{/each}
			</div>
		</div>
	{:else if !channel || channel.error}
		<Alert variant="destructive">
			{channel?.error || 'Channel not found.'}
		</Alert>
	{:else}
		<!-- Channel Header -->
		<header class="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-start lg:justify-between">
			<div class="flex min-w-0 items-start gap-4">
				<Avatar
					src={channel.avatarUrl}
					alt="{channel.name} logo"
					fallback={channel.name}
					size="lg"
					class="size-14"
				/>
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-2.5">
						<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
							{channel.name}
						</h1>
						<Badge variant="outline" class="tabular-nums">
							{channel.targetFrequencyPerDay || 1} Shorts/day target
						</Badge>
						{#if ytStatus?.connected}
							<Badge variant="success" class="pr-1">
								<span aria-hidden="true" class="size-1.5 rounded-full bg-success"></span>
								<span>
									YouTube connected{ytStatus.youtubeChannelTitle ? `: ${ytStatus.youtubeChannelTitle}` : ''}
								</span>
								<a
									href="/api/youtube/auth?channelId={channelId}"
									aria-label="Reconnect YouTube account"
									title="Reconnect YouTube"
									class="ml-0.5 inline-flex size-5 items-center justify-center rounded-full text-success transition-colors hover:bg-success/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									<RefreshCw aria-hidden="true" class="size-3" />
								</a>
							</Badge>
						{:else if ytStatus?.hasClientSecret}
							<Badge variant="warning">Not connected</Badge>
						{:else}
							<Badge
								variant="muted"
								title="Add global/auth/youtube-oauth-client.json to enable YouTube sync and uploads"
							>
								YouTube OAuth not configured
							</Badge>
						{/if}
					</div>
					<p class="mt-1.5 max-w-2xl text-sm text-muted-foreground">
						{channel.description || 'YouTube Shorts channel workspace.'}
					</p>
				</div>
			</div>

			<div class="flex shrink-0 flex-wrap items-center gap-2">
				<Button href="/studio/{channelId}" variant="outline" size="sm">
					<Clapperboard data-icon="inline-start" aria-hidden="true" />
					Open Studio
				</Button>
				<Button href="/ideas?channel={channelId}" variant="outline" size="sm">
					<Lightbulb data-icon="inline-start" aria-hidden="true" />
					Ideas
				</Button>
				{#if !ytStatus?.connected && ytStatus?.hasClientSecret}
					<Button href="/api/youtube/auth?channelId={channelId}" variant="default" size="sm">
						<Link2 data-icon="inline-start" aria-hidden="true" />
						Connect YouTube
					</Button>
				{/if}
			</div>
		</header>

		{#if justConnected && !syncMessage}
			<Alert variant="success">
				YouTube account connected. You can now sync videos and publish Shorts directly from this channel.
			</Alert>
		{/if}

		{#if syncMessage}
			<Alert variant={syncMessage.ok ? 'success' : 'destructive'}>
				{syncMessage.text}
			</Alert>
		{/if}

		<!-- Videos Toolbar -->
		<div class="flex flex-col gap-3">
			<div class="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
				<div
					class="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1"
					role="tablist"
					aria-label="Filter channel videos by status"
				>
					{#each tabs as tab (tab.id)}
						<button
							type="button"
							role="tab"
							aria-selected={statusTab === tab.id}
							onclick={() => handleTabChange(tab.id)}
							class={cn(
								'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
								statusTab === tab.id
									? 'bg-secondary text-foreground'
									: 'text-muted-foreground hover:text-foreground'
							)}
						>
							<span>{tab.label}</span>
							<span class="tabular-nums text-[11px] opacity-75">{counts[tab.id]}</span>
						</button>
					{/each}
				</div>

				<div class="flex flex-wrap items-center gap-2">
					<div class="relative min-w-[200px] flex-1 sm:w-56 sm:flex-none">
						<Search
							aria-hidden="true"
							class="pointer-events-none absolute left-2.5 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground"
						/>
						<Input
							type="search"
							bind:value={searchQuery}
							placeholder="Search videos…"
							aria-label="Search videos in this channel"
							autocomplete="off"
							class="pl-8"
						/>
					</div>

					{#if searchQuery || statusTab !== 'live_scheduled'}
						<Button
							variant="ghost"
							size="sm"
							onclick={() => {
								searchQuery = '';
								handleTabChange('live_scheduled');
							}}
						>
							<X data-icon="inline-start" aria-hidden="true" />
							Clear
						</Button>
					{/if}

					<Button
						variant={selectMode ? 'secondary' : 'outline'}
						size="sm"
						onclick={toggleSelectMode}
						disabled={paginatedProjects.length === 0}
						aria-pressed={selectMode}
					>
						<CheckSquare data-icon="inline-start" aria-hidden="true" />
						{selectMode ? 'Done' : 'Select'}
					</Button>

					<DropdownMenu
						label={syncing ? 'Syncing…' : 'Actions'}
						items={actionMenuItems}
						disabled={syncing}
						align="end"
					>
						{#snippet icon()}
							{#if syncing}
								<Spinner class="size-3.5" />
							{/if}
						{/snippet}
					</DropdownMenu>

					<div
						class="flex items-center rounded-md border border-border bg-card p-0.5"
						role="group"
						aria-label="View layout"
					>
						<button
							type="button"
							onclick={() => (viewMode = 'grid')}
							aria-label="Grid view"
							aria-pressed={viewMode === 'grid'}
							class={cn(
								'inline-flex size-8 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
								viewMode === 'grid'
									? 'bg-secondary text-foreground'
									: 'text-muted-foreground hover:text-foreground'
							)}
						>
							<LayoutGrid aria-hidden="true" class="size-4" />
						</button>
						<button
							type="button"
							onclick={() => (viewMode = 'list')}
							aria-label="Table view"
							aria-pressed={viewMode === 'list'}
							class={cn(
								'inline-flex size-8 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
								viewMode === 'list'
									? 'bg-secondary text-foreground'
									: 'text-muted-foreground hover:text-foreground'
							)}
						>
							<List aria-hidden="true" class="size-4" />
						</button>
					</div>
				</div>
			</div>

			<!-- Inline selection bar when select mode is active -->
			{#if selectMode && paginatedProjects.length > 0}
				<div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-2 text-xs">
					<div class="flex flex-wrap items-center gap-3">
						<span class="font-medium text-foreground tabular-nums">
							{visibleSelectedIds.length} of {pageIds.length} selected on this page
						</span>
						<Button variant="ghost" size="sm" onclick={toggleSelectAllOnPage} class="h-7 px-2 text-xs">
							{allPageSelected ? 'Deselect page' : 'Select all on page'}
						</Button>
						{#if visibleSelectedIds.length > 0}
							<Button
								variant="ghost"
								size="sm"
								onclick={() => (selectedIds = [])}
								class="h-7 px-2 text-xs"
							>
								Clear selection
							</Button>
						{/if}
					</div>
					<span class="text-muted-foreground">
						Choose an action from <strong class="font-medium text-foreground">Actions</strong> to apply to selected videos.
					</span>
				</div>
			{/if}
		</div>

		<!-- Videos Display -->
		{#if allProjects.length === 0}
			<Empty
				title="No videos in this channel yet"
				description="Create a project folder with a video.json manifest inside channels/{channelId}/projects/ to see it here."
			>
				{#snippet icon()}<Film aria-hidden="true" />{/snippet}
			</Empty>
		{:else if filteredProjects.length === 0}
			<Empty
				title={statusTab === 'live_scheduled' ? 'No published or scheduled videos yet' : 'No matching videos'}
				description={statusTab === 'live_scheduled'
					? 'Active drafts live in Studio until you publish or schedule them.'
					: 'No videos match your current search or status filter.'}
			>
				{#snippet icon()}<Film aria-hidden="true" />{/snippet}
				{#snippet action()}
					<div class="flex gap-2">
						{#if statusTab === 'live_scheduled'}
							<Button href="/studio/{channelId}" variant="default" size="sm">Open Studio</Button>
						{/if}
						<Button
							variant="outline"
							size="sm"
							onclick={() => {
								searchQuery = '';
								handleTabChange('all');
							}}
						>
							Show All
						</Button>
					</div>
				{/snippet}
			</Empty>
		{:else if viewMode === 'grid'}
			<div class="flex flex-col gap-5">
				<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
					{#each paginatedProjects as project (project.id)}
						{@const title = project.topic?.title_working || project.id}
						{@const isSelected = selectMode && visibleSelectedIds.includes(project.id)}
						{@const isShipped = project.status === 'published' || project.status === 'scheduled'}
						{@const projectHref = isShipped ? `/channel/${channelId}/project/${project.id}` : `/studio/${channelId}/${project.id}`}
						<Card.Root
							class={cn(
								'flex flex-col overflow-hidden transition-colors sm:flex-row',
								isSelected && 'border-primary/70 bg-primary/[0.03]'
							)}
						>
							<!-- Media preview (checkbox sits cleanly on poster corner in select mode) -->
							<div class="relative flex shrink-0 items-center justify-center bg-muted/40 p-3 sm:w-[136px]">
								<div class="relative aspect-[9/16] w-[112px] overflow-hidden rounded-md border border-border bg-black sm:w-full">
									<a
										href={projectHref}
										aria-label="Open {title}"
										class="group block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
									>
										{#if project.thumbnailUrl}
											<img
												src={project.thumbnailUrl}
												alt=""
												width="112"
												height="199"
												loading="lazy"
												class="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
											/>
										{:else}
											<span class="flex size-full flex-col items-center justify-center gap-1 bg-muted text-muted-foreground">
												<Film aria-hidden="true" class="size-5" />
												<span class="text-[11px]">{project.videoPath ? 'Rendered' : 'No render'}</span>
											</span>
										{/if}
										{#if project.videoPath}
											<span
												aria-hidden="true"
												class="absolute bottom-2 right-2 flex size-7 items-center justify-center rounded-full bg-black/75 text-white transition-transform duration-150 group-hover:scale-105"
											>
												<Play class="size-3.5 translate-x-[0.5px] fill-current" />
											</span>
										{/if}
									</a>

									{#if selectMode}
										<div class="absolute left-2 top-2 rounded-md bg-background/90 p-1 shadow-sm backdrop-blur-[2px]">
											<Checkbox
												checked={isSelected}
												onchange={() => toggleSelect(project.id)}
												aria-label="Select {title}"
											/>
										</div>
									{/if}
								</div>
							</div>

							<!-- Content (clean, title never pushed by checkbox) -->
							<div class="flex min-w-0 flex-1 flex-col justify-between gap-4 p-5">
								<div class="flex flex-col gap-2">
									<div class="flex items-start justify-between gap-3">
										<div class="min-w-0">
											<h2 class="text-base font-semibold leading-snug text-foreground">
												<a
													href={projectHref}
													class="hover:text-primary focus-visible:outline-none focus-visible:underline"
												>
													{title}
												</a>
											</h2>
											<p class="mt-0.5 font-mono text-xs text-muted-foreground">{project.id}</p>
										</div>
										<StatusBadge status={project.status} />
									</div>

									{#if project.topic?.subject}
										<p class="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
											{project.topic.subject}
										</p>
									{/if}

									<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
										<span>{formatDuration(project.content?.target_duration_sec)}</span>
										{#if project.technical?.fps}
											<span>{project.technical.fps} fps</span>
										{/if}
										{#if project.upload?.scheduled_time_utc}
											<span>
												{project.status === 'scheduled' ? 'Scheduled' : 'Published'}
												{formatDateTime(project.upload.scheduled_time_utc)}
											</span>
										{/if}
										{#if project.upload?.stats?.viewCount !== undefined}
											<span class="inline-flex items-center gap-1">
												<Eye aria-hidden="true" class="size-3.5" />
												{formatNumber(project.upload.stats.viewCount)}
											</span>
										{/if}
										{#if project.upload?.stats?.likeCount !== undefined}
											<span class="inline-flex items-center gap-1">
												<ThumbsUp aria-hidden="true" class="size-3.5" />
												{formatNumber(project.upload.stats.likeCount)}
											</span>
										{/if}
									</div>
								</div>

								<div class="flex items-center justify-end gap-2 border-t border-border/60 pt-3">
									{#if project.upload?.youtube_id}
										<Button
											href="https://youtube.com/shorts/{project.upload.youtube_id}"
											target="_blank"
											rel="noreferrer"
											variant="ghost"
											size="sm"
										>
											<ExternalLink data-icon="inline-start" aria-hidden="true" />
											YouTube
										</Button>
									{/if}
									<Button href={projectHref} variant="secondary" size="sm">
										{isShipped ? 'Manage Video' : 'Open in Studio'}
									</Button>
								</div>
							</div>
						</Card.Root>
					{/each}
				</div>

				<div class="rounded-xl border border-border bg-card px-4 py-3">
					<Pagination
						page={safePage}
						{pageSize}
						totalItems={filteredProjects.length}
						onPageChange={handlePageChange}
						onPageSizeChange={handlePageSizeChange}
					/>
				</div>
			</div>
		{:else}
			<Card.Root class="overflow-hidden">
				<VideoTable
					projects={paginatedProjects}
					showChannel={false}
					{selectMode}
					selectedIds={visibleSelectedIds}
					onToggleSelect={toggleSelect}
					onToggleSelectAll={toggleSelectAllOnPage}
				/>
				<div class="border-t border-border/70 px-4 py-3">
					<Pagination
						page={safePage}
						{pageSize}
						totalItems={filteredProjects.length}
						onPageChange={handlePageChange}
						onPageSizeChange={handlePageSizeChange}
					/>
				</div>
			</Card.Root>
		{/if}
	{/if}
</div>
