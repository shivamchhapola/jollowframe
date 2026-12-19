<script lang="ts">
	import { page } from '$app/stores';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Film from '@lucide/svelte/icons/film';
	import Lightbulb from '@lucide/svelte/icons/lightbulb';
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import Settings from '@lucide/svelte/icons/settings';
	import Sun from '@lucide/svelte/icons/sun';
	import Moon from '@lucide/svelte/icons/moon';
	import X from '@lucide/svelte/icons/x';
	import { Avatar } from '$lib/components/ui/avatar';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { theme } from '$lib/theme.svelte';
	import { cn } from '$lib/utils';
	import type { OverviewChannel } from '$lib/types';

	let {
		loading = true,
		channels = [],
		purgeableCount = 0,
		mobileOpen = $bindable(false)
	}: {
		loading?: boolean;
		channels?: OverviewChannel[];
		purgeableCount?: number;
		mobileOpen?: boolean;
	} = $props();

	let pathname = $derived($page.url.pathname);
	let totalProjects = $derived(channels.reduce((acc, c) => acc + (c.projectCount || 0), 0));

	function closeMobile() {
		mobileOpen = false;
	}

	let navClass = (active: boolean) =>
		cn(
			'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
			active
				? 'bg-sidebar-accent text-sidebar-accent-foreground'
				: 'text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground'
		);
</script>

{#snippet sidebarBody(isMobile: boolean)}
	<div class="flex h-full flex-col bg-sidebar text-sidebar-foreground">
		<!-- Brand Header -->
		<div class="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border px-4">
			<a
				href="/"
				onclick={closeMobile}
				class="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<img
					src="/branding/jollowframe-logo-transparent.png"
					alt=""
					width="26"
					height="26"
					class="size-[26px] shrink-0 object-contain"
				/>
				<span translate="no" class="text-[15px] font-bold tracking-tight text-foreground">
					Jollowframe
				</span>
			</a>
			{#if isMobile}
				<button
					type="button"
					onclick={closeMobile}
					aria-label="Close navigation menu"
					class="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<X aria-hidden="true" class="size-4" />
				</button>
			{/if}
		</div>

		<!-- Navigation -->
		<nav aria-label="Primary navigation" class="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
			<div class="flex flex-col gap-1">
				<p class="px-2.5 pb-1 text-xs font-medium text-muted-foreground">Workspace</p>
				<a
					href="/"
					onclick={closeMobile}
					aria-current={pathname === '/' ? 'page' : undefined}
					class={navClass(pathname === '/')}
				>
					<LayoutDashboard aria-hidden="true" class="size-4 shrink-0" />
					<span class="truncate">Dashboard</span>
				</a>
				<a
					href="/ideas"
					onclick={closeMobile}
					aria-current={pathname === '/ideas' ? 'page' : undefined}
					class={navClass(pathname === '/ideas')}
				>
					<Lightbulb aria-hidden="true" class="size-4 shrink-0" />
					<span class="flex-1 truncate">Ideas</span>
				</a>
				<a
					href="/studio"
					onclick={closeMobile}
					aria-current={pathname.startsWith('/studio') ? 'page' : undefined}
					class={navClass(pathname.startsWith('/studio'))}
				>
					<Clapperboard aria-hidden="true" class="size-4 shrink-0" />
					<span class="flex-1 truncate">Studio</span>
				</a>
				<a
					href="/videos"
					onclick={closeMobile}
					aria-current={pathname === '/videos' ? 'page' : undefined}
					class={navClass(pathname === '/videos')}
				>
					<Film aria-hidden="true" class="size-4 shrink-0" />
					<span class="flex-1 truncate">Videos</span>
					{#if !loading && totalProjects > 0}
						<span class="text-xs tabular-nums text-muted-foreground">{totalProjects}</span>
					{/if}
				</a>
				<a
					href="/storage"
					onclick={closeMobile}
					aria-current={pathname === '/storage' ? 'page' : undefined}
					class={navClass(pathname === '/storage')}
				>
					<HardDrive aria-hidden="true" class="size-4 shrink-0" />
					<span class="flex-1 truncate">Storage</span>
					{#if !loading && purgeableCount > 0}
						<span
							title="{purgeableCount} published video(s) older than 30 days can be cleaned up"
							class="inline-flex min-w-[18px] items-center justify-center rounded-full bg-warning/20 px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums text-warning"
						>
							{purgeableCount}
						</span>
					{/if}
				</a>
				<a
					href="/settings"
					onclick={closeMobile}
					aria-current={pathname === '/settings' ? 'page' : undefined}
					class={navClass(pathname === '/settings')}
				>
					<Settings aria-hidden="true" class="size-4 shrink-0" />
					<span class="flex-1 truncate">Settings</span>
				</a>
			</div>

			<div class="flex flex-col gap-1">
				<p class="px-2.5 pb-1 text-xs font-medium text-muted-foreground">Channels</p>
				{#if loading}
					<div class="flex flex-col gap-2 px-2 py-1">
						<div class="flex items-center gap-2.5">
							<Skeleton class="size-6 rounded-full" />
							<Skeleton class="h-3.5 flex-1" />
						</div>
						<div class="flex items-center gap-2.5">
							<Skeleton class="size-6 rounded-full" />
							<Skeleton class="h-3.5 flex-1" />
						</div>
					</div>
				{:else if channels.length === 0}
					<p class="px-2.5 py-2 text-xs text-muted-foreground">No channels configured yet.</p>
				{:else}
					{#each channels as channel (channel.id)}
						{@const active = pathname.startsWith(`/channel/${channel.id}`)}
						<a
							href="/channel/{channel.id}"
							onclick={closeMobile}
							aria-current={active ? 'page' : undefined}
							class={cn(navClass(active), 'h-10 gap-2.5')}
						>
							<span class="relative shrink-0">
								<Avatar
									src={channel.avatarUrl}
									alt=""
									fallback={channel.name}
									size="xs"
								/>
								{#if channel.youtubeConnected}
									<span
										aria-hidden="true"
										title="YouTube connected"
										class="absolute -bottom-0.5 -right-0.5 size-2 rounded-full bg-success ring-2 ring-sidebar"
									></span>
								{/if}
							</span>
							<span class="min-w-0 flex-1 truncate">{channel.name}</span>
							<span class="text-xs tabular-nums text-muted-foreground">{channel.projectCount}</span>
						</a>
					{/each}
				{/if}
			</div>
		</nav>

		<!-- Footer Controls -->
		<div class="shrink-0 border-t border-sidebar-border p-3">
			<button
				type="button"
				onclick={() => theme.toggle()}
				class="flex h-9 w-full items-center justify-between rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span class="inline-flex items-center gap-2">
					{#if theme.current === 'dark'}
						<Sun aria-hidden="true" class="size-4" />
						<span>Switch to light mode</span>
					{:else}
						<Moon aria-hidden="true" class="size-4" />
						<span>Switch to dark mode</span>
					{/if}
				</span>
			</button>
		</div>
	</div>
{/snippet}

<!-- Desktop fixed rail -->
<aside class="hidden w-[276px] shrink-0 border-r border-sidebar-border lg:sticky lg:top-0 lg:block lg:h-screen">
	{@render sidebarBody(false)}
</aside>

<!-- Mobile drawer -->
{#if mobileOpen}
	<div class="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
		<button
			type="button"
			onclick={closeMobile}
			aria-label="Close navigation overlay"
			class="absolute inset-0 bg-black/55 backdrop-blur-[1px]"
		></button>
		<aside class="relative h-full w-[272px] max-w-[85vw] border-r border-sidebar-border shadow-xl overscroll-contain">
			{@render sidebarBody(true)}
		</aside>
	</div>
{/if}
