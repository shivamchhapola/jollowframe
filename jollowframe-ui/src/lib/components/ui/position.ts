export interface FloatingRect {
	top: number;
	left: number;
	minWidth?: number;
	maxHeight: number;
	placement: 'bottom' | 'top';
}

export function placeFloating(
	triggerRect: DOMRect,
	panelWidth: number,
	panelHeight: number,
	options: {
		align?: 'start' | 'end';
		sideOffset?: number;
		margin?: number;
		matchTriggerWidth?: boolean;
	} = {}
): FloatingRect {
	const align = options.align ?? 'start';
	const sideOffset = options.sideOffset ?? 6;
	const margin = options.margin ?? 8;

	const vw = window.innerWidth;
	const vh = window.innerHeight;

	const effectiveWidth = options.matchTriggerWidth
		? Math.max(triggerRect.width, panelWidth)
		: panelWidth;

	const spaceBelow = vh - triggerRect.bottom - sideOffset - margin;
	const spaceAbove = triggerRect.top - sideOffset - margin;
	const openUp = spaceBelow < Math.min(panelHeight, 220) && spaceAbove > spaceBelow;

	const maxHeight = Math.max(120, Math.min(320, openUp ? spaceAbove : spaceBelow));
	const actualHeight = Math.min(panelHeight, maxHeight);

	let top = openUp
		? triggerRect.top - sideOffset - actualHeight
		: triggerRect.bottom + sideOffset;
	top = Math.max(margin, Math.min(top, vh - margin - actualHeight));

	let left = align === 'end' ? triggerRect.right - effectiveWidth : triggerRect.left;
	left = Math.max(margin, Math.min(left, vw - margin - effectiveWidth));

	return {
		top,
		left,
		minWidth: options.matchTriggerWidth ? triggerRect.width : undefined,
		maxHeight,
		placement: openUp ? 'top' : 'bottom'
	};
}
