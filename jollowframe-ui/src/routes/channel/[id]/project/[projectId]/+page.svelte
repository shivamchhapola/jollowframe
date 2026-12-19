<script lang="ts">
	import { page } from '$app/stores';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Upload from '@lucide/svelte/icons/upload';
	import Image from '@lucide/svelte/icons/image';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import Link2 from '@lucide/svelte/icons/link-2';
	import FileCode2 from '@lucide/svelte/icons/file-code-2';
	import FileJson from '@lucide/svelte/icons/file-json';
	import Music from '@lucide/svelte/icons/music';
	import File from '@lucide/svelte/icons/file';
	import Film from '@lucide/svelte/icons/film';
	import Eye from '@lucide/svelte/icons/eye';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Play from '@lucide/svelte/icons/play';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { useStudio } from '$lib/studio.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Breadcrumb } from '$lib/components/ui/breadcrumb';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { DateTimePicker } from '$lib/components/ui/date-time-picker';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Label } from '$lib/components/ui/label';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import { ConfirmDialog } from '$lib/components/ui/dialog';
	import {
		cn,
		formatDateTime,
		formatDuration,
		formatNumber,
		toLocalDateTimeInput
	} from '$lib/utils';
	import type { ProjectDetail, YouTubeStatus } from '$lib/types';

	const studio = useStudio();

	let channelId = $derived($page.params.id);
	let projectId = $derived($page.params.projectId);
	let project = $state.raw<(ProjectDetail & { channelName?: string; channelAvatarUrl?: string | null }) | null>(null);
	let ytStatus = $state.raw<YouTubeStatus | null>(null);
	let loading = $state(true);

	let editTitle = $state('');
	let editDescription = $state('');
	let editTags = $state('');
	let editVisibility = $state<'private' | 'unlisted' | 'public' | 'schedule'>('private');
	let editCategory = $state('28');
	let editSchedule = $state('');
	let editAiDisclosure = $state(true);

	let uploading = $state(false);
	let settingThumb = $state(false);
	let syncingVideo = $state(false);
	let copiedScript = $state(false);
	let confirmReuploadOpen = $state(false);
	let showEmbed = $state(false);
	let playingPreview = $state(false);
	let fileTab = $state<'source' | 'assets'>('source');

	let thumbMessage = $state<{ ok: boolean; text: string } | null>(null);
	let syncVideoMessage = $state<{ ok: boolean; text: string } | null>(null);
	let uploadResult = $state<{
		ok: boolean;
		youtubeId?: string;
		url?: string;
		studioUrl?: string;
		thumbnailSet?: boolean;
		thumbnailError?: string | null;
		error?: string;
	} | null>(null);

	function applyFormFromProject(data: ProjectDetail) {
		editTitle = data?.upload?.title || data?.topic?.title_working || '';
		editDescription = data?.upload?.description || '';
		editTags = (data?.upload?.tags || []).join(', ');
		editCategory = data?.upload?.categoryId || '28';
		if (data?.upload?.scheduled_time_utc) {
			editVisibility = 'schedule';
			editSchedule = toLocalDateTimeInput(data.upload.scheduled_time_utc);
		} else {
			editVisibility = data?.upload?.privacy || 'private';
			editSchedule = '';
		}
	}

	$effect(() => {
		const cId = channelId;
		const pId = projectId;
		if (!cId || !pId) return;

		let cancelled = false;
		loading = true;
		project = null;
		uploadResult = null;
		thumbMessage = null;
		syncVideoMessage = null;
		showEmbed = false;
		playingPreview = false;

		Promise.all([
			fetch(`/api/projects/${cId}/${pId}`).then((res) => res.json()),
			fetch(`/api/youtube/status/${cId}`).then((res) => res.json()).catch(() => null)
		])
			.then(([data, yt]) => {
				if (!cancelled) {
					project = data;
					ytStatus = yt;
					applyFormFromProject(data);
					loading = false;
				}
			})
			.catch((err) => {
				if (!cancelled) {
					project = {
						id: pId,
						channelId: cId,
						error: err instanceof Error ? err.message : 'Failed to load video.'
					};
					loading = false;
				}
			});

		return () => {
			cancelled = true;
		};
	});

	async function performUpload() {
		if (!channelId || !projectId) return;
		uploading = true;
		uploadResult = null;
		try {
			const isScheduled = editVisibility === 'schedule';
			if (isScheduled && !editSchedule) {
				uploadResult = { ok: false, error: 'Choose a schedule date and time before uploading.' };
				uploading = false;
				return;
			}
			const scheduledUtc = isScheduled && editSchedule ? new Date(editSchedule).toISOString() : null;
			const privacyToSend: 'private' | 'unlisted' | 'public' =
				editVisibility === 'schedule' ? 'private' : editVisibility;
			const res = await fetch(`/api/projects/${channelId}/${projectId}/upload`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					title: editTitle,
					description: editDescription,
					tags: editTags
						.split(',')
						.map((t) => t.trim())
						.filter(Boolean),
					categoryId: editCategory,
					privacy: privacyToSend,
					scheduled_time_utc: scheduledUtc,
					containsSyntheticMedia: editAiDisclosure
				})
			});
			const data = await res.json();
			uploadResult = data;
			if (data.ok && project) {
				project = {
					...project,
					status: scheduledUtc ? 'scheduled' : 'published',
					upload: {
						...(project.upload || {}),
						youtube_id: data.youtubeId,
						categoryId: editCategory,
						privacy: privacyToSend,
						scheduled_time_utc: scheduledUtc
					}
				};
				studio.load(true);
			}
		} catch (err) {
			uploadResult = { ok: false, error: err instanceof Error ? err.message : 'Upload request failed.' };
		} finally {
			uploading = false;
		}
	}

	async function handleSyncVideo() {
		if (!channelId || !projectId) return;
		syncingVideo = true;
		syncVideoMessage = null;
		try {
			const res = await fetch(`/api/projects/${channelId}/${projectId}/sync`, { method: 'POST' });
			const data = await res.json();
			if (data.ok && project) {
				project = {
					...project,
					status: data.status,
					upload: data.upload
				};
				applyFormFromProject(project);
				studio.load(true);
				syncVideoMessage = { ok: true, text: 'Synced title, thumbnail, status, and stats from YouTube.' };
			} else {
				syncVideoMessage = { ok: false, text: data.error || 'Sync failed.' };
			}
		} catch (err) {
			syncVideoMessage = { ok: false, text: err instanceof Error ? err.message : 'Sync request failed.' };
		} finally {
			syncingVideo = false;
		}
	}

	async function handleSetThumbnail() {
		if (!channelId || !projectId) return;
		settingThumb = true;
		thumbMessage = null;
		try {
			const res = await fetch(`/api/projects/${channelId}/${projectId}/thumbnail`, { method: 'POST' });
			const data = await res.json();
			thumbMessage = data.ok
				? { ok: true, text: `Uploaded "${data.thumbFile}" to YouTube.` }
				: { ok: false, text: data.error || 'Thumbnail upload failed.' };
		} catch (err) {
			thumbMessage = { ok: false, text: err instanceof Error ? err.message : 'Thumbnail request failed.' };
		} finally {
			settingThumb = false;
		}
	}

	async function copyScript() {
		if (!project?.content?.script) return;
		try {
			await navigator.clipboard.writeText(project.content.script);
			copiedScript = true;
			setTimeout(() => (copiedScript = false), 1800);
		} catch {}
	}

	function isUrl(value: string): boolean {
		return typeof value === 'string' && (value.startsWith('http://') || value.startsWith('https://'));
	}

	let localThumbFile = $derived(
		(project?.assetFiles || []).find((f) => /-thumb\.(png|jpe?g|webp)$/i.test(f)) || null
	);
	let ytThumbUrl = $derived(
		project?.upload?.youtube_thumbnail_url ||
			(project?.upload?.youtube_id ? `https://i.ytimg.com/vi/${project.upload.youtube_id}/hqdefault.jpg` : null)
	);
	let parsedTags = $derived(
		editTags
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean)
	);
	let titleLength = $derived(editTitle.length);
	let displayTitle = $derived(project?.topic?.title_working || project?.id || 'Video');

	const categoryOptions: SelectOption[] = [
		{ value: '28', label: 'Science & Technology' },
		{ value: '27', label: 'Education' },
		{ value: '24', label: 'Entertainment' },
		{ value: '22', label: 'People & Blogs' },
		{ value: '15', label: 'Pets & Animals' },
		{ value: '20', label: 'Gaming' },
		{ value: '10', label: 'Music' }
	];

	const visibilityOptions: SelectOption[] = [
		{ value: 'private', label: 'Private' },
		{ value: 'unlisted', label: 'Unlisted' },
		{ value: 'public', label: 'Public' },
		{ value: 'schedule', label: 'Schedule' }
	];

	function fileIconKind(file: string): 'image' | 'audio' | 'json' | 'code' | 'other' {
		if (/\.(png|jpe?g|webp|svg)$/i.test(file)) return 'image';
		if (/\.(wav|mp3|m4a)$/i.test(file)) return 'audio';
		if (/\.json$/i.test(file)) return 'json';
		if (/\.(html|js|ts|css|py)$/i.test(file)) return 'code';
		return 'other';
	}
</script>

<svelte:head>
	<title>{project && !project.error ? `${displayTitle} | Jollowframe` : 'Video | Jollowframe'}</title>
</svelte:head>

<ConfirmDialog
	bind:open={confirmReuploadOpen}
	title="Re-upload as a new YouTube video?"
	description="This video already exists on YouTube. Re-uploading creates a separate new upload and leaves the existing video untouched."
	confirmLabel="Re-upload New Copy"
	cancelLabel="Cancel"
	variant="warning"
	onconfirm={performUpload}
/>

<div class="mx-auto flex w-full max-w-[1360px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
	<!-- Breadcrumb (clean trail, no arrows on parent items) -->
	<Breadcrumb
		items={[
			{ label: 'Dashboard', href: '/' },
			{ label: project?.channelName || channelId || 'Channel', href: `/channel/${channelId}` },
			{ label: project?.id || projectId || 'Video' }
		]}
	/>

	{#if loading}
		<div class="flex flex-col gap-6">
			<Skeleton class="h-9 w-96 max-w-full" />
			<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
				<Skeleton class="h-[460px] rounded-xl lg:col-span-4" />
				<Skeleton class="h-[540px] rounded-xl lg:col-span-8" />
			</div>
		</div>
	{:else if !project || project.error}
		<Alert variant="destructive">{project?.error || 'Video not found.'}</Alert>
	{:else}
		<!-- Header -->
		<header class="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-start sm:justify-between">
			<div class="min-w-0">
				<div class="flex flex-wrap items-center gap-2.5">
					<h1 class="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
						{displayTitle}
					</h1>
					<StatusBadge status={project.status} />
				</div>
				<p class="mt-1 font-mono text-xs text-muted-foreground">{project.id}</p>
			</div>

			<div class="flex flex-wrap items-center gap-2 shrink-0">
				{#if project.upload?.youtube_id}
					<Button
						href="https://youtube.com/shorts/{project.upload.youtube_id}"
						target="_blank"
						rel="noreferrer"
						variant="outline"
						size="sm"
					>
						<ExternalLink data-icon="inline-start" aria-hidden="true" />
						View on YouTube
					</Button>
					<Button
						href="https://studio.youtube.com/video/{project.upload.youtube_id}/edit"
						target="_blank"
						rel="noreferrer"
						variant="ghost"
						size="sm"
					>
						YouTube Studio
					</Button>
				{/if}
			</div>
		</header>

		<!-- Main Workbench -->
		<div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
			<!-- Left Rail: Media, Thumbnail, Files -->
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
										onclick={handleSetThumbnail}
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
							<div class="flex items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5" role="tablist" aria-label="Project file folders">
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

			<!-- Right Column: Publishing, Performance, Script -->
			<div class="flex flex-col gap-6 lg:col-span-8">
				<!-- YouTube Performance Strip (only when uploaded) -->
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
								<Button variant="outline" size="sm" onclick={handleSyncVideo} disabled={syncingVideo}>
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

				<!-- Publishing Details Form -->
				<Card.Root>
					<Card.Header class="flex-row flex-wrap items-center justify-between gap-2 pb-4">
						<div>
							<Card.Title>Publishing Details</Card.Title>
							<Card.Description class="mt-0.5 text-xs">
								Metadata sent when uploading or scheduling this Short on YouTube.
							</Card.Description>
						</div>
						{#if ytStatus?.connected}
							<Badge variant="success" class="pr-1">
								<span aria-hidden="true" class="size-1.5 rounded-full bg-success"></span>
								<span>
									Connected{ytStatus.youtubeChannelTitle ? `: ${ytStatus.youtubeChannelTitle}` : ''}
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
						{:else}
							<Button href="/api/youtube/auth?channelId={channelId}" variant="outline" size="sm">
								<Link2 data-icon="inline-start" aria-hidden="true" />
								Connect YouTube
							</Button>
						{/if}
					</Card.Header>

					<Card.Content class="flex flex-col gap-5">
						<div class="flex flex-col gap-1.5">
							<div class="flex items-center justify-between">
								<Label for="yt-title">Title</Label>
								<span
									class={cn(
										'text-xs tabular-nums',
										titleLength > 100 ? 'text-destructive font-medium' : 'text-muted-foreground'
									)}
								>
									{titleLength} / 100
								</span>
							</div>
							<Input
								id="yt-title"
								name="title"
								bind:value={editTitle}
								autocomplete="off"
								aria-invalid={titleLength > 100}
								placeholder="Enter a YouTube Shorts title…"
							/>
							{#if titleLength > 100}
								<p class="text-xs text-destructive">YouTube truncates titles at 100 characters.</p>
							{/if}
						</div>

						<div class="flex flex-col gap-1.5">
							<Label for="yt-desc">Description</Label>
							<Textarea
								id="yt-desc"
								name="description"
								rows={5}
								bind:value={editDescription}
								placeholder="Describe the Short and include relevant hashtags…"
							/>
						</div>

						<div class="flex flex-col gap-1.5">
							<Label for="yt-tags">Tags (comma-separated)</Label>
							<Input
								id="yt-tags"
								name="tags"
								bind:value={editTags}
								autocomplete="off"
								placeholder="science, shorts, ocean…"
							/>
							{#if parsedTags.length > 0}
								<div class="mt-1 flex flex-wrap gap-1.5">
									{#each parsedTags.slice(0, 12) as tag (tag)}
										<Badge variant="muted" class="font-normal">{tag}</Badge>
									{/each}
									{#if parsedTags.length > 12}
										<span class="text-xs text-muted-foreground">+{parsedTags.length - 12} more</span>
									{/if}
								</div>
							{/if}
						</div>

						<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div class="flex flex-col gap-1.5">
								<Label for="yt-category">Category</Label>
								<Select
									id="yt-category"
									name="category"
									ariaLabel="Category"
									bind:value={editCategory}
									options={categoryOptions}
								/>
							</div>
							<div class="flex flex-col gap-1.5">
								<Label for="yt-privacy">Visibility</Label>
								<Select
									id="yt-privacy"
									name="visibility"
									ariaLabel="Visibility"
									bind:value={editVisibility}
									options={visibilityOptions}
								/>
							</div>
						</div>

						{#if editVisibility === 'schedule'}
							<div class="flex flex-col gap-1.5 sm:max-w-xs">
								<Label for="yt-schedule">Publish Date & Time (Local)</Label>
								<DateTimePicker id="yt-schedule" bind:value={editSchedule} />
							</div>
						{/if}

						<label class="flex cursor-pointer items-center gap-2.5 text-sm text-foreground">
							<Checkbox bind:checked={editAiDisclosure} />
							<span>Disclose altered or synthetic media (AI use) · Language: English</span>
						</label>

						{#if uploadResult}
							{#if uploadResult.ok}
								<Alert variant="success">
									<div class="flex flex-col gap-1">
										<p class="font-medium">
											Uploaded to YouTube. Video ID: <span class="font-mono">{uploadResult.youtubeId}</span>
										</p>
										{#if uploadResult.thumbnailSet}
											<p class="text-xs opacity-90">Custom thumbnail uploaded.</p>
										{:else if uploadResult.thumbnailError}
											<p class="text-xs opacity-90">Thumbnail could not be set: {uploadResult.thumbnailError}</p>
										{/if}
									</div>
								</Alert>
							{:else}
								<Alert variant="destructive">{uploadResult.error}</Alert>
							{/if}
						{/if}
					</Card.Content>

					<Card.Footer class="flex-wrap justify-between gap-3">
						<div class="flex flex-wrap items-center gap-2">
							{#if !ytStatus?.connected}
								<Button href="/api/youtube/auth?channelId={channelId}" variant="default" size="sm">
									<Link2 data-icon="inline-start" aria-hidden="true" />
									Connect YouTube to Upload
								</Button>
							{:else if !project.hasVideo}
								<Button disabled size="sm">Render MP4 first</Button>
							{:else if !project.upload?.youtube_id}
								<Button variant="default" size="sm" onclick={performUpload} disabled={uploading}>
									{#if uploading}
										<Spinner class="size-3.5" />
										Uploading…
									{:else}
										<Upload data-icon="inline-start" aria-hidden="true" />
										{editVisibility === 'schedule' ? 'Schedule on YouTube' : 'Upload to YouTube'}
									{/if}
								</Button>
							{:else}
								<Badge variant="success">Published ID: {project.upload.youtube_id}</Badge>
							{/if}
						</div>

						{#if project.upload?.youtube_id && ytStatus?.connected && project.hasVideo}
							<Button
								variant="ghost"
								size="sm"
								onclick={() => (confirmReuploadOpen = true)}
								disabled={uploading}
							>
								Re-upload New Copy
							</Button>
						{/if}
					</Card.Footer>
				</Card.Root>

				<!-- Script & Sources -->
				<Card.Root>
					<Card.Header class="flex-row items-center justify-between gap-2 pb-3">
						<Card.Title>Script & Sources</Card.Title>
						{#if project.content?.script}
							<Button variant="ghost" size="sm" onclick={copyScript}>
								{#if copiedScript}
									<Check data-icon="inline-start" aria-hidden="true" />
									Copied
								{:else}
									<Copy data-icon="inline-start" aria-hidden="true" />
									Copy Script
								{/if}
							</Button>
						{/if}
					</Card.Header>
					<Card.Content class="flex flex-col gap-5">
						<div>
							<p class="text-xs font-medium text-muted-foreground">Subject</p>
							<p class="mt-1 text-sm text-foreground">{project.topic?.subject || 'Not specified'}</p>
						</div>

						<div>
							<p class="text-xs font-medium text-muted-foreground">Narration Script</p>
							{#if project.content?.script}
								<p class="mt-1.5 max-w-[70ch] rounded-lg border border-border/70 bg-muted/40 p-4 text-sm leading-relaxed text-foreground">
									{project.content.script}
								</p>
							{:else}
								<p class="mt-1 text-sm text-muted-foreground">No script recorded in video.json.</p>
							{/if}
						</div>

						<div>
							<p class="text-xs font-medium text-muted-foreground">Verified Sources</p>
							{#if project.topic?.verified_sources?.length}
								<ul class="mt-1.5 flex flex-col gap-1 text-sm">
									{#each project.topic.verified_sources as source (source)}
										<li>
											{#if isUrl(source)}
												<a
													href={source}
													target="_blank"
													rel="noreferrer"
													class="text-primary underline-soft hover:underline"
												>
													{source}
												</a>
											{:else}
												<span class="text-foreground">{source}</span>
											{/if}
										</li>
									{/each}
								</ul>
							{:else}
								<p class="mt-1 text-sm text-muted-foreground">None listed.</p>
							{/if}
						</div>
					</Card.Content>
				</Card.Root>
			</div>
		</div>
	{/if}
</div>
