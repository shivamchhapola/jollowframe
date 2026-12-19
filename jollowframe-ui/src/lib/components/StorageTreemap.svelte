<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import * as echarts from 'echarts/core';
	import { TreemapChart } from 'echarts/charts';
	import { TooltipComponent } from 'echarts/components';
	import { CanvasRenderer } from 'echarts/renderers';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Alert } from '$lib/components/ui/alert';
	import { theme } from '$lib/theme.svelte';
	import { cn, formatBytes, formatNumber } from '$lib/utils';

	echarts.use([TreemapChart, TooltipComponent, CanvasRenderer]);

	interface TreeNode {
		name: string;
		path: string;
		value: number;
		count: number;
		kind: 'dir' | 'file';
		tracked?: boolean;
		children?: TreeNode[];
	}

	interface TreeResponse {
		scope: 'git' | 'local';
		totalFiles: number;
		totalBytes: number;
		trackedCount: number;
		trackedBytes: number;
		ignoredCount: number;
		ignoredBytes: number;
		tree: TreeNode;
	}

	let {
		refreshKey = 0
	}: {
		refreshKey?: number;
	} = $props();

	let scope = $state<'git' | 'local'>('git');
	let metric = $state<'size' | 'count'>('size');
	let data = $state.raw<TreeResponse | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);

	let chartContainer: HTMLDivElement | undefined = $state();
	let chart: echarts.ECharts | null = null;
	let resizeObserver: ResizeObserver | null = null;

	async function loadTree(targetScope = scope) {
		loading = true;
		error = null;
		try {
			const res = await fetch(`/api/storage/tree?scope=${targetScope}`);
			const json = await res.json();
			if (!res.ok) throw new Error(json?.error || 'Could not load folder breakdown.');
			data = json;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not load folder breakdown.';
		} finally {
			loading = false;
		}
	}

	function mapNode(
		node: TreeNode,
		currentMetric: 'size' | 'count',
		colorHex?: string
	): Record<string, unknown> {
		const rawVal = currentMetric === 'size' ? node.value : node.count;
		const mapped: Record<string, unknown> = {
			name: node.name,
			path: node.path,
			bytes: node.value,
			count: node.count,
			tracked: node.tracked,
			kind: node.kind,
			value: Math.max(1, rawVal)
		};
		if (colorHex) {
			mapped.itemStyle = { color: colorHex };
		}
		if (node.children && node.children.length > 0) {
			mapped.children = node.children.map((child) => mapNode(child, currentMetric));
		}
		return mapped;
	}

	function renderChart() {
		if (!chartContainer || !data?.tree) return;
		if (!chart) {
			chart = echarts.init(chartContainer, undefined, { renderer: 'canvas' });
		}

		const isDark = theme.current === 'dark';
		const bgBorder = isDark ? '#141720' : '#f1f3f7';
		const headerBg = isDark ? '#1f2432' : '#e6eaf2';
		const borderCol = isDark ? '#2d3343' : '#d5dbe6';
		const textCol = isDark ? '#f2efe8' : '#1b202d';
		const mutedCol = isDark ? '#9aa3b8' : '#566074';
		const totalMetric = metric === 'size' ? data.totalBytes : data.totalFiles;

		// Grounded studio palette (amber, steel blue, emerald, slate blue, warm clay, neutral slate)
		const palette = isDark
			? ['#b86f18', '#296385', '#2a7556', '#465e85', '#91523c', '#535d70']
			: ['#d9891e', '#2e7ba3', '#2c8a62', '#4c6d9e', '#a86048', '#66748c'];

		const topChildren = (data.tree.children || []).map((c, idx) =>
			mapNode(c, metric, palette[idx % palette.length])
		);

		const formatLeaf = (params: { data?: Record<string, unknown> }) => {
			const d = params.data || {};
			const label = String(d.name || '');
			const sub =
				metric === 'size'
					? formatBytes(Number(d.bytes || 0))
					: `${formatNumber(Number(d.count || 0))} files`;
			return `${label}\n${sub}`;
		};

		const formatUpper = (params: { data?: Record<string, unknown> }) => {
			const d = params.data || {};
			const label = String(d.name || '');
			const sub =
				metric === 'size'
					? formatBytes(Number(d.bytes || 0))
					: `${formatNumber(Number(d.count || 0))} files`;
			return `${label}  ·  ${sub}`;
		};

		const option: echarts.EChartsCoreOption = {
			animation: false,
			backgroundColor: 'transparent',
			tooltip: {
				trigger: 'item',
				backgroundColor: isDark ? '#161922' : '#ffffff',
				borderColor: borderCol,
				borderWidth: 1,
				padding: [10, 12],
				textStyle: {
					color: textCol,
					fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
					fontSize: 12
				},
				formatter: (info: { data?: Record<string, unknown> }) => {
					const d = info.data || {};
					const bytes = Number(d.bytes || 0);
					const count = Number(d.count || 0);
					const val = metric === 'size' ? bytes : count;
					const pct = totalMetric > 0 ? ((val / totalMetric) * 100).toFixed(1) : '0.0';
					const pathStr = String(d.path || d.name || 'Jollowframe');
					const tag =
						scope === 'local'
							? d.tracked
								? `<span style="color:${isDark ? '#54c28f' : '#1f7a4f'};font-weight:600">Tracked in Git</span>`
								: `<span style="color:${mutedCol}">Local / Ignored</span>`
							: `<span style="color:${isDark ? '#f19b1e' : '#c27108'};font-weight:600">In Git</span>`;
					return [
						`<div style="max-width:340px;word-break:break-all;font-weight:600;margin-bottom:4px">${pathStr}</div>`,
						`<div style="color:${mutedCol};font-variant-numeric:tabular-nums">Size: <strong style="color:${textCol}">${formatBytes(bytes)}</strong> &nbsp;·&nbsp; Files: <strong style="color:${textCol}">${formatNumber(count)}</strong></div>`,
						`<div style="margin-top:4px;font-variant-numeric:tabular-nums">${pct}% of total &nbsp;·&nbsp; ${tag}</div>`
					].join('');
				}
			},
			series: [
				{
					name: 'Jollowframe',
					type: 'treemap',
					roam: false,
					leafDepth: 2,
					width: '100%',
					height: '100%',
					top: 4,
					bottom: 36,
					left: 0,
					right: 0,
					visibleMin: 200,
					nodeClick: 'zoomToNode',
					breadcrumb: {
						show: true,
						bottom: 0,
						height: 26,
						emptyItemWidth: 32,
						itemStyle: {
							color: isDark ? '#232836' : '#eef1f6',
							borderColor: borderCol,
							borderWidth: 1,
							textStyle: {
								color: textCol,
								fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
								fontSize: 11,
								fontWeight: 500
							}
						},
						emphasis: {
							itemStyle: {
								color: isDark ? '#2e3446' : '#e2e6ee'
							}
						}
					},
					label: {
						show: true,
						position: 'insideTopLeft',
						padding: [8, 10],
						color: '#f8fafc',
						fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
						fontSize: 12,
						fontWeight: 600,
						lineHeight: 17,
						overflow: 'truncate',
						formatter: formatLeaf
					},
					upperLabel: {
						show: true,
						height: 24,
						color: textCol,
						backgroundColor: headerBg,
						fontFamily: 'Plus Jakarta Sans, system-ui, sans-serif',
						fontSize: 11,
						fontWeight: 600,
						padding: [0, 8],
						overflow: 'truncate',
						formatter: formatUpper
					},
					itemStyle: {
						borderColor: bgBorder,
						borderWidth: 2,
						gapWidth: 2
					},
					levels: [
						{
							itemStyle: {
								color: bgBorder,
								borderColor: bgBorder,
								borderWidth: 0,
								gapWidth: 3
							},
							upperLabel: { show: false }
						},
						{
							itemStyle: {
								borderColor: bgBorder,
								borderWidth: 3,
								gapWidth: 2
							},
							upperLabel: {
								show: true,
								height: 24,
								color: textCol,
								backgroundColor: headerBg,
								formatter: formatUpper
							}
						},
						{
							colorSaturation: [0.42, 0.72],
							itemStyle: {
								borderColor: bgBorder,
								borderWidth: 1,
								gapWidth: 1
							},
							upperLabel: { show: false },
							label: {
								show: true,
								position: 'insideTopLeft',
								padding: [6, 8],
								color: '#f8fafc',
								fontSize: 11,
								fontWeight: 600,
								lineHeight: 15,
								formatter: formatLeaf
							}
						},
						{
							colorSaturation: [0.35, 0.65],
							itemStyle: {
								borderColor: bgBorder,
								borderWidth: 1,
								gapWidth: 1
							},
							upperLabel: { show: false },
							label: {
								show: true,
								position: 'insideTopLeft',
								padding: [6, 8],
								color: '#f8fafc',
								fontSize: 11,
								fontWeight: 600,
								lineHeight: 15,
								formatter: formatLeaf
							}
						},
						{
							colorSaturation: [0.3, 0.58],
							itemStyle: {
								borderColor: bgBorder,
								borderWidth: 1,
								gapWidth: 1
							},
							upperLabel: { show: false },
							label: {
								show: true,
								position: 'insideTopLeft',
								padding: [6, 8],
								color: '#f8fafc',
								fontSize: 11,
								fontWeight: 600,
								lineHeight: 15,
								formatter: formatLeaf
							}
						}
					],
					data: topChildren
				}
			]
		};

		chart.setOption(option, true);
	}

	function resetZoom() {
		if (!chart || !data) return;
		renderChart();
	}

	onMount(() => {
		loadTree(scope);
		if (chartContainer) {
			resizeObserver = new ResizeObserver(() => {
				chart?.resize();
			});
			resizeObserver.observe(chartContainer);
		}
	});

	$effect(() => {
		refreshKey;
		if (refreshKey > 0) loadTree(scope);
	});

	$effect(() => {
		data;
		metric;
		scope;
		theme.current;
		if (chartContainer && data) {
			renderChart();
		}
	});

	onDestroy(() => {
		resizeObserver?.disconnect();
		chart?.dispose();
		chart = null;
	});

	let topItems = $derived.by(() => {
		const children = data?.tree?.children || [];
		return [...children]
			.sort((a, b) => (metric === 'size' ? b.value - a.value : b.count - a.count))
			.slice(0, 6);
	});
</script>

<Card.Root>
	<Card.Header class="flex-row flex-wrap items-start justify-between gap-4 pb-4">
		<div>
			<Card.Title>Repository & Disk Treemap</Card.Title>
			<Card.Description class="mt-0.5 text-xs">
				Click any folder to drill down into subfolders. Use the breadcrumbs beneath the chart to zoom back out.
			</Card.Description>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<div class="flex items-center rounded-md border border-border bg-background p-0.5" role="group" aria-label="Storage scope">
				<button
					type="button"
					onclick={() => {
						scope = 'git';
						loadTree('git');
					}}
					aria-pressed={scope === 'git'}
					class={cn(
						'h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						scope === 'git'
							? 'bg-secondary text-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					In Git
				</button>
				<button
					type="button"
					onclick={() => {
						scope = 'local';
						loadTree('local');
					}}
					aria-pressed={scope === 'local'}
					class={cn(
						'h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						scope === 'local'
							? 'bg-secondary text-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					On Local Disk
				</button>
			</div>

			<div class="flex items-center rounded-md border border-border bg-background p-0.5" role="group" aria-label="Metric">
				<button
					type="button"
					onclick={() => (metric = 'size')}
					aria-pressed={metric === 'size'}
					class={cn(
						'h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						metric === 'size'
							? 'bg-secondary text-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					By Size
				</button>
				<button
					type="button"
					onclick={() => (metric = 'count')}
					aria-pressed={metric === 'count'}
					class={cn(
						'h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
						metric === 'count'
							? 'bg-secondary text-foreground'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					By Files
				</button>
			</div>

			<Button variant="ghost" size="icon-sm" onclick={resetZoom} aria-label="Reset zoom" title="Reset zoom">
				<RotateCcw aria-hidden="true" />
			</Button>
		</div>
	</Card.Header>

	<Card.Content class="flex flex-col gap-4">
		{#if error}
			<Alert variant="destructive" class="text-xs">{error}</Alert>
		{:else if data}
			<div class="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
				<span>
					Total: <strong class="font-semibold text-foreground">{formatBytes(data.totalBytes)}</strong>
					({formatNumber(data.totalFiles)} files)
				</span>
				{#if scope === 'local'}
					<span>
						Tracked (unique): <strong class="font-medium text-foreground">{formatBytes(data.trackedBytes)}</strong>
						({formatNumber(data.trackedCount)})
					</span>
					<span>
						Local / Ignored: <strong class="font-medium text-foreground">{formatBytes(data.ignoredBytes)}</strong>
						({formatNumber(data.ignoredCount)})
					</span>
				{/if}
			</div>
		{/if}

		<div class="relative h-[380px] w-full rounded-lg border border-border/70 bg-background/40 p-2">
			{#if loading}
				<Skeleton class="size-full rounded-md" />
			{/if}
			<div
				bind:this={chartContainer}
				class={cn('size-full', loading && 'invisible absolute inset-2')}
				aria-label="Interactive folder size treemap"
			></div>
		</div>

		{#if !loading && topItems.length > 0 && data}
			<div class="grid grid-cols-2 gap-3 border-t border-border/70 pt-3 sm:grid-cols-3 lg:grid-cols-6">
				{#each topItems as item (item.path || item.name)}
					{@const total = metric === 'size' ? data.totalBytes : data.totalFiles}
					{@const val = metric === 'size' ? item.value : item.count}
					{@const pct = total > 0 ? (val / total) * 100 : 0}
					<div class="min-w-0">
						<p class="truncate text-xs font-medium text-foreground" title={item.name}>
							{item.name}
						</p>
						<p class="mt-0.5 text-xs text-muted-foreground tabular-nums">
							{metric === 'size' ? formatBytes(item.value) : `${formatNumber(item.count)} files`}
							· {pct.toFixed(1)}%
						</p>
					</div>
				{/each}
			</div>
		{/if}
	</Card.Content>
</Card.Root>
