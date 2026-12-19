<script lang="ts">
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Eye from '@lucide/svelte/icons/eye';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import Film from '@lucide/svelte/icons/film';
	import Link2 from '@lucide/svelte/icons/link-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Tv from '@lucide/svelte/icons/tv';
	import { useStudio } from '$lib/studio.svelte';
	import { VideoTable } from '$lib/components';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Card from '$lib/components/ui/card';
	import { Avatar } from '$lib/components/ui/avatar';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Empty } from '$lib/components/ui/empty';
	import { PipelineBar } from '$lib/components/ui/pipeline-bar';
	import {
		cn,
		formatBytes,
		formatDateTime,
		formatNumber,
		getStatusMeta,
		type StatusGroup
	} from '$lib/utils';

	const LATEST_LIMIT = 10;

	const studio = useStudio();

	let activeTab = $state<'all' | StatusGroup>('all');

	let channels = $derived(studio.channels);
	let loading = $derived(studio.loading);
	let refreshing = $derived(studio.refreshing);
	let error = $derived(studio.error);

	let totalProjects = $derived(channels.reduce((acc, c) => acc + (c.projectCount || 0), 0));
	let totalRendered = $derived(channels.reduce((acc, c) => acc + (c.renderedCount || 0), 0));
	let totalPublished = $derived(channels.reduce((acc, c) => acc + (c.publishedCount || 0), 0));
	let totalScheduled = $derived(channels.reduce((acc, c) => acc + (c.scheduledCount || 0), 0));
	let totalReady = $derived(channels.reduce((acc, c) => acc + (c.readyCount || 0), 0));
	let totalDrafts = $derived(channels.reduce((acc, c) => acc + (c.draftCount || 0), 0));
	let totalViews = $derived(channels.reduce((acc, c) => acc + (c.totalViews || 0), 0));
	let totalLikes = $derived(channels.reduce((acc, c) => acc + (c.totalLikes || 0), 0));
	let totalComments = $derived(channels.reduce((acc, c) => acc + (c.totalComments || 0), 0));
	let totalBytes = $derived(channels.reduce((acc, c) => acc + (c.sizeBytes || 0), 0));
	let connectedCount = $derived(channels.filter((c) => c.youtubeConnected).length);

	let allProjects = $derived.by(() => {
		const list = channels.flatMap((c) => c.projects || []);
		return [...list].sort((a, b) => {
			// Match default ordering: scheduled soonest first, then newest project id
			const aSched = a.status === 'scheduled' && a.upload?.scheduled_time_utc ? 1 : 0;
			const bSched = b.status === 'scheduled' && b.upload?.scheduled_time_utc ? 1 : 0;
			if (aSched !== bSched) return bSched - aSched;
			if (aSched && bSched) {
				return (
					new Date(a.upload!.scheduled_time_utc!).getTime() -
					new Date(b.upload!.scheduled_time_utc!).getTime()
				);
			}
			return b.id.localeCompare(a.id);
		});
	});

	let matchingProjects = $derived(
		activeTab === 'all'
			? allProjects
			: allProjects.filter((p) => getStatusMeta(p.status).group === activeTab)
	);

	let visibleProjects = $derived(matchingProjects.slice(0, LATEST_LIMIT));

	const tabs: Array<{ id: 'all' | StatusGroup; label: string }> = [
		{ id: 'all', label: 'All' },
		{ id: 'scheduled', label: 'Scheduled' },
		{ id: 'ready', label: 'Ready' },
		{ id: 'published', label: 'Published' },
		{ id: 'draft', label: 'Drafts' }
	];

	function tabCount(id: 'all' | StatusGroup): number {
		if (id === 'all') return totalProjects;
		if (id === 'published') return totalPublished;
		if (id === 'scheduled') return totalScheduled;
		if (id === 'ready') return totalReady;
		return totalDrafts;
	}
</script>

<svelte:head>
	<title>Dashboard | Jollowframe</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<!-- Page Header -->
	<div class="flex flex-wrap items-end justify-between gap-4">
		<div class="min-w-0">
			<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">Dashboard</h1>
			<p class="mt-1 text-sm text-muted-foreground">
				{#if loading}
					Loading channels and publishing queue…
				{:else}
					{channels.length} {channels.length === 1 ? 'channel' : 'channels'}, {connectedCount} connected to YouTube.
					{#if studio.lastLoadedAt}
						Updated {formatDateTime(studio.lastLoadedAt.toISOString())}.
					{/if}
				{/if}
			</p>
		</div>
		<div class="flex items-center gap-2">
			<Button href="/videos" variant="outline" size="sm">
				<Film data-icon="inline-start" aria-hidden="true" />
				All Videos
			</Button>
			<Button
				variant="default"
				size="sm"
				onclick={() => studio.load(true)}
				disabled={loading || refreshing}
			>
				{#if refreshing}
					<Spinner class="size-3.5" />
					Refreshing…
				{:else}
					<RefreshCw data-icon="inline-start" aria-hidden="true" />
					Refresh
				{/if}
			</Button>
		</div>
	</div>

	{#if error}
		<Alert variant="destructive">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<span>{error}</span>
				<Button variant="outline" size="sm" onclick={() => studio.load(true)}>Retry</Button>
			</div>
		</Alert>
	{/if}

	<!-- Key Metrics Strip -->
	<section aria-label="Channel totals">
		<div class="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Synced Views</span>
					<Eye aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-24" />
					<Skeleton class="h-3.5 w-32" />
				{:else}
					<p class="text-2xl font-bold tracking-tight text-foreground tabular-nums">
						{formatNumber(totalViews)}
					</p>
					<p class="text-xs text-muted-foreground tabular-nums">
						{formatNumber(totalLikes)} likes · {formatNumber(totalComments)} comments
					</p>
				{/if}
			</div>

			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Publishing Queue</span>
					<CalendarClock aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-16" />
					<Skeleton class="h-3.5 w-36" />
				{:else}
					<p class="text-2xl font-bold tracking-tight text-foreground tabular-nums">
						{totalScheduled + totalReady}
					</p>
					<p class="text-xs text-muted-foreground tabular-nums">
						{totalScheduled} scheduled · {totalReady} ready to publish
					</p>
				{/if}
			</div>

			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Published</span>
					<CircleCheck aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-16" />
					<Skeleton class="h-3.5 w-28" />
				{:else}
					<p class="text-2xl font-bold tracking-tight text-foreground tabular-nums">
						{totalPublished}
					</p>
					<p class="text-xs text-muted-foreground tabular-nums">
						of {totalProjects} videos ({totalRendered} rendered)
					</p>
				{/if}
			</div>

			<div class="flex flex-col gap-1.5 bg-card p-5">
				<div class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
					<span>Disk Usage</span>
					<HardDrive aria-hidden="true" class="size-4 text-muted-foreground/70" />
				</div>
				{#if loading}
					<Skeleton class="mt-1 h-8 w-24" />
					<Skeleton class="h-3.5 w-32" />
				{:else}
					<p class="text-2xl font-bold tracking-tight text-foreground tabular-nums">
						{formatBytes(totalBytes)}
					</p>
					<p class="text-xs text-muted-foreground">Assets, audio & renders</p>
				{/if}
			</div>
		</div>
	</section>

	<!-- Channels Section -->
	<section aria-labelledby="channels-heading" class="flex flex-col gap-4">
		<div class="flex items-center justify-between gap-4">
			<h2 id="channels-heading" class="text-lg font-semibold tracking-tight text-foreground">
				Channels
			</h2>
			{#if !loading && totalProjects > 0}
				<span class="text-xs text-muted-foreground tabular-nums">
					{totalPublished} live · {totalScheduled} scheduled · {totalReady} ready · {totalDrafts} drafts
				</span>
			{/if}
		</div>

		{#if loading}
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				{#each [1, 2] as item (item)}
					<Card.Root>
						<Card.Header class="flex-row items-start gap-3.5">
							<Skeleton class="size-12 rounded-full" />
							<div class="flex flex-1 flex-col gap-2">
								<Skeleton class="h-5 w-44" />
								<Skeleton class="h-4 w-full" />
							</div>
						</Card.Header>
						<Card.Content class="flex flex-col gap-4">
							<Skeleton class="h-2 w-full rounded-full" />
							<div class="grid grid-cols-3 gap-3">
								<Skeleton class="h-10 w-full" />
								<Skeleton class="h-10 w-full" />
								<Skeleton class="h-10 w-full" />
							</div>
						</Card.Content>
					</Card.Root>
				{/each}
			</div>
		{:else if channels.length === 0}
			<Empty
				title="No channels found"
				description="Add a channel folder with a channel.json manifest inside channels/ to manage it here."
			>
				{#snippet icon()}<Tv aria-hidden="true" />{/snippet}
			</Empty>
		{:else}
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				{#each channels as channel (channel.id)}
					<Card.Root class="flex flex-col transition-colors hover:border-border/90">
						<Card.Header class="flex-row items-start gap-3.5">
							<Avatar
								src={channel.avatarUrl}
								alt="{channel.name} logo"
								fallback={channel.name}
								size="lg"
							/>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<Card.Title class="truncate">
										<a
											href="/channel/{channel.id}"
											class="hover:text-primary focus-visible:outline-none focus-visible:underline"
										>
											{channel.name}
										</a>
									</Card.Title>
									{#if channel.youtubeConnected}
										<Badge variant="success">
											<span aria-hidden="true" class="size-1.5 rounded-full bg-success"></span>
											YouTube connected
										</Badge>
									{:else if channel.hasClientSecret}
										<Badge variant="warning">
											<AlertCircle aria-hidden="true" />
											Not connected
										</Badge>
									{:else}
										<Badge variant="muted">OAuth missing</Badge>
									{/if}
								</div>
								<Card.Description class="mt-1 line-clamp-2 text-[13px]">
									{channel.description || 'YouTube Shorts channel.'}
								</Card.Description>
							</div>
						</Card.Header>

						<Card.Content class="flex flex-1 flex-col justify-between gap-5">
							<PipelineBar
								published={channel.publishedCount}
								scheduled={channel.scheduledCount}
								ready={channel.readyCount}
								draft={channel.draftCount}
								showLegend
							/>

							<div class="grid grid-cols-3 gap-3 border-t border-border/60 pt-4 text-xs">
								<div>
									<p class="text-muted-foreground">Views</p>
									<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
										{formatNumber(channel.totalViews)}
									</p>
								</div>
								<div>
									<p class="text-muted-foreground">Target cadence</p>
									<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
										{channel.targetFrequencyPerDay || 1}/day
									</p>
								</div>
								<div>
									<p class="text-muted-foreground">Disk usage</p>
									<p class="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
										{formatBytes(channel.sizeBytes)}
									</p>
								</div>
							</div>
						</Card.Content>

						<Card.Footer class="justify-between">
							<span class="text-xs text-muted-foreground tabular-nums">
								{channel.projectCount} {channel.projectCount === 1 ? 'video' : 'videos'} · {channel.renderedCount} rendered
							</span>
							<div class="flex items-center gap-2">
								{#if !channel.youtubeConnected && channel.hasClientSecret}
									<Button href="/api/youtube/auth?channelId={channel.id}" variant="outline" size="sm">
										<Link2 data-icon="inline-start" aria-hidden="true" />
										Connect
									</Button>
								{/if}
								<Button href="/channel/{channel.id}" variant="secondary" size="sm">
									Open Channel
								</Button>
							</div>
						</Card.Footer>
					</Card.Root>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Recent & Scheduled Videos (Latest 10, same table as /videos) -->
	<section aria-labelledby="queue-heading" class="flex flex-col gap-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<h2 id="queue-heading" class="text-lg font-semibold tracking-tight text-foreground">
					Latest Videos
				</h2>
				<p class="mt-0.5 text-xs text-muted-foreground">
					Showing up to {LATEST_LIMIT} upcoming and recent videos across all channels.
				</p>
			</div>
			<div
				class="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1"
				role="tablist"
				aria-label="Filter videos by status"
			>
				{#each tabs as tab (tab.id)}
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === tab.id}
						onclick={() => (activeTab = tab.id)}
						class={cn(
							'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
							activeTab === tab.id
								? 'bg-secondary text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						<span>{tab.label}</span>
						{#if !loading}
							<span class="tabular-nums text-[11px] opacity-75">{tabCount(tab.id)}</span>
						{/if}
					</button>
				{/each}
			</div>
		</div>

		<Card.Root class="overflow-hidden">
			{#if loading}
				<div class="flex flex-col gap-3 p-5">
					{#each [1, 2, 3, 4] as row (row)}
						<div class="flex items-center gap-3">
							<Skeleton class="h-12 w-7 rounded" />
							<Skeleton class="h-4 flex-1" />
							<Skeleton class="h-5 w-20 rounded-full" />
							<Skeleton class="h-4 w-16" />
						</div>
					{/each}
				</div>
			{:else if visibleProjects.length === 0}
				<Empty
					title="No videos in this view"
					description={activeTab === 'all'
						? 'Create a video project under a channel to start tracking it here.'
						: `No videos are currently marked as ${activeTab}.`}
					class="rounded-none border-0"
				>
					{#snippet icon()}<Film aria-hidden="true" />{/snippet}
					{#snippet action()}
						{#if activeTab !== 'all'}
							<Button variant="outline" size="sm" onclick={() => (activeTab = 'all')}>
								Show All Videos
							</Button>
						{/if}
					{/snippet}
				</Empty>
			{:else}
				<VideoTable projects={visibleProjects} {channels} showChannel />
				<div class="flex items-center justify-between border-t border-border/70 px-4 py-3">
					<span class="text-xs text-muted-foreground tabular-nums">
						Showing {visibleProjects.length} of {matchingProjects.length}
					</span>
					<Button
						href={activeTab === 'all' ? '/videos' : `/videos?status=${activeTab}`}
						variant="ghost"
						size="sm"
					>
						View All Videos
					</Button>
				</div>
			{/if}
		</Card.Root>
	</section>
</div>
