<script lang="ts" module>
	import { tv, type VariantProps } from 'tailwind-variants';

	export const alertVariants = tv({
		base: 'flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm leading-snug',
		variants: {
			variant: {
				default: 'border-border bg-muted/60 text-foreground',
				success: 'border-success/30 bg-success/10 text-success',
				warning: 'border-warning/35 bg-warning/10 text-warning',
				info: 'border-info/30 bg-info/10 text-info',
				destructive: 'border-destructive/35 bg-destructive/10 text-destructive'
			}
		},
		defaultVariants: {
			variant: 'default'
		}
	});

	export type AlertVariant = VariantProps<typeof alertVariants>['variant'];
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Info from '@lucide/svelte/icons/info';
	import { cn } from '$lib/utils';

	let {
		variant = 'default',
		class: className = undefined,
		children,
		...rest
	}: {
		variant?: AlertVariant;
		class?: string;
		children?: Snippet;
	} & Omit<HTMLAttributes<HTMLDivElement>, 'class'> = $props();
</script>

<div
	role={variant === 'destructive' ? 'alert' : 'status'}
	aria-live={variant === 'destructive' ? 'assertive' : 'polite'}
	class={cn(alertVariants({ variant }), className)}
	{...rest}
>
	{#if variant === 'success'}
		<CircleCheck aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
	{:else if variant === 'warning'}
		<TriangleAlert aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
	{:else if variant === 'destructive'}
		<CircleAlert aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
	{:else}
		<Info aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
	{/if}
	<div class="min-w-0 flex-1">
		{@render children?.()}
	</div>
</div>
