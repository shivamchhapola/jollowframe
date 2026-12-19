<script lang="ts">
	import { useStudio } from '$lib/studio.svelte';
	import { Alert } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { ConfirmDialog } from '$lib/components/ui/dialog';
	import ProjectMediaRail from '$lib/components/project/ProjectMediaRail.svelte';
	import YouTubePerformanceCard from '$lib/components/project/YouTubePerformanceCard.svelte';
	import PublishingDetailsCard, { type UploadResult } from '$lib/components/project/PublishingDetailsCard.svelte';
	import { toLocalDateTimeInput } from '$lib/utils';
	import type { ProjectDetail, YouTubeStatus } from '$lib/types';

	let {
		channelId,
		projectId,
		onStatusChanged
	}: {
		channelId: string;
		projectId: string;
		onStatusChanged?: (status: string) => void;
	} = $props();

	const studio = useStudio();

	let project = $state.raw<ProjectDetail | null>(null);
	let ytStatus = $state.raw<YouTubeStatus | null>(null);
	let loading = $state(true);
	let loadError = $state<string | null>(null);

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

	function applyForm(data: ProjectDetail) {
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
		loadError = null;
		Promise.all([
			fetch(`/api/projects/${encodeURIComponent(cId)}/${encodeURIComponent(pId)}`).then((r) => r.json()),
			fetch(`/api/youtube/status/${encodeURIComponent(cId)}`).then((r) => r.json()).catch(() => null)
		])
			.then(([data, yt]) => {
				if (cancelled) return;
				if (data?.error) {
					loadError = data.error;
				} else {
					project = data;
					ytStatus = yt;
					applyForm(data);
				}
				loading = false;
			})
			.catch((err) => {
				if (!cancelled) {
					loadError = err instanceof Error ? err.message : 'Failed to load publish details.';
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
			const res = await fetch(
				`/api/projects/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/upload`,
				{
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
				}
			);
			const data = await res.json();
			uploadResult = data;
			if (data.ok && project) {
				const nextStatus = scheduledUtc ? 'scheduled' : 'published';
				project = {
					...project,
					status: nextStatus,
					upload: {
						...(project.upload || {}),
						youtube_id: data.youtubeId,
						categoryId: editCategory,
						privacy: privacyToSend,
						scheduled_time_utc: scheduledUtc
					}
				};
				onStatusChanged?.(nextStatus);
				studio.load(true);
			}
		} catch (err) {
			uploadResult = { ok: false, error: err instanceof Error ? err.message : 'Upload failed.' };
		} finally {
			uploading = false;
		}
	}

	async function handleSyncVideo() {
		syncingVideo = true;
		syncVideoMessage = null;
		try {
			const res = await fetch(
				`/api/projects/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/sync`,
				{ method: 'POST' }
			);
			const data = await res.json();
			if (data.ok && project) {
				project = { ...project, status: data.status, upload: data.upload };
				applyForm(project);
				onStatusChanged?.(data.status);
				studio.load(true);
				syncVideoMessage = { ok: true, text: 'Synced title, thumbnail, status, and stats from YouTube.' };
			} else {
				syncVideoMessage = { ok: false, text: data.error || 'Sync failed.' };
			}
		} catch (err) {
			syncVideoMessage = { ok: false, text: err instanceof Error ? err.message : 'Sync failed.' };
		} finally {
			syncingVideo = false;
		}
	}

	async function handleSetThumbnail() {
		settingThumb = true;
		thumbMessage = null;
		try {
			const res = await fetch(
				`/api/projects/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/thumbnail`,
				{ method: 'POST' }
			);
			const data = await res.json();
			thumbMessage = data.ok
				? { ok: true, text: `Uploaded "${data.thumbFile}" to YouTube.` }
				: { ok: false, text: data.error || 'Thumbnail upload failed.' };
		} catch (err) {
			thumbMessage = { ok: false, text: err instanceof Error ? err.message : 'Thumbnail upload failed.' };
		} finally {
			settingThumb = false;
		}
	}
</script>

<ConfirmDialog
	bind:open={confirmReuploadOpen}
	title="Re-upload as a new YouTube video?"
	description="This video already exists on YouTube. Re-uploading creates a separate new upload and leaves the existing video untouched."
	confirmLabel="Re-upload New Copy"
	cancelLabel="Cancel"
	variant="warning"
	onconfirm={performUpload}
/>

{#if loading}
	<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
		<Skeleton class="h-[420px] rounded-xl lg:col-span-4" />
		<Skeleton class="h-[460px] rounded-xl lg:col-span-8" />
	</div>
{:else if loadError || !project}
	<Alert variant="destructive">{loadError || 'Could not load publishing details.'}</Alert>
{:else}
	<div class="flex flex-col gap-5">
		{#if !project.hasVideo}
			<Alert variant="info" class="text-xs">
				No rendered MP4 file found yet. You can prepare your YouTube title, description, and tags now, then upload once Audio (Stage 4) and Video (Stage 5) are rendered.
			</Alert>
		{/if}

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
			</div>
		</div>
	</div>
{/if}
