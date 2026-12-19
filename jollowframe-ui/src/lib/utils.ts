import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { VideoStatus } from './types';

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

const numberFormatter = new Intl.NumberFormat(undefined);
const compactFormatter = new Intl.NumberFormat(undefined, {
	notation: 'compact',
	maximumFractionDigits: 1
});
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit'
});
const dateFormatter = new Intl.DateTimeFormat(undefined, {
	month: 'short',
	day: 'numeric',
	year: 'numeric'
});

export function formatNumber(value?: number | null): string {
	return numberFormatter.format(Number(value || 0));
}

export function formatCompactNumber(value?: number | null): string {
	const n = Number(value || 0);
	return n >= 1000 ? compactFormatter.format(n) : numberFormatter.format(n);
}

export function formatBytes(bytes?: number | null): string {
	const value = Number(bytes || 0);
	if (value >= 1024 * 1024 * 1024) {
		return `${(value / (1024 * 1024 * 1024)).toFixed(2)}\u00a0GB`;
	}
	if (value >= 1024 * 1024) {
		return `${(value / (1024 * 1024)).toFixed(1)}\u00a0MB`;
	}
	if (value >= 1024) {
		return `${Math.round(value / 1024)}\u00a0KB`;
	}
	return `${value}\u00a0B`;
}

export function formatDuration(seconds?: number | null): string {
	const total = Math.max(0, Math.round(Number(seconds || 0)));
	if (!total) return '—';
	const mins = Math.floor(total / 60);
	const secs = total % 60;
	return mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`;
}

export function formatDateTime(iso?: string | null): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	return dateTimeFormatter.format(d);
}

export function formatDate(iso?: string | null): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	return dateFormatter.format(d);
}

export function toLocalDateTimeInput(iso?: string | null): string {
	if (!iso) return '';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
	return local.toISOString().slice(0, 16);
}

export function channelInitials(name?: string): string {
	if (!name) return 'CH';
	return name
		.replace(/[^a-zA-Z0-9\s]/g, '')
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase() || '')
		.join('');
}

export function getChannelAvatar(channelId: string): string | null {
	const map: Record<string, string> = {
		'teeny-tiny-rabbit-holes': '/branding/channel-teeny-tiny-rabbit-holes.png',
		'your-fault-honestly': '/branding/channel-your-fault-honestly.png'
	};
	return map[channelId] ?? null;
}

export type StatusGroup = 'published' | 'scheduled' | 'ready' | 'draft';

export interface StatusMeta {
	label: string;
	group: StatusGroup;
	variant: 'success' | 'scheduled' | 'info' | 'warning' | 'muted';
	dotClass: string;
}

export function getStatusMeta(status?: VideoStatus): StatusMeta {
	switch (status) {
		case 'published':
			return {
				label: 'Published',
				group: 'published',
				variant: 'success',
				dotClass: 'bg-success'
			};
		case 'scheduled':
			return {
				label: 'Scheduled',
				group: 'scheduled',
				variant: 'scheduled',
				dotClass: 'bg-scheduled'
			};
		case 'qc_passed':
			return {
				label: 'QC passed',
				group: 'ready',
				variant: 'info',
				dotClass: 'bg-info'
			};
		case 'rendered':
			return {
				label: 'Rendered',
				group: 'ready',
				variant: 'info',
				dotClass: 'bg-info'
			};
		case 'scripted':
			return {
				label: 'Scripted',
				group: 'draft',
				variant: 'warning',
				dotClass: 'bg-warning'
			};
		case 'concept':
			return {
				label: 'Concept',
				group: 'draft',
				variant: 'muted',
				dotClass: 'bg-muted-foreground'
			};
		default:
			return {
				label: status ? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ') : 'Draft',
				group: 'draft',
				variant: 'muted',
				dotClass: 'bg-muted-foreground'
			};
	}
}

export const CATEGORY_LABELS: Record<string, string> = {
	'28': 'Science & Technology',
	'27': 'Education',
	'24': 'Entertainment',
	'22': 'People & Blogs',
	'15': 'Pets & Animals',
	'20': 'Gaming',
	'10': 'Music'
};
