<script lang="ts">
	import { onDestroy } from 'svelte';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import type { ProjectDetail } from '$lib/types';

	let { project }: { project: ProjectDetail } = $props();

	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	function isUrl(value: string): boolean {
		return typeof value === 'string' && (value.startsWith('http://') || value.startsWith('https://'));
	}

	async function copyScript() {
		if (!project.content?.script) return;
		try {
			await navigator.clipboard.writeText(project.content.script);
			copied = true;
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => (copied = false), 1800);
		} catch {}
	}

	onDestroy(() => {
		if (copyTimer) clearTimeout(copyTimer);
	});
</script>

<Card.Root>
	<Card.Header class="flex-row items-center justify-between gap-2 pb-3">
		<Card.Title>Script & Sources</Card.Title>
		{#if project.content?.script}
			<Button variant="ghost" size="sm" onclick={copyScript}>
				{#if copied}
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
