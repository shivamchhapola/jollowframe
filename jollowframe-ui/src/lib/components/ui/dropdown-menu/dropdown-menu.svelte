<script lang="ts" module>
	import type { Component } from 'svelte';

	export type DropdownMenuItem =
		| {
				type?: 'item';
				id: string;
				label: string;
				description?: string;
				icon?: Component<{ class?: string }>;
				disabled?: boolean;
				destructive?: boolean;
				onselect: () => void;
		  }
		| {
				type: 'separator';
				id: string;
		  };
</script>

<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button, type ButtonSize, type ButtonVariant } from '$lib/components/ui/button';
	import { placeFloating } from '$lib/components/ui/position';
	import { cn } from '$lib/utils';

	let {
		label = 'Actions',
		items = [],
		variant = 'outline',
		size = 'sm',
		align = 'end',
		disabled = false,
		class: className = undefined,
		icon
	}: {
		label?: string;
		items: DropdownMenuItem[];
		variant?: ButtonVariant;
		size?: ButtonSize;
		align?: 'start' | 'end';
		disabled?: boolean;
		class?: string;
		icon?: Snippet;
	} = $props();

	let open = $state(false);
	let activeIndex = $state(-1);
	let triggerWrap: HTMLSpanElement | undefined = $state();
	let panelEl: HTMLDivElement | undefined = $state();
	let panelStyle = $state('');

	let actionableIndices = $derived(
		items
			.map((item, idx) => (item.type !== 'separator' && !item.disabled ? idx : -1))
			.filter((idx) => idx >= 0)
	);

	function updatePosition() {
		if (!triggerWrap || !open) return;
		const rect = triggerWrap.getBoundingClientRect();
		const width = panelEl?.offsetWidth || 224;
		const height = panelEl?.offsetHeight || Math.max(56, items.length * 40 + 12);
		const pos = placeFloating(rect, width, height, { align });
		panelStyle = `top:${pos.top}px;left:${pos.left}px;max-height:${pos.maxHeight}px;`;
	}

	async function openMenu() {
		if (disabled) return;
		open = true;
		activeIndex = actionableIndices[0] ?? -1;
		await tick();
		updatePosition();
		panelEl?.focus({ preventScroll: true });
	}

	function closeMenu(returnFocus = false) {
		open = false;
		activeIndex = -1;
		if (returnFocus) {
			const btn = triggerWrap?.querySelector('button');
			btn?.focus();
		}
	}

	function triggerItem(item: Extract<DropdownMenuItem, { onselect: () => void }>) {
		if (item.disabled) return;
		closeMenu(false);
		item.onselect();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			closeMenu(true);
		} else if (e.key === 'ArrowDown' && actionableIndices.length > 0) {
			e.preventDefault();
			const pos = actionableIndices.indexOf(activeIndex);
			activeIndex = actionableIndices[(pos + 1) % actionableIndices.length];
		} else if (e.key === 'ArrowUp' && actionableIndices.length > 0) {
			e.preventDefault();
			const pos = actionableIndices.indexOf(activeIndex);
			activeIndex =
				actionableIndices[(pos - 1 + actionableIndices.length) % actionableIndices.length];
		} else if (e.key === 'Enter' || e.key === ' ') {
			const item = items[activeIndex];
			if (item && item.type !== 'separator' && !item.disabled) {
				e.preventDefault();
				triggerItem(item);
			}
		} else if (e.key === 'Tab') {
			closeMenu(false);
		}
	}

	function handleWindowPointerDown(e: PointerEvent) {
		if (!open) return;
		const target = e.target as Node;
		if (triggerWrap?.contains(target) || panelEl?.contains(target)) return;
		closeMenu(false);
	}

	function handleScrollOrResize() {
		if (open) updatePosition();
	}
</script>

<svelte:window
	onpointerdown={handleWindowPointerDown}
	onresize={handleScrollOrResize}
	onscroll={handleScrollOrResize}
/>

<span bind:this={triggerWrap} class="inline-flex">
	<Button
		{variant}
		{size}
		{disabled}
		aria-haspopup="menu"
		aria-expanded={open}
		onclick={() => (open ? closeMenu(false) : openMenu())}
		class={className}
	>
		{@render icon?.()}
		<span>{label}</span>
		<ChevronDown
			aria-hidden="true"
			class={cn('size-3.5 text-muted-foreground transition-transform duration-150', open && 'rotate-180')}
		/>
	</Button>
</span>

{#if open}
	<div
		bind:this={panelEl}
		role="menu"
		tabindex="-1"
		style={panelStyle}
		onkeydown={handleKeydown}
		class="fixed z-50 min-w-[220px] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl outline-none overscroll-contain"
	>
		{#each items as item, i (item.id)}
			{#if item.type === 'separator'}
				<div role="separator" class="my-1 h-px bg-border"></div>
			{:else}
				{@const ItemIcon = item.icon}
				<button
					type="button"
					role="menuitem"
					disabled={item.disabled}
					onpointerenter={() => {
						if (!item.disabled) activeIndex = i;
					}}
					onclick={() => triggerItem(item)}
					class={cn(
						'flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors disabled:pointer-events-none disabled:opacity-45',
						i === activeIndex && 'bg-secondary',
						item.destructive ? 'text-destructive' : 'text-popover-foreground'
					)}
				>
					{#if ItemIcon}
						<ItemIcon class="mt-0.5 size-4 shrink-0 opacity-80" />
					{/if}
					<span class="min-w-0 flex-1">
						<span class="block font-medium leading-snug">{item.label}</span>
						{#if item.description}
							<span class="mt-0.5 block text-xs font-normal leading-snug text-muted-foreground">
								{item.description}
							</span>
						{/if}
					</span>
				</button>
			{/if}
		{/each}
	</div>
{/if}
