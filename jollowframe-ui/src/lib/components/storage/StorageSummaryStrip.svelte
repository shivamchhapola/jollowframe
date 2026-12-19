<script lang="ts">
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import Film from '@lucide/svelte/icons/film';
	import Music from '@lucide/svelte/icons/music';
	import FolderArchive from '@lucide/svelte/icons/folder-archive';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn, formatBytes } from '$lib/utils';
	import type { StorageReport } from './types';

	let {
		loading = false,
		report = null,
		projectCount = 0,
		retentionDays = '30'
	}: {
		loading?: boolean;
		report: StorageReport | null;
		projectCount: number;
		retentionDays: string;
	} = $props();
</script>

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
				<p class="text-xs text-muted-foreground">Across {projectCount} projects</p>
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
