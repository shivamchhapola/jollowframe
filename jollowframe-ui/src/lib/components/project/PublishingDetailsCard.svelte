<script lang="ts">
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Upload from '@lucide/svelte/icons/upload';
	import Link2 from '@lucide/svelte/icons/link-2';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { DateTimePicker } from '$lib/components/ui/date-time-picker';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Label } from '$lib/components/ui/label';
	import { Alert } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn } from '$lib/utils';
	import type { ProjectDetail, YouTubeStatus } from '$lib/types';

	export interface UploadResult {
		ok: boolean;
		youtubeId?: string;
		url?: string;
		studioUrl?: string;
		thumbnailSet?: boolean;
		thumbnailError?: string | null;
		error?: string;
	}

	let {
		project,
		channelId,
		ytStatus = null,
		editTitle = $bindable(''),
		editDescription = $bindable(''),
		editTags = $bindable(''),
		editVisibility = $bindable<'private' | 'unlisted' | 'public' | 'schedule'>('private'),
		editCategory = $bindable('28'),
		editSchedule = $bindable(''),
		editAiDisclosure = $bindable(true),
		uploading = false,
		uploadResult = null,
		onUpload,
		onRequestReupload
	}: {
		project: ProjectDetail;
		channelId: string;
		ytStatus: YouTubeStatus | null;
		editTitle?: string;
		editDescription?: string;
		editTags?: string;
		editVisibility?: 'private' | 'unlisted' | 'public' | 'schedule';
		editCategory?: string;
		editSchedule?: string;
		editAiDisclosure?: boolean;
		uploading?: boolean;
		uploadResult?: UploadResult | null;
		onUpload: () => void | Promise<void>;
		onRequestReupload: () => void;
	} = $props();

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

	let titleLength = $derived(editTitle.length);
	let parsedTags = $derived(
		editTags
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean)
	);
</script>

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
						titleLength > 100 ? 'font-medium text-destructive' : 'text-muted-foreground'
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
				<Button variant="default" size="sm" onclick={onUpload} disabled={uploading}>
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
			<Button variant="ghost" size="sm" onclick={onRequestReupload} disabled={uploading}>
				Re-upload New Copy
			</Button>
		{/if}
	</Card.Footer>
</Card.Root>
