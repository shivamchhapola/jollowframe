<script lang="ts">
	import Image from '@lucide/svelte/icons/image';
	import FileCode2 from '@lucide/svelte/icons/file-code-2';
	import FileJson from '@lucide/svelte/icons/file-json';
	import Music from '@lucide/svelte/icons/music';
	import File from '@lucide/svelte/icons/file';
	import Film from '@lucide/svelte/icons/film';
	import Play from '@lucide/svelte/icons/play';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Alert } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn, formatDuration } from '$lib/utils';
	import type { ProjectDetail, YouTubeStatus } from '$lib/types';

	let {
		project,
		channelId,
		projectId,
		ytStatus = null,
		settingThumb = false,
		thumbMessage = null,
		playingPreview = $bindable(false),
		onSetThumbnail
	}: {
		project: ProjectDetail;
		channelId: string;
		projectId: string;
		ytStatus: YouTubeStatus | null;
		settingThumb?: boolean;
		thumbMessage?: { ok: boolean; text: string } | null;
		playingPreview?: boolean;
		onSetThumbnail: () => void | Promise<void>;
	} = $props();

	let fileTab = $state<'source' | 'assets'>('source');

	let localThumbFile = $derived(
		(project.assetFiles || []).find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f)) || null
	);
	let ytThumbUrl = $derived(
		project.upload?.youtube_thumbnail_url ||
			(project.upload?.youtube_id
				? `https://i.ytimg.com/vi/${project.upload.youtube_id}/hqdefault.jpg`
				: null)
	);

	function fileIconKind(file: string): 'image' | 'audio' | 'json' | 'code' | 'other' {
		if (/\.(png|jpe?g|webp|svg)$/i.test(file)) return 'image';
		if (/\.(wav|mp3|m4a)$/i.test(file)) return 'audio';
		if (/\.json$/i.test(file)) return 'json';
		if (/\.(html|js|ts|css|py)$/i.test(file)) return 'code';
		return 'other';
	}
</script>

<div class="flex flex-col gap-6 lg:col-span-4">
	<!-- Video Preview -->
	<Card.Root>
		<Card.Header class="pb-3">
			<div class="flex items-center justify-between gap-2">
				<Card.Title>Preview</Card.Title>
				{#if project.technical?.engine}
					<Badge variant="muted">{project.technical.engine}</Badge>
				{/if}
			</div>
		</Card.Header>
		<Card.Content class="flex flex-col gap-3">
			{#if project.videoPath}
				<div class="flex justify-center rounded-lg bg-muted/60 p-3">
					{#if playingPreview || !project.thumbnailUrl}
						<video
							controls
							autoplay={playingPreview}
							preload="metadata"
							class="aspect-[9/16] w-full max-w-[260px] rounded-md border border-border bg-black object-contain"
						>
							<source src={project.videoPath} type="video/mp4" />
						</video>
					{:else}
						<button
							type="button"
							onclick={() => (playingPreview = true)}
							aria-label="Play rendered Short preview"
							class="group relative block aspect-[9/16] w-full max-w-[260px] overflow-hidden rounded-md border border-border bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<img
								src={project.thumbnailUrl}
								alt=""
								width="260"
								height="462"
								class="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
							/>
							<span
								aria-hidden="true"
								class="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/35"
							>
								<span class="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform duration-150 group-hover:scale-105">
									<Play class="size-5 translate-x-[1px] fill-current" />
								</span>
							</span>
						</button>
					{/if}
				</div>
			{:else}
				<div class="flex aspect-[9/16] max-h-[300px] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 text-muted-foreground">
					<Film aria-hidden="true" class="size-6" />
					<span class="text-xs">No rendered MP4 yet</span>
				</div>
			{/if}

			<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
				{#if project.technical?.resolution?.length === 2}
					<span>{project.technical.resolution[0]}×{project.technical.resolution[1]}</span>
				{/if}
				{#if project.technical?.fps}
					<span>{project.technical.fps} fps</span>
				{/if}
				{#if project.content?.target_duration_sec}
					<span>{formatDuration(project.content.target_duration_sec)}</span>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>

	<!-- Thumbnail Comparison -->
	{#if localThumbFile || ytThumbUrl}
		<Card.Root>
			<Card.Header class="pb-3">
				<div class="flex items-center justify-between gap-2">
					<Card.Title>Thumbnail</Card.Title>
					{#if project.upload?.youtube_id && ytStatus?.connected && localThumbFile}
						<Button
							variant="outline"
							size="sm"
							onclick={onSetThumbnail}
							disabled={settingThumb}
						>
							{#if settingThumb}
								<Spinner class="size-3.5" />
								Uploading…
							{:else}
								<Image data-icon="inline-start" aria-hidden="true" />
								Push to YouTube
							{/if}
						</Button>
					{/if}
				</div>
			</Card.Header>
			<Card.Content class="flex flex-col gap-3">
				<div class="grid grid-cols-2 gap-3">
					<div class="flex flex-col gap-1.5">
						<span class="text-xs font-medium text-muted-foreground">Local file</span>
						{#if localThumbFile}
							<img
								src="/static/channels/{channelId}/projects/{projectId}/assets/{localThumbFile}"
								alt="Local thumbnail"
								width="160"
								height="284"
								loading="lazy"
								class="aspect-[9/16] w-full rounded-md border border-border object-cover"
							/>
						{:else}
							<div class="flex aspect-[9/16] items-center justify-center rounded-md border border-dashed border-border bg-muted/40 p-2 text-center text-xs text-muted-foreground">
								No *-thumb file
							</div>
						{/if}
					</div>
					<div class="flex flex-col gap-1.5">
						<span class="text-xs font-medium text-muted-foreground">Live on YouTube</span>
						{#if ytThumbUrl}
							<img
								src={ytThumbUrl}
								alt="YouTube thumbnail"
								width="160"
								height="284"
								loading="lazy"
								class="aspect-[9/16] w-full rounded-md border border-border bg-black object-cover"
							/>
						{:else}
							<div class="flex aspect-[9/16] items-center justify-center rounded-md border border-dashed border-border bg-muted/40 p-2 text-center text-xs text-muted-foreground">
								Not synced yet
							</div>
						{/if}
					</div>
				</div>

				{#if thumbMessage}
					<Alert variant={thumbMessage.ok ? 'success' : 'warning'} class="text-xs">
						{thumbMessage.text}
					</Alert>
				{/if}
			</Card.Content>
		</Card.Root>
	{/if}

	<!-- Files -->
	<Card.Root>
		<Card.Header class="pb-3">
			<div class="flex items-center justify-between gap-2">
				<Card.Title>Files</Card.Title>
				<div
					class="flex items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5"
					role="tablist"
					aria-label="Project file folders"
				>
					<button
						type="button"
						role="tab"
						aria-selected={fileTab === 'source'}
						onclick={() => (fileTab = 'source')}
						class={cn(
							'rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
							fileTab === 'source'
								? 'bg-card text-foreground shadow-sm'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						Source ({project.sourceFiles?.length || 0})
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={fileTab === 'assets'}
						onclick={() => (fileTab = 'assets')}
						class={cn(
							'rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
							fileTab === 'assets'
								? 'bg-card text-foreground shadow-sm'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						Assets ({project.assetFiles?.length || 0})
					</button>
				</div>
			</div>
		</Card.Header>
		<Card.Content>
			{@const activeFiles = fileTab === 'source' ? project.sourceFiles || [] : project.assetFiles || []}
			{@const baseFolder = fileTab === 'source' ? 'src' : 'assets'}
			{#if activeFiles.length > 0}
				<ul class="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
					{#each activeFiles as file (file)}
						{@const kind = fileIconKind(file)}
						<li>
							<a
								href="/static/channels/{channelId}/projects/{projectId}/{baseFolder}/{file}"
								target="_blank"
								rel="noreferrer"
								class="flex items-center gap-2 rounded-md px-2 py-1.5 font-mono text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								{#if kind === 'image'}
									<Image aria-hidden="true" class="size-3.5 shrink-0" />
								{:else if kind === 'audio'}
									<Music aria-hidden="true" class="size-3.5 shrink-0" />
								{:else if kind === 'json'}
									<FileJson aria-hidden="true" class="size-3.5 shrink-0" />
								{:else if kind === 'code'}
									<FileCode2 aria-hidden="true" class="size-3.5 shrink-0" />
								{:else}
									<File aria-hidden="true" class="size-3.5 shrink-0" />
								{/if}
								<span class="min-w-0 truncate">{file}</span>
							</a>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="py-3 text-xs text-muted-foreground">No files in {baseFolder}/.</p>
			{/if}
		</Card.Content>
	</Card.Root>
</div>
