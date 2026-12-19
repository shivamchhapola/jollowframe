<script lang="ts">
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Eye from '@lucide/svelte/icons/eye';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Alert } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn, formatDateTime, formatNumber } from '$lib/utils';
	import type { ProjectDetail, YouTubeStatus } from '$lib/types';

	let {
		project,
		ytStatus = null,
		syncingVideo = false,
		syncVideoMessage = null,
		showEmbed = $bindable(false),
		onSyncVideo
	}: {
		project: ProjectDetail;
		ytStatus: YouTubeStatus | null;
		syncingVideo?: boolean;
		syncVideoMessage?: { ok: boolean; text: string } | null;
		showEmbed?: boolean;
		onSyncVideo: () => void | Promise<void>;
	} = $props();
</script>

{#if project.upload?.youtube_id}
	<Card.Root>
		<Card.Header class="flex-row flex-wrap items-center justify-between gap-2 pb-3">
			<div>
				<Card.Title>YouTube Performance</Card.Title>
				{#if project.upload.last_synced_utc}
					<Card.Description class="mt-0.5 text-xs">
						Last synced {formatDateTime(project.upload.last_synced_utc)}
					</Card.Description>
				{/if}
			</div>
			{#if ytStatus?.connected}
				<Button variant="outline" size="sm" onclick={onSyncVideo} disabled={syncingVideo}>
					{#if syncingVideo}
						<Spinner class="size-3.5" />
						Syncing…
					{:else}
						<RefreshCw data-icon="inline-start" aria-hidden="true" />
						Sync Stats
					{/if}
				</Button>
			{/if}
		</Card.Header>
		<Card.Content class="flex flex-col gap-4">
			<div class="grid grid-cols-3 gap-4 rounded-lg border border-border/70 bg-muted/35 p-4">
				<div class="flex flex-col gap-1">
					<span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
						<Eye aria-hidden="true" class="size-3.5" /> Views
					</span>
					<span class="text-xl font-bold text-foreground tabular-nums">
						{formatNumber(project.upload.stats?.viewCount)}
					</span>
				</div>
				<div class="flex flex-col gap-1">
					<span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
						<ThumbsUp aria-hidden="true" class="size-3.5" /> Likes
					</span>
					<span class="text-xl font-bold text-foreground tabular-nums">
						{formatNumber(project.upload.stats?.likeCount)}
					</span>
				</div>
				<div class="flex flex-col gap-1">
					<span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
						<MessageSquare aria-hidden="true" class="size-3.5" /> Comments
					</span>
					<span class="text-xl font-bold text-foreground tabular-nums">
						{formatNumber(project.upload.stats?.commentCount)}
					</span>
				</div>
			</div>

			{#if syncVideoMessage}
				<Alert variant={syncVideoMessage.ok ? 'success' : 'destructive'} class="text-xs">
					{syncVideoMessage.text}
				</Alert>
			{/if}

			<div class="rounded-lg border border-border/70 bg-muted/25">
				<button
					type="button"
					aria-expanded={showEmbed}
					onclick={() => (showEmbed = !showEmbed)}
					class="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<span>{showEmbed ? 'Hide embedded YouTube player' : 'Show embedded YouTube player'}</span>
					<ChevronDown
						aria-hidden="true"
						class={cn('size-4 transition-transform duration-150', showEmbed && 'rotate-180')}
					/>
				</button>
				{#if showEmbed}
					<div class="flex flex-col items-center gap-2 border-t border-border/70 p-4">
						<iframe
							src="https://www.youtube.com/embed/{project.upload.youtube_id}"
							title={project.upload.title || 'YouTube Short'}
							class="aspect-[9/16] w-full max-w-[260px] rounded-md border border-border bg-black"
							allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
							allowfullscreen
						></iframe>
						<p class="max-w-sm text-center text-xs text-muted-foreground">
							Private or scheduled Shorts only play inside the embed when signed into the channel’s Google account.
						</p>
					</div>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
{/if}
