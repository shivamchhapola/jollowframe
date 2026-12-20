<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import { useStudio } from '$lib/studio.svelte';
	import { Alert } from '$lib/components/ui/alert';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { ConfirmDialog } from '$lib/components/ui/dialog';
	import ProjectMediaRail from '$lib/components/project/ProjectMediaRail.svelte';
	import YouTubePerformanceCard from '$lib/components/project/YouTubePerformanceCard.svelte';
	import PublishingDetailsCard, { type UploadResult } from '$lib/components/project/PublishingDetailsCard.svelte';
	import { describeStageAutoModel, type GatewayModelStage } from '$lib/gateway-models';
	import type { SelectOption } from '$lib/components/ui/select';
	import { toLocalDateTimeInput } from '$lib/utils';
	import { isAvBlueprintStale, isNarrationStale } from '$lib/production-utils';
	import type { ProjectDetail, YouTubeStatus } from '$lib/types';
	import type { AiCallRecord, ProductionDocument, VideoStatusPayload } from '$lib/types/production';

	type PublishTargetStep = 'concept' | 'narration' | 'blueprint' | 'audio' | 'video';

	let {
		channelId,
		projectId,
		doc = null,
		gatewayReady = false,
		availableModels = [],
		onStatusChanged,
		onSelectStep
	}: {
		channelId: string;
		projectId: string;
		doc?: ProductionDocument | null;
		gatewayReady?: boolean;
		availableModels?: string[];
		onStatusChanged?: (status: string) => void;
		onSelectStep?: (step: PublishTargetStep) => void;
	} = $props();

	const studio = useStudio();

	let project = $state.raw<ProjectDetail | null>(null);
	let ytStatus = $state.raw<YouTubeStatus | null>(null);
	let videoStatus = $state.raw<VideoStatusPayload | null>(null);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let gateLoaded = $state(false);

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

	// AI publish metadata + thumbnail generators
	let publishModel = $state('auto');
	let thumbModel = $state('auto');
	let publishExtraPrompt = $state('');
	let thumbExtraPrompt = $state('');
	let generatingMetadata = $state(false);
	let generatingThumbnail = $state(false);
	let metadataMessage = $state<{ ok: boolean; text: string } | null>(null);
	let thumbnailMessage = $state<{ ok: boolean; text: string } | null>(null);
	let metadataUsage = $state<AiCallRecord | null>(null);
	let thumbnailUsage = $state<AiCallRecord | null>(null);
	let thumbVersion = $state(0);
	let thumbConcept = $state<{
		headline?: string;
		kicker?: string;
		subline?: string;
		motif?: string;
		highlight?: string;
	} | null>(null);

	function stageOptions(stage: GatewayModelStage, hint: string): SelectOption[] {
		const autoLabel = describeStageAutoModel(stage, availableModels);
		return [
			{ value: 'auto', label: autoLabel, description: hint },
			...availableModels.map((m) => ({ value: m, label: m }))
		];
	}
	let publishModelOptions = $derived(stageOptions('publish', 'Stage default: publish-free combo (low-token metadata JSON)'));
	let thumbModelOptions = $derived(stageOptions('thumbnail', 'Stage default: thumb-free combo (tiny 2-4 word concept JSON)'));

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
		gateLoaded = false;
		Promise.all([
			fetch(`/api/projects/${encodeURIComponent(cId)}/${encodeURIComponent(pId)}`).then((r) => r.json()),
			fetch(`/api/youtube/status/${encodeURIComponent(cId)}`)
				.then((r) => r.json())
				.catch(() => null),
			fetch(`/api/studio/${encodeURIComponent(cId)}/${encodeURIComponent(pId)}/video`)
				.then((r) => (r.ok ? r.json() : null))
				.catch(() => null)
		])
			.then(([data, yt, video]) => {
				if (cancelled) return;
				if (data?.error) {
					loadError = data.error;
				} else {
					project = data;
					ytStatus = yt;
					videoStatus = video?.ok ? video : null;
					gateLoaded = true;
					applyForm(data);
					thumbConcept = data?.thumbnail
						? {
								headline: data.thumbnail.headline,
								kicker: data.thumbnail.kicker,
								subline: data.thumbnail.subline,
								motif: data.thumbnail.motif,
								highlight: data.thumbnail.highlight
							}
						: null;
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

	let gate = $derived.by(() => {
		const items: Array<{
			id: string;
			label: string;
			ok: boolean;
			detail: string;
			step: PublishTargetStep;
		}> = [];
		const narrationStale = doc ? isNarrationStale(doc) : false;
		const blueprintStale = doc ? isAvBlueprintStale(doc) : false;
		const audioLocked = Boolean(doc?.audio?.locked);
		const v = videoStatus;
		items.push({
			id: 'script',
			label: 'Script & AV Blueprint in sync',
			ok: !narrationStale && !blueprintStale,
			detail: narrationStale
				? 'Concept changed since the script was generated.'
				: blueprintStale
					? 'Script changed since the AV Blueprint was built.'
					: 'Script and AV Blueprint are current.',
			step: narrationStale ? 'narration' : 'blueprint'
		});
		items.push({
			id: 'audio',
			label: 'Audio assembled & marked ready',
			ok: Boolean(v?.hasAudio) && audioLocked && !blueprintStale,
			detail: !v?.hasAudio
				? 'Assemble the master timeline in Audio.'
				: !audioLocked
					? 'Click "Mark Audio Ready" in Audio.'
					: 'Audio master is ready.',
			step: 'audio'
		});
		items.push({
			id: 'compose',
			label: 'Composition authored & givemotion check passes',
			ok: Boolean(v?.hasComposition && v?.check?.ok && !v?.stale?.checkVsComposition),
			detail: !v?.hasComposition
				? 'Author the givemotion composition in Video.'
				: !v?.check?.ok
					? 'givemotion check reports errors in Video.'
					: v?.stale?.checkVsComposition
						? 'Composition changed after the last check — re-run Check in Video.'
						: 'givemotion check passes and matches the current composition.',
			step: 'video'
		});
		items.push({
			id: 'approve',
			label: 'All scene stills approved',
			ok: Boolean(v?.scenes?.length && v?.allApproved),
			detail: v?.allApproved
				? 'All scene stills approved.'
				: `${v?.scenes?.filter((s) => !s.approved).length ?? 0} scene(s) still need review in Video.`,
			step: 'video'
		});
		const stale =
			Boolean(v?.stale?.compositionVsTimeline) || Boolean(v?.stale?.renderVsComposition);
		items.push({
			id: 'render',
			label: 'Final MP4 rendered & current',
			ok: Boolean(v?.output?.exists) && !stale,
			detail: !v?.output?.exists
				? 'Render the final MP4 in Video.'
				: stale
					? 'The rendered MP4 is stale because the composition or audio changed — re-render it in Video.'
					: 'MP4 is rendered and up to date.',
			step: 'video'
		});
		items.push({
			id: 'lock',
			label: 'Video marked ready',
			ok: Boolean(v?.videoLocked),
			detail: v?.videoLocked
				? 'Video is locked ready for publishing.'
				: 'Click "Mark Video Ready" in Video.',
			step: 'video'
		});
		return items;
	});
	let gateReady = $derived(gate.length > 0 && gate.every((i) => i.ok));
	let uploadBlockedReason = $derived.by(() => {
		if (!gateLoaded) return 'Checking release readiness…';
		const missing = gate.filter((i) => !i.ok);
		if (missing.length === 0) return null;
		return `${missing.length} release check${missing.length === 1 ? '' : 's'} pending: ${missing[0].detail}`;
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

	async function handleGenerateMetadata(mode: 'ai' | 'local') {
		if (generatingMetadata) return;
		generatingMetadata = true;
		metadataMessage = null;
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/generate-publish-metadata`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						model: publishModel,
						extraPrompt: publishExtraPrompt.trim() || undefined,
						mode
					})
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				metadataMessage = { ok: false, text: data?.error || 'Metadata generation failed.' };
				return;
			}
			editTitle = data.title || editTitle;
			editDescription = data.description || editDescription;
			editTags = (data.tags || []).join(', ');
			if (project) {
				project = {
					...project,
					upload: {
						...(project.upload || {}),
						title: data.title,
						description: data.description,
						tags: data.tags
					}
				};
			}
			metadataUsage =
				mode === 'ai' || data.modelUsed
					? {
							...(data.usage || {}),
							model: data.modelUsed || data.usage?.model,
							action: mode === 'ai' ? 'publish.metadata' : 'publish.metadata.local',
							calls: 1,
							at: new Date().toISOString()
						}
					: null;
			metadataMessage = {
				ok: true,
				text:
					mode === 'ai'
						? `Generated title, description, and ${data.tags?.length || 0} tags via ${data.modelUsed || 'AI combo'} (saved to video.json).`
						: 'Generated a zero-token local draft from the script (saved to video.json).'
			};
		} catch (err) {
			metadataMessage = {
				ok: false,
				text: err instanceof Error ? err.message : 'Metadata generation failed.'
			};
		} finally {
			generatingMetadata = false;
		}
	}

	async function handleGenerateThumbnail(mode: 'ai' | 'local') {
		if (generatingThumbnail) return;
		generatingThumbnail = true;
		thumbnailMessage = null;
		try {
			const res = await fetch(
				`/api/studio/${encodeURIComponent(channelId)}/${encodeURIComponent(projectId)}/generate-thumbnail`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						model: thumbModel,
						extraPrompt: thumbExtraPrompt.trim() || undefined,
						mode
					})
				}
			);
			const data = await res.json();
			if (!res.ok || !data?.ok) {
				thumbnailMessage = { ok: false, text: data?.error || 'Thumbnail generation failed.' };
				return;
			}
			thumbConcept = data.concept || null;
			thumbVersion = Date.now();
			if (project && data.thumbFile) {
				const files = new Set(project.assetFiles || []);
				files.add(data.thumbFile);
				project = {
					...project,
					assetFiles: [...files].sort(),
					thumbnailUrl: `/static/channels/${channelId}/projects/${projectId}/assets/${data.thumbFile}?v=${thumbVersion}`,
					thumbnail: {
						...(project.thumbnail || {}),
						file: data.thumbFile,
						headline: data.concept?.headline,
						kicker: data.concept?.kicker,
						subline: data.concept?.subline,
						motif: data.concept?.motif,
						highlight: data.concept?.highlight,
						generatedAt: new Date().toISOString(),
						modelUsed: data.modelUsed,
						mode
					}
				};
			}
			thumbnailUsage =
				mode === 'ai' || data.modelUsed
					? {
							...(data.usage || {}),
							model: data.modelUsed || data.usage?.model,
							action: mode === 'ai' ? 'publish.thumbnail' : 'publish.thumbnail.local',
							calls: 1,
							at: new Date().toISOString()
						}
					: null;
			thumbnailMessage = {
				ok: true,
				text:
					mode === 'ai'
						? `Rendered "${data.thumbFile}" locally (${data.renderMs ? `${(data.renderMs / 1000).toFixed(1)}s` : 'done'}) · concept via ${data.modelUsed || 'AI combo'}.`
						: `Rendered "${data.thumbFile}" locally with zero tokens.`
			};
		} catch (err) {
			thumbnailMessage = {
				ok: false,
				text: err instanceof Error ? err.message : 'Thumbnail generation failed.'
			};
		} finally {
			generatingThumbnail = false;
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
		<div class="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 class="flex items-center gap-2 text-sm font-semibold">
						Release Gate
						{#if gateReady}
							<Badge variant="success">All checks passed</Badge>
						{:else}
							<Badge variant="warning">Locked</Badge>
						{/if}
					</h2>
					<p class="mt-0.5 text-[11px] text-muted-foreground">
						Upload and scheduling stay locked until every step is complete, approved, and not stale.
					</p>
				</div>
			</div>
			<ul class="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
				{#each gate as item (item.id)}
					<li
						class="flex items-start justify-between gap-2 rounded-lg border border-border/70 bg-background/40 p-2.5"
					>
						<div class="flex min-w-0 items-start gap-2">
							{#if item.ok}
								<Check class="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
							{:else}
								<AlertTriangle class="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
							{/if}
							<div class="min-w-0">
								<p class="text-xs font-medium text-foreground">{item.label}</p>
								<p class="mt-0.5 text-[11px] text-muted-foreground">{item.detail}</p>
							</div>
						</div>
						{#if !item.ok && onSelectStep}
							<Button
								variant="ghost"
								size="sm"
								class="h-7 shrink-0 px-2 text-[11px]"
								onclick={() => onSelectStep?.(item.step)}
							>
								Open
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		</div>

		<div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
			<ProjectMediaRail
				{project}
				{channelId}
				{projectId}
				{ytStatus}
				{settingThumb}
				{thumbMessage}
				bind:playingPreview
				bind:thumbModel
				{thumbModelOptions}
				{gatewayReady}
				bind:thumbExtraPrompt
				{generatingThumbnail}
				{thumbnailMessage}
				{thumbnailUsage}
				{thumbConcept}
				{thumbVersion}
				onGenerateThumbnail={handleGenerateThumbnail}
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
					bind:publishModel
					{publishModelOptions}
					{gatewayReady}
					bind:publishExtraPrompt
					{generatingMetadata}
					{metadataMessage}
					{metadataUsage}
					{uploading}
					{uploadResult}
					{uploadBlockedReason}
					onGenerateMetadata={handleGenerateMetadata}
					onUpload={performUpload}
					onRequestReupload={() => (confirmReuploadOpen = true)}
				/>
			</div>
		</div>
	</div>
{/if}
