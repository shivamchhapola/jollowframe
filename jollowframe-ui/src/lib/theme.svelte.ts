export type Theme = 'dark' | 'light';

class ThemeStore {
	current = $state<Theme>('dark');

	init() {
		if (typeof document === 'undefined') return;
		this.current = document.documentElement.classList.contains('light') ? 'light' : 'dark';
	}

	set(next: Theme) {
		this.current = next;
		if (typeof document === 'undefined') return;
		const root = document.documentElement;
		root.classList.remove('light', 'dark');
		root.classList.add(next);
		root.style.colorScheme = next;
		try {
			localStorage.setItem('jollowframe-theme', next);
		} catch {}
		const meta = document.querySelector('meta[name="theme-color"]');
		if (meta) {
			meta.setAttribute('content', next === 'dark' ? '#12151d' : '#f5f6f9');
		}
	}

	toggle() {
		this.set(this.current === 'dark' ? 'light' : 'dark');
	}
}

export const theme = new ThemeStore();
