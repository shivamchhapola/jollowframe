<script lang="ts" module>
	import { tv, type VariantProps } from 'tailwind-variants';

	export const badgeVariants = tv({
		base: 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors [&_svg]:size-3 [&_svg]:shrink-0',
		variants: {
			variant: {
				default: 'border-primary/25 bg-primary/15 text-primary',
				secondary: 'border-border bg-secondary text-secondary-foreground',
				outline: 'border-border bg-transparent text-foreground',
				success: 'border-success/30 bg-success/15 text-success',
				scheduled: 'border-scheduled/30 bg-scheduled/15 text-scheduled',
				info: 'border-info/30 bg-info/15 text-info',
				warning: 'border-warning/30 bg-warning/15 text-warning',
				destructive: 'border-destructive/30 bg-destructive/15 text-destructive',
				muted: 'border-border bg-muted text-muted-foreground'
			}
		},
		defaultVariants: {
			variant: 'secondary'
		}
	});

	export type BadgeVariant = VariantProps<typeof badgeVariants>['variant'];
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	let {
		variant = 'secondary',
		class: className = undefined,
		children,
		...rest
	}: {
		variant?: BadgeVariant;
		class?: string;
		children?: Snippet;
	} & Omit<HTMLAttributes<HTMLSpanElement>, 'class'> = $props();
</script>

<span class={cn(badgeVariants({ variant }), className)} {...rest}>
	{@render children?.()}
</span>
