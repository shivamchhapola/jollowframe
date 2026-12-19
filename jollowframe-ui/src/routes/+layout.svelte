<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import Menu from '@lucide/svelte/icons/menu';
	import { Sidebar } from '$lib/components';
	import { createStudioContext } from '$lib/studio.svelte';
	import { theme } from '$lib/theme.svelte';

	let { children } = $props();

	const studio = createStudioContext();
	let mobileOpen = $state(false);

	onMount(() => {
		theme.init();
		studio.load();
	});

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && mobileOpen) {
			mobileOpen = false;
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="flex min-h-screen w-full bg-background text-foreground">
	<Sidebar
		loading={studio.loading}
		channels={studio.channels}
		purgeableCount={studio.purgeableOlderCount}
		bind:mobileOpen
	/>

	<div class="flex min-w-0 flex-1 flex-col">
		<!-- Mobile top bar -->
		<header class="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-sidebar/95 px-4 backdrop-blur-sm lg:hidden">
			<button
				type="button"
				onclick={() => (mobileOpen = true)}
				aria-label="Open navigation menu"
				aria-expanded={mobileOpen}
				class="inline-flex size-9 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<Menu aria-hidden="true" class="size-5" />
			</button>
			<a
				href="/"
				class="flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<img
					src="/branding/jollowframe-logo-transparent.png"
					alt=""
					width="24"
					height="24"
					class="size-6 shrink-0 object-contain"
				/>
				<span translate="no" class="text-sm font-bold tracking-tight">Jollowframe</span>
			</a>
		</header>

		<main id="main-content" class="flex-1 min-w-0">
			{@render children?.()}
		</main>
	</div>
</div>
