<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import Search from '@lucide/svelte/icons/search';
	import Film from '@lucide/svelte/icons/film';
	import X from '@lucide/svelte/icons/x';
	import { useStudio } from '$lib/studio.svelte';
	import { VideoTable } from '$lib/components';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { Pagination, clampPageSize } from '$lib/components/ui/pagination';
	import * as Card from '$lib/components/ui/card';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Empty } from '$lib/components/ui/empty';
	import { cn, getStatusMeta, type StatusGroup } from '$lib/utils';

	const studio = useStudio();

	let channels = $derived(studio.channels);
	let loading = $derived(studio.loading);
	let error = $derived(studio.error);

	type VideosTab = 'live_scheduled' | 'scheduled' | 'published' | 'in_studio' | 'all';

	let statusFilter = $derived(
		($page.url.searchParams.get('status') as VideosTab) || 'live_scheduled'
	);
	let channelFilter = $derived($page.url.searchParams.get('channel') || 'all');
	let sortBy = $derived(
		($page.url.searchParams.get('sort') as 'schedule_first' | 'recent' | 'schedule' | 'views') ||
			'schedule_first'
	);
	let currentPage = $derived(Math.max(1, Number($page.url.searchParams.get('page')) || 1));
	let pageSize = $derived(clampPageSize($page.url.searchParams.get('limit'), 10));
	let query = $state('');

	function updateQuery(next: Record<string, string | number | null>) {
		const url = new URL($page.url);
		for (const [k, v] of Object.entries(next)) {
			const str = v === null || v === undefined ? '' : String(v);
			if (
				!str ||
				(k === 'status' && str === 'live_scheduled') ||
				(k !== 'status' && str === 'all') ||
				(k === 'sort' && str === 'schedule_first') ||
				(k === 'page' && str === '1') ||
				(k === 'limit' && str === '10')
			) {
				url.searchParams.delete(k);
			} else {
				url.searchParams.set(k, str);
			}
		}
		goto(url.pathname + url.search, { replaceState: true, noScroll: true, keepFocus: true });
	}

	let allProjects = $derived(channels.flatMap((c) => c.projects || []));

	let channelOptions = $derived<SelectOption[]>([
		{ value: 'all', label: 'All channels' },
		...channels.map((ch) => ({ value: ch.id, label: ch.name }))
	]);

	const sortOptions: SelectOption[] = [
		{ value: 'schedule_first', label: 'Default order' },
		{ value: 'recent', label: 'Newest first' },
		{ value: 'schedule', label: 'Soonest scheduled' },
		{ value: 'views', label: 'Most views' }
	];

	let counts = $derived.by(() => {
		const c = { live_scheduled: 0, scheduled: 0, published: 0, in_studio: 0, all: 0 };
		for (const p of allProjects) {
			if (channelFilter !== 'all' && p.channelId !== channelFilter) continue;
			c.all++;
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

	let filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const list = allProjects.filter((p) => {
			if (channelFilter !== 'all' && p.channelId !== channelFilter) return false;
			const g = getStatusMeta(p.status).group;
			if (statusFilter === 'live_scheduled' && g !== 'published' && g !== 'scheduled') return false;
			if (statusFilter === 'in_studio' && (g === 'published' || g === 'scheduled')) return false;
			if ((statusFilter === 'published' || statusFilter === 'scheduled') && g !== statusFilter) return false;
			if (q) {
				const haystack = [
					p.id,
					p.upload?.title,
					p.topic?.title_working,
					p.topic?.subject,
					p.channelName
				]
					.filter(Boolean)
					.join(' ')
					.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			return true;
		});

		return [...list].sort((a, b) => {
			if (sortBy === 'views') {
				return (b.upload?.stats?.viewCount || 0) - (a.upload?.stats?.viewCount || 0);
			}
			if (sortBy === 'schedule') {
				const aTime = a.upload?.scheduled_time_utc
					? new Date(a.upload.scheduled_time_utc).getTime()
					: Infinity;
				const bTime = b.upload?.scheduled_time_utc
					? new Date(b.upload.scheduled_time_utc).getTime()
					: Infinity;
				if (aTime !== bTime) return aTime - bTime;
				return b.id.localeCompare(a.id);
			}
			if (sortBy === 'schedule_first') {
				const aSched = a.status === 'scheduled' && a.upload?.scheduled_time_utc ? 1 : 0;
				const bSched = b.status === 'scheduled' && b.upload?.scheduled_time_utc ? 1 : 0;
				if (aSched !== bSched) return bSched - aSched;
				if (aSched && bSched) {
					return (
						new Date(a.upload!.scheduled_time_utc!).getTime() -
						new Date(b.upload!.scheduled_time_utc!).getTime()
					);
				}
			}
			return b.id.localeCompare(a.id);
		});
	});

	let totalPages = $derived(Math.max(1, Math.ceil(filtered.length / pageSize)));
	let safePage = $derived(Math.min(currentPage, totalPages));
	let paginated = $derived(filtered.slice((safePage - 1) * pageSize, safePage * pageSize));

	const tabs: Array<{ id: VideosTab; label: string }> = [
		{ id: 'live_scheduled', label: 'Live & Scheduled' },
		{ id: 'scheduled', label: 'Scheduled' },
		{ id: 'published', label: 'Published' },
		{ id: 'in_studio', label: 'In Studio' },
		{ id: 'all', label: 'All' }
	];

	function clearFilters() {
		query = '';
		updateQuery({ status: null, channel: null, sort: null, page: null });
	}

	let hasActiveFilters = $derived(
		statusFilter !== 'live_scheduled' || channelFilter !== 'all' || query.trim().length > 0
	);
</script>

<svelte:head>
	<title>Videos | Jollowframe</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<div class="flex flex-wrap items-end justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">Videos</h1>
			<p class="mt-1 text-sm text-muted-foreground">
				Published and scheduled YouTube Shorts across your channels. Active drafts live in Studio.
			</p>
		</div>
	</div>

	{#if error}
		<Alert variant="destructive">{error}</Alert>
	{/if}

	<!-- Toolbar -->
	<div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
		<div
			class="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1"
			role="tablist"
			aria-label="Filter videos by status"
		>
			{#each tabs as tab (tab.id)}
				<button
					type="button"
					role="tab"
					aria-selected={statusFilter === tab.id}
					onclick={() => updateQuery({ status: tab.id, page: 1 })}
					class={cn(
						'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						statusFilter === tab.id
							? 'bg-secondary text-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<span>{tab.label}</span>
					{#if !loading}
						<span class="tabular-nums text-[11px] opacity-75">{counts[tab.id]}</span>
					{/if}
				</button>
			{/each}
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<div class="relative min-w-[200px] flex-1 sm:w-60 sm:flex-none">
				<Search
					aria-hidden="true"
					class="pointer-events-none absolute left-2.5 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					type="search"
					bind:value={query}
					placeholder="Search videos…"
					aria-label="Search videos"
					autocomplete="off"
					class="pl-8"
				/>
			</div>
			<div class="w-48">
				<Select
					value={channelFilter}
					options={channelOptions}
					ariaLabel="Filter by channel"
					onchange={(v) => updateQuery({ channel: v, page: 1 })}
				/>
			</div>
			<div class="w-44">
				<Select
					value={sortBy}
					options={sortOptions}
					ariaLabel="Sort videos"
					align="end"
					onchange={(v) => updateQuery({ sort: v, page: 1 })}
				/>
			</div>
			{#if hasActiveFilters}
				<Button variant="ghost" size="sm" onclick={clearFilters}>
					<X data-icon="inline-start" aria-hidden="true" />
					Clear
				</Button>
			{/if}
		</div>
	</div>

	<!-- Shared Video Table + Pagination -->
	<Card.Root class="overflow-hidden">
		{#if loading}
			<div class="flex flex-col gap-3 p-5">
				{#each [1, 2, 3, 4, 5] as row (row)}
					<div class="flex items-center gap-3">
						<Skeleton class="h-12 w-7 rounded" />
						<Skeleton class="h-4 flex-1" />
						<Skeleton class="h-5 w-20 rounded-full" />
						<Skeleton class="h-4 w-16" />
					</div>
				{/each}
			</div>
		{:else if filtered.length === 0}
			<Empty
				title="No matching videos"
				description="Try clearing your search query or switching to a different status or channel filter."
				class="rounded-none border-0"
			>
				{#snippet icon()}<Film aria-hidden="true" />{/snippet}
				{#snippet action()}
					{#if hasActiveFilters}
						<Button variant="outline" size="sm" onclick={clearFilters}>Reset Filters</Button>
					{/if}
				{/snippet}
			</Empty>
		{:else}
			<VideoTable projects={paginated} {channels} showChannel />
			<div class="border-t border-border/70 px-4 py-3">
				<Pagination
					page={safePage}
					{pageSize}
					totalItems={filtered.length}
					onPageChange={(p) => updateQuery({ page: p })}
					onPageSizeChange={(limit) => updateQuery({ limit, page: 1 })}
				/>
			</div>
		{/if}
	</Card.Root>
</div>
