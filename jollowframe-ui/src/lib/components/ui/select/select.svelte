<script lang="ts" module>
	export interface SelectOption {
		value: string;
		label: string;
		description?: string;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Check from '@lucide/svelte/icons/check';
	import { placeFloating } from '$lib/components/ui/position';
	import { cn } from '$lib/utils';

	let {
		value = $bindable(''),
		options = [],
		placeholder = 'Select…',
		id = undefined,
		name = undefined,
		disabled = false,
		size = 'default',
		align = 'start',
		class: className = undefined,
		ariaLabel = undefined,
		onchange = undefined
	}: {
		value?: string;
		options: SelectOption[];
		placeholder?: string;
		id?: string;
		name?: string;
		disabled?: boolean;
		size?: 'default' | 'sm';
		align?: 'start' | 'end';
		class?: string;
		ariaLabel?: string;
		onchange?: (value: string) => void;
	} = $props();

	let open = $state(false);
	let activeIndex = $state(-1);
	let triggerEl: HTMLButtonElement | undefined = $state();
	let panelEl: HTMLDivElement | undefined = $state();
	let panelStyle = $state('');

	let selectedOption = $derived(options.find((opt) => opt.value === value) ?? null);
	let listboxId = $derived(id ? `${id}-listbox` : undefined);

	function updatePosition() {
		if (!triggerEl || !open) return;
		const rect = triggerEl.getBoundingClientRect();
		const estHeight = Math.min(300, Math.max(48, options.length * 36 + 10));
		const panelWidth = panelEl?.offsetWidth || rect.width;
		const pos = placeFloating(rect, panelWidth, estHeight, {
			align,
			matchTriggerWidth: true
		});
		panelStyle = `top:${pos.top}px;left:${pos.left}px;min-width:${pos.minWidth ?? rect.width}px;max-height:${pos.maxHeight}px;`;
	}

	async function openMenu() {
		if (disabled) return;
		open = true;
		const currentIdx = options.findIndex((o) => o.value === value && !o.disabled);
		activeIndex = currentIdx >= 0 ? currentIdx : options.findIndex((o) => !o.disabled);
		await tick();
		updatePosition();
		panelEl?.focus({ preventScroll: true });
	}

	function closeMenu(returnFocus = false) {
		open = false;
		activeIndex = -1;
		if (returnFocus) triggerEl?.focus();
	}

	function selectOption(opt: SelectOption) {
		if (opt.disabled) return;
		value = opt.value;
		onchange?.(opt.value);
		closeMenu(true);
	}

	function moveActive(step: number) {
		if (options.length === 0) return;
		let idx = activeIndex;
		for (let i = 0; i < options.length; i++) {
			idx = (idx + step + options.length) % options.length;
			if (!options[idx].disabled) {
				activeIndex = idx;
				break;
			}
		}
	}

	function handleTriggerKeydown(e: KeyboardEvent) {
		if (disabled) return;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			openMenu();
		}
	}

	function handleListKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			closeMenu(true);
		} else if (e.key === 'ArrowDown') {
			e.preventDefault();
			moveActive(1);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			moveActive(-1);
		} else if (e.key === 'Home') {
			e.preventDefault();
			activeIndex = options.findIndex((o) => !o.disabled);
		} else if (e.key === 'End') {
			e.preventDefault();
			for (let i = options.length - 1; i >= 0; i--) {
				if (!options[i].disabled) {
					activeIndex = i;
					break;
				}
			}
		} else if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			const opt = options[activeIndex];
			if (opt) selectOption(opt);
		} else if (e.key === 'Tab') {
			closeMenu(false);
		}
	}

	function handleWindowPointerDown(e: PointerEvent) {
		if (!open) return;
		const target = e.target as Node;
		if (triggerEl?.contains(target) || panelEl?.contains(target)) return;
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

{#if name}
	<input type="hidden" {name} {value} />
{/if}

<button
	bind:this={triggerEl}
	{id}
	type="button"
	role="combobox"
	aria-label={ariaLabel}
	aria-haspopup="listbox"
	aria-expanded={open}
	aria-controls={listboxId}
	{disabled}
	onclick={() => (open ? closeMenu(false) : openMenu())}
	onkeydown={handleTriggerKeydown}
	class={cn(
		'flex w-full items-center justify-between gap-2 rounded-md border border-input bg-background text-left text-foreground transition-[border-color,background-color,box-shadow] duration-150 hover:border-muted-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
		size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm',
		open && 'border-ring ring-2 ring-ring/30',
		className
	)}
>
	<span class={cn('min-w-0 truncate', !selectedOption && 'text-muted-foreground')}>
		{selectedOption ? selectedOption.label : placeholder}
	</span>
	<ChevronDown
		aria-hidden="true"
		class={cn(
			'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
			open && 'rotate-180 text-foreground'
		)}
	/>
</button>

{#if open}
	<div
		bind:this={panelEl}
		id={listboxId}
		role="listbox"
		tabindex="-1"
		aria-label={ariaLabel}
		style={panelStyle}
		onkeydown={handleListKeydown}
		class="fixed z-50 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl outline-none overscroll-contain"
	>
		{#each options as opt, i (opt.value)}
			{@const isSelected = opt.value === value}
			{@const isActive = i === activeIndex}
			<button
				type="button"
				role="option"
				aria-selected={isSelected}
				disabled={opt.disabled}
				onpointerenter={() => {
					if (!opt.disabled) activeIndex = i;
				}}
				onclick={() => selectOption(opt)}
				class={cn(
					'flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm transition-colors disabled:pointer-events-none disabled:opacity-45',
					isActive ? 'bg-secondary text-foreground' : 'text-popover-foreground',
					isSelected && 'font-medium'
				)}
			>
				<span class="min-w-0 flex-1">
					<span class="block truncate">{opt.label}</span>
					{#if opt.description}
						<span class="block truncate text-xs font-normal text-muted-foreground">
							{opt.description}
						</span>
					{/if}
				</span>
				{#if isSelected}
					<Check aria-hidden="true" class="size-4 shrink-0 text-primary" />
				{/if}
			</button>
		{/each}
	</div>
{/if}
