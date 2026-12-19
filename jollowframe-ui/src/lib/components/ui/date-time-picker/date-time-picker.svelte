<script lang="ts">
	import { tick } from 'svelte';
	import Calendar from '@lucide/svelte/icons/calendar';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import X from '@lucide/svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { Select, type SelectOption } from '$lib/components/ui/select';
	import { placeFloating } from '$lib/components/ui/position';
	import { cn } from '$lib/utils';

	/**
	 * Custom DateTimePicker storing/emitting local "YYYY-MM-DDTHH:mm" strings.
	 */
	let {
		value = $bindable(''),
		id = undefined,
		disabled = false,
		placeholder = 'Select date & time…',
		class: className = undefined
	}: {
		value?: string;
		id?: string;
		disabled?: boolean;
		placeholder?: string;
		class?: string;
	} = $props();

	let open = $state(false);
	let triggerEl: HTMLButtonElement | undefined = $state();
	let panelEl: HTMLDivElement | undefined = $state();
	let panelStyle = $state('');

	let viewYear = $state(new Date().getFullYear());
	let viewMonth = $state(new Date().getMonth());
	let selectedDay = $state<{ year: number; month: number; day: number } | null>(null);
	let hour12 = $state('12');
	let minute = $state('00');
	let meridiem = $state<'AM' | 'PM'>('PM');

	const weekdayLabels = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
	const monthFormatter = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
	const displayFormatter = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});

	const hourOptions: SelectOption[] = Array.from({ length: 12 }, (_, i) => {
		const h = String(i + 1);
		return { value: h, label: h.padStart(2, '0') };
	});

	const minuteOptions: SelectOption[] = Array.from({ length: 12 }, (_, i) => {
		const m = String(i * 5).padStart(2, '0');
		return { value: m, label: m };
	});

	function parseValue(str: string) {
		const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(str || '');
		if (!match) return null;
		const year = Number(match[1]);
		const month = Number(match[2]) - 1;
		const day = Number(match[3]);
		const h24 = Number(match[4]);
		const min = Number(match[5]);
		return { year, month, day, h24, min };
	}

	function emitFromParts(
		dayObj: { year: number; month: number; day: number } | null,
		h12Str: string,
		minStr: string,
		mer: 'AM' | 'PM'
	) {
		if (!dayObj) {
			value = '';
			return;
		}
		let h24 = Number(h12Str) % 12;
		if (mer === 'PM') h24 += 12;
		const yyyy = String(dayObj.year).padStart(4, '0');
		const mm = String(dayObj.month + 1).padStart(2, '0');
		const dd = String(dayObj.day).padStart(2, '0');
		const hh = String(h24).padStart(2, '0');
		const mi = String(Number(minStr)).padStart(2, '0');
		value = `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
	}

	function syncInternalFromValue() {
		const parsed = parseValue(value);
		if (parsed) {
			selectedDay = { year: parsed.year, month: parsed.month, day: parsed.day };
			viewYear = parsed.year;
			viewMonth = parsed.month;
			meridiem = parsed.h24 >= 12 ? 'PM' : 'AM';
			const h12 = parsed.h24 % 12 || 12;
			hour12 = String(h12);
			minute = String(Math.min(55, Math.round(parsed.min / 5) * 5)).padStart(2, '0');
		} else {
			const now = new Date();
			selectedDay = null;
			viewYear = now.getFullYear();
			viewMonth = now.getMonth();
			meridiem = now.getHours() >= 12 ? 'PM' : 'AM';
			hour12 = String(now.getHours() % 12 || 12);
			minute = '00';
		}
	}

	let formattedDisplay = $derived.by(() => {
		const p = parseValue(value);
		if (!p) return '';
		const d = new Date(p.year, p.month, p.day, p.h24, p.min);
		return Number.isNaN(d.getTime()) ? '' : displayFormatter.format(d);
	});

	let calendarCells = $derived.by(() => {
		const firstDay = new Date(viewYear, viewMonth, 1).getDay();
		const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
		const cells: Array<{ day: number | null; isToday: boolean; isSelected: boolean }> = [];
		const today = new Date();
		for (let i = 0; i < firstDay; i++) {
			cells.push({ day: null, isToday: false, isSelected: false });
		}
		for (let d = 1; d <= daysInMonth; d++) {
			const isToday =
				d === today.getDate() && viewMonth === today.getMonth() && viewYear === today.getFullYear();
			const isSelected = Boolean(
				selectedDay &&
					selectedDay.day === d &&
					selectedDay.month === viewMonth &&
					selectedDay.year === viewYear
			);
			cells.push({ day: d, isToday, isSelected });
		}
		return cells;
	});

	function updatePosition() {
		if (!triggerEl || !open) return;
		const rect = triggerEl.getBoundingClientRect();
		const width = 304;
		const height = panelEl?.offsetHeight || 370;
		const pos = placeFloating(rect, width, height, { align: 'start' });
		panelStyle = `top:${pos.top}px;left:${pos.left}px;width:${width}px;`;
	}

	async function openPicker() {
		if (disabled) return;
		syncInternalFromValue();
		open = true;
		await tick();
		updatePosition();
	}

	function closePicker() {
		open = false;
	}

	function prevMonth() {
		if (viewMonth === 0) {
			viewMonth = 11;
			viewYear -= 1;
		} else {
			viewMonth -= 1;
		}
	}

	function nextMonth() {
		if (viewMonth === 11) {
			viewMonth = 0;
			viewYear += 1;
		} else {
			viewMonth += 1;
		}
	}

	function pickDay(day: number) {
		selectedDay = { year: viewYear, month: viewMonth, day };
		emitFromParts(selectedDay, hour12, minute, meridiem);
	}

	function pickToday() {
		const now = new Date();
		viewYear = now.getFullYear();
		viewMonth = now.getMonth();
		selectedDay = { year: viewYear, month: viewMonth, day: now.getDate() };
		emitFromParts(selectedDay, hour12, minute, meridiem);
	}

	function handleWindowPointerDown(e: PointerEvent) {
		if (!open) return;
		const target = e.target as Element;
		if (triggerEl?.contains(target) || panelEl?.contains(target)) return;
		// Keep open when interacting with nested custom Select listbox portals
		if (target.closest?.('[role="listbox"]')) return;
		closePicker();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			e.preventDefault();
			closePicker();
			triggerEl?.focus();
		}
	}
</script>

<svelte:window
	onpointerdown={handleWindowPointerDown}
	onkeydown={handleKeydown}
	onresize={() => open && updatePosition()}
	onscroll={() => open && updatePosition()}
/>

<button
	bind:this={triggerEl}
	{id}
	type="button"
	{disabled}
	aria-haspopup="dialog"
	aria-expanded={open}
	onclick={() => (open ? closePicker() : openPicker())}
	class={cn(
		'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm transition-[border-color,box-shadow] hover:border-muted-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
		open && 'border-ring ring-2 ring-ring/30',
		className
	)}
>
	<span class={cn('flex min-w-0 items-center gap-2 truncate tabular-nums', !formattedDisplay && 'text-muted-foreground')}>
		<Calendar aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
		<span class="truncate">{formattedDisplay || placeholder}</span>
	</span>
	{#if formattedDisplay && !disabled}
		<span
			role="button"
			tabindex="0"
			aria-label="Clear scheduled date and time"
			onclick={(e) => {
				e.stopPropagation();
				value = '';
				selectedDay = null;
			}}
			onkeydown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					e.stopPropagation();
					value = '';
					selectedDay = null;
				}
			}}
			class="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
		>
			<X aria-hidden="true" class="size-3.5" />
		</span>
	{/if}
</button>

{#if open}
	<div
		bind:this={panelEl}
		role="dialog"
		aria-label="Choose publish date and time"
		style={panelStyle}
		class="fixed z-50 rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-xl"
	>
		<!-- Month header -->
		<div class="mb-3 flex items-center justify-between">
			<Button variant="ghost" size="icon-sm" onclick={prevMonth} aria-label="Previous month">
				<ChevronLeft aria-hidden="true" />
			</Button>
			<span class="text-sm font-semibold">
				{monthFormatter.format(new Date(viewYear, viewMonth, 1))}
			</span>
			<Button variant="ghost" size="icon-sm" onclick={nextMonth} aria-label="Next month">
				<ChevronRight aria-hidden="true" />
			</Button>
		</div>

		<!-- Weekday header -->
		<div class="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground">
			{#each weekdayLabels as wd (wd)}
				<span class="py-1">{wd}</span>
			{/each}
		</div>

		<!-- Day grid -->
		<div class="grid grid-cols-7 gap-0.5">
			{#each calendarCells as cell, idx (idx)}
				{#if cell.day === null}
					<span></span>
				{:else}
					<button
						type="button"
						onclick={() => pickDay(cell.day!)}
						aria-label="{monthFormatter.format(new Date(viewYear, viewMonth, 1))} {cell.day}"
						aria-pressed={cell.isSelected}
						class={cn(
							'flex size-9 items-center justify-center rounded-md text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
							cell.isSelected
								? 'bg-primary text-primary-foreground font-semibold'
								: cell.isToday
									? 'border border-primary/50 text-foreground hover:bg-muted'
									: 'text-popover-foreground hover:bg-muted'
						)}
					>
						{cell.day}
					</button>
				{/if}
			{/each}
		</div>

		<!-- Time row -->
		<div class="mt-3 flex items-center gap-2 border-t border-border pt-3">
			<span class="text-xs font-medium text-muted-foreground">Time</span>
			<div class="w-16">
				<Select
					size="sm"
					ariaLabel="Hour"
					bind:value={hour12}
					options={hourOptions}
					onchange={(v) => emitFromParts(selectedDay, v, minute, meridiem)}
				/>
			</div>
			<span class="text-muted-foreground">:</span>
			<div class="w-16">
				<Select
					size="sm"
					ariaLabel="Minute"
					bind:value={minute}
					options={minuteOptions}
					onchange={(v) => emitFromParts(selectedDay, hour12, v, meridiem)}
				/>
			</div>
			<div class="ml-auto flex items-center rounded-md border border-input bg-background p-0.5" role="group" aria-label="AM or PM">
				{#each ['AM', 'PM'] as period (period)}
					<button
						type="button"
						aria-pressed={meridiem === period}
						onclick={() => {
							meridiem = period as 'AM' | 'PM';
							emitFromParts(selectedDay, hour12, minute, meridiem);
						}}
						class={cn(
							'h-7 rounded px-2 text-xs font-medium transition-colors',
							meridiem === period
								? 'bg-secondary text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{period}
					</button>
				{/each}
			</div>
		</div>

		<!-- Footer -->
		<div class="mt-3 flex items-center justify-between border-t border-border pt-2.5">
			<Button variant="ghost" size="sm" onclick={pickToday}>Today</Button>
			<div class="flex items-center gap-1.5">
				<Button
					variant="ghost"
					size="sm"
					onclick={() => {
						value = '';
						selectedDay = null;
					}}
				>
					Clear
				</Button>
				<Button variant="default" size="sm" onclick={closePicker}>Done</Button>
			</div>
		</div>
	</div>
{/if}
