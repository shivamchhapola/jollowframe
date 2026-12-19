<script lang="ts">
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Empty } from '$lib/components/ui/empty';
	import * as Table from '$lib/components/ui/table';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import { formatBytes, formatDate } from '$lib/utils';
	import {
		extraKey,
		projectKey,
		type ChannelExtra,
		type ProjectEntry
	} from './types';

	let {
		loading = false,
		projects = [],
		extras = [],
		selectedKeys = [],
		selectedExtras = [],
		bytesForProject,
		onToggleProject,
		onToggleExtra
	}: {
		loading?: boolean;
		projects: ProjectEntry[];
		extras: ChannelExtra[];
		selectedKeys: string[];
		selectedExtras: string[];
		bytesForProject: (p: ProjectEntry) => number;
		onToggleProject: (p: ProjectEntry) => void;
		onToggleExtra: (e: ChannelExtra) => void;
	} = $props();

	function dateSourceLabel(src: ProjectEntry['dateSource']): string {
		if (src === 'published_or_scheduled') return 'Publish date';
		if (src === 'last_synced') return 'Last synced';
		return 'File date';
	}
</script>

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
								onchange={() => onToggleExtra(extra)}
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
				{#each projects as project (projectKey(project))}
					{@const isSelected = selectedKeys.includes(projectKey(project))}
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
									onchange={() => onToggleProject(project)}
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
