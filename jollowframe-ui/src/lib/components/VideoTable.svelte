<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Film from '@lucide/svelte/icons/film';
	import { Button } from '$lib/components/ui/button';
	import { Avatar } from '$lib/components/ui/avatar';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import * as Table from '$lib/components/ui/table';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import { formatDateTime, formatDuration, formatNumber } from '$lib/utils';
	import type { OverviewChannel, ProjectSummary } from '$lib/types';

	let {
		projects = [],
		channels = [],
		showChannel = true,
		selectMode = false,
		selectedIds = [],
		onToggleSelect = undefined,
		onToggleSelectAll = undefined
	}: {
		projects: ProjectSummary[];
		channels?: OverviewChannel[];
		showChannel?: boolean;
		selectMode?: boolean;
		selectedIds?: string[];
		onToggleSelect?: (id: string) => void;
		onToggleSelectAll?: () => void;
	} = $props();

	let allSelected = $derived(
		projects.length > 0 && projects.every((p) => selectedIds.includes(p.id))
	);
	let someSelected = $derived(
		!allSelected && projects.some((p) => selectedIds.includes(p.id))
	);
</script>

<Table.Root>
	<Table.Header>
		<Table.Row class="hover:bg-transparent">
			{#if selectMode}
				<Table.Head class="w-10 px-3">
					<Checkbox
						checked={allSelected}
						indeterminate={someSelected}
						onchange={() => onToggleSelectAll?.()}
						aria-label="Select all videos on this page"
					/>
				</Table.Head>
			{/if}
			<Table.Head class="px-3">Video</Table.Head>
			{#if showChannel}
				<Table.Head class="hidden whitespace-nowrap px-3 md:table-cell">Channel</Table.Head>
			{/if}
			<Table.Head class="whitespace-nowrap px-3">Status</Table.Head>
			<Table.Head class="hidden whitespace-nowrap px-3 sm:table-cell">Publish Time</Table.Head>
			<Table.Head class="hidden whitespace-nowrap px-3 text-right lg:table-cell">Duration</Table.Head>
			<Table.Head class="hidden whitespace-nowrap px-3 text-right lg:table-cell">Views</Table.Head>
			<Table.Head class="whitespace-nowrap px-3 text-right">Action</Table.Head>
		</Table.Row>
	</Table.Header>
	<Table.Body>
		{#each projects as project (`${project.channelId}/${project.id}`)}
			{@const title = project.upload?.title || project.topic?.title_working || project.id}
			{@const subtitle = project.topic?.subject || project.id}
			{@const isSelected = selectMode && selectedIds.includes(project.id)}
			{@const isShipped = project.status === 'published' || project.status === 'scheduled'}
			{@const rowHref = isShipped ? `/channel/${project.channelId}/project/${project.id}` : `/studio/${project.channelId}/${project.id}`}
			{@const channelAvatar = channels.find((c) => c.id === project.channelId)?.avatarUrl}
			<Table.Row data-selected={isSelected}>
				{#if selectMode}
					<Table.Cell class="w-10 px-3">
						<Checkbox
							checked={isSelected}
							onchange={() => onToggleSelect?.(project.id)}
							aria-label="Select {title}"
						/>
					</Table.Cell>
				{/if}
				<Table.Cell class="max-w-[260px] px-3 sm:max-w-[320px] xl:max-w-[380px]">
					<div class="flex min-w-0 items-center gap-3">
						<a
							href={rowHref}
							class="relative block h-12 w-7 shrink-0 overflow-hidden rounded border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							tabindex="-1"
							aria-hidden="true"
						>
							{#if project.thumbnailUrl}
								<img
									src={project.thumbnailUrl}
									alt=""
									width="28"
									height="48"
									loading="lazy"
									class="size-full object-cover"
								/>
							{:else}
								<span class="flex size-full items-center justify-center text-muted-foreground">
									<Film class="size-3.5" />
								</span>
							{/if}
						</a>
						<div class="min-w-0 flex-1">
							<a
								href={rowHref}
								class="block truncate text-sm font-medium text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
								{title}
							>
								{title}
							</a>
							<p class="mt-0.5 truncate text-xs text-muted-foreground" title={subtitle}>
								{subtitle}
							</p>
						</div>
					</div>
				</Table.Cell>
				{#if showChannel}
					<Table.Cell class="hidden whitespace-nowrap px-3 md:table-cell">
						<a
							href="/channel/{project.channelId}"
							class="inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:underline"
						>
							<Avatar
								src={channelAvatar}
								alt=""
								fallback={project.channelName || project.channelId}
								size="xs"
								class="size-5"
							/>
							<span class="max-w-[140px] truncate">{project.channelName || project.channelId}</span>
						</a>
					</Table.Cell>
				{/if}
				<Table.Cell class="whitespace-nowrap px-3">
					<StatusBadge status={project.status} />
				</Table.Cell>
				<Table.Cell class="hidden whitespace-nowrap px-3 text-xs text-muted-foreground tabular-nums sm:table-cell">
					{project.upload?.scheduled_time_utc
						? formatDateTime(project.upload.scheduled_time_utc)
						: '—'}
				</Table.Cell>
				<Table.Cell class="hidden whitespace-nowrap px-3 text-right text-xs text-muted-foreground tabular-nums lg:table-cell">
					{formatDuration(project.content?.target_duration_sec)}
				</Table.Cell>
				<Table.Cell class="hidden whitespace-nowrap px-3 text-right text-xs font-medium text-foreground tabular-nums lg:table-cell">
					{project.upload?.stats?.viewCount !== undefined
						? formatNumber(project.upload.stats.viewCount)
						: '—'}
				</Table.Cell>
				<Table.Cell class="whitespace-nowrap px-3 text-right">
					<div class="inline-flex items-center justify-end gap-1">
						{#if project.upload?.youtube_id}
							<Button
								href="https://youtube.com/shorts/{project.upload.youtube_id}"
								target="_blank"
								rel="noreferrer"
								variant="ghost"
								size="icon-sm"
								aria-label="Open {title} on YouTube"
								title="Open on YouTube"
							>
								<ExternalLink aria-hidden="true" />
							</Button>
						{/if}
						<Button
							href={rowHref}
							variant="outline"
							size="sm"
						>
							{isShipped ? 'Manage' : 'Studio'}
						</Button>
					</div>
				</Table.Cell>
			</Table.Row>
		{/each}
	</Table.Body>
</Table.Root>
