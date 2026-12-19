<script lang="ts">
	import { page } from '$app/stores';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import { useStudio } from '$lib/studio.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Breadcrumb } from '$lib/components/ui/breadcrumb';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { StatusBadge } from '$lib/components/ui/status-badge';
	import { ConfirmDialog } from '$lib/components/ui/dialog';
	import ProjectMediaRail from '$lib/components/project/ProjectMediaRail.svelte';
	import YouTubePerformanceCard from '$lib/components/project/YouTubePerformanceCard.svelte';
	import PublishingDetailsCard, { type UploadResult } from '$lib/components/project/PublishingDetailsCard.svelte';
	import ScriptSourcesCard from '$lib/components/project/ScriptSourcesCard.svelte';
	import { toLocalDateTimeInput } from '$lib/utils';
	import type { ProjectDetail, YouTubeStatus } from '$lib/types';

	const studio = useStudio();

	let channelId = $derived($page.params.id || '');
	let projectId = $derived($page.params.projectId || '');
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
	let confirmReuploadOpen = $state(false);
	let showEmbed = $state(false);
	let playingPreview = $state(false);

	let thumbMessage = $state<{ ok: boolean; text: string } | null>(null);
	let syncVideoMessage = $state<{ ok: boolean; text: string } | null>(null);
	let uploadResult = $state<UploadResult | null>(null);

	function applyFormFromProject(data: ProjectDetail) {
		editTitle = data?.upload?.title || data?.topic?.title_working || '';
		editDescription = data?.upload?.description || '';
		editTags = (data?.upload?.tags || []).join(', ');
		editCategory = data?.upload?.categoryId || '28';
		editAiDisclosure = true;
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
					tags: editTags.split(',').map((t) => t.trim()).filter(Boolean),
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
				project = { ...project, status: data.status, upload: data.upload };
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

	let displayTitle = $derived(project?.topic?.title_working || project?.id || 'Video');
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

			<div class="flex shrink-0 flex-wrap items-center gap-2">
				<Button
					href="/studio/{channelId}/{projectId}"
					variant="secondary"
					size="sm"
				>
					<Clapperboard data-icon="inline-start" aria-hidden="true" />
					Open in Studio
				</Button>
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

		<div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
			<ProjectMediaRail
				{project}
				{channelId}
				{projectId}
				{ytStatus}
				{settingThumb}
				{thumbMessage}
				bind:playingPreview
				onSetThumbnail={handleSetThumbnail}
			/>

			<div class="flex flex-col gap-6 lg:col-span-8">
				<YouTubePerformanceCard
					{project}
					{ytStatus}
					{syncingVideo}
					{syncVideoMessage}
					bind:showEmbed
					onSyncVideo={handleSyncVideo}
				/>

				<PublishingDetailsCard
					{project}
					{channelId}
					{ytStatus}
					bind:editTitle
					bind:editDescription
					bind:editTags
					bind:editVisibility
					bind:editCategory
					bind:editSchedule
					bind:editAiDisclosure
					{uploading}
					{uploadResult}
					onUpload={performUpload}
					onRequestReupload={() => (confirmReuploadOpen = true)}
				/>

				<ScriptSourcesCard {project} />
			</div>
		</div>
	{/if}
</div>
