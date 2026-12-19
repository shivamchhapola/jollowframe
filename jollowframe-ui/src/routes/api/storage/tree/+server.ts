import { json } from '@sveltejs/kit';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { BASE_DIR } from '$lib/server/paths';

const execFileAsync = promisify(execFile);

interface TreeNode {
	name: string;
	path: string;
	value: number;
	count: number;
	kind: 'dir' | 'file';
	tracked?: boolean;
	children?: TreeNode[];
}

const SKIP_DIRS = new Set(['node_modules', '.svelte-kit', '.git', 'build']);
const MAX_DEPTH = 4;

interface FlatFile {
	rel: string;
	size: number;
	tracked: boolean;
}

function buildTree(files: FlatFile[]): TreeNode {
	const root: TreeNode = {
		name: 'Jollowframe',
		path: '',
		value: 0,
		count: 0,
		kind: 'dir',
		children: []
	};

	const dirMap = new Map<string, TreeNode>([['', root]]);
	const bucketMap = new Map<string, { value: number; count: number; tracked: boolean; path: string }>();

	function ensureDirChain(segments: string[], size: number, tracked: boolean): string {
		let parentPath = '';
		for (const seg of segments) {
			const curPath = parentPath ? `${parentPath}/${seg}` : seg;
			let node = dirMap.get(curPath);
			if (!node) {
				node = {
					name: seg,
					path: curPath,
					value: 0,
					count: 0,
					kind: 'dir',
					tracked,
					children: []
				};
				dirMap.set(curPath, node);
				dirMap.get(parentPath)!.children!.push(node);
			}
			node.value += size;
			node.count += 1;
			if (tracked) node.tracked = true;
			parentPath = curPath;
		}
		return parentPath;
	}

	for (const f of files) {
		const parts = f.rel.split('/');
		root.value += f.size;
		root.count += 1;

		// Aggregate deeper paths at MAX_DEPTH so ECharts stays fast and crisp
		if (parts.length > MAX_DEPTH) {
			const parentPath = ensureDirChain(parts.slice(0, MAX_DEPTH), f.size, f.tracked);
			const key = `${parentPath}::__bucket__`;
			const existing = bucketMap.get(key) || {
				value: 0,
				count: 0,
				tracked: false,
				path: parentPath
			};
			existing.value += f.size;
			existing.count += 1;
			existing.tracked = existing.tracked || f.tracked;
			bucketMap.set(key, existing);
		} else {
			const parentPath = ensureDirChain(parts.slice(0, -1), f.size, f.tracked);
			dirMap.get(parentPath)!.children!.push({
				name: parts[parts.length - 1],
				path: f.rel,
				value: f.size,
				count: 1,
				kind: 'file',
				tracked: f.tracked
			});
		}
	}

	for (const bucket of bucketMap.values()) {
		const parent = dirMap.get(bucket.path);
		if (!parent?.children) continue;
		parent.children.push({
			name: `${bucket.count} nested files`,
			path: `${bucket.path}/*`,
			value: bucket.value,
			count: bucket.count,
			kind: 'dir',
			tracked: bucket.tracked
		});
	}

	function finalize(node: TreeNode) {
		if (!node.children || node.children.length === 0) return;
		node.children.forEach(finalize);
		node.children.sort((a, b) => b.value - a.value || b.count - a.count);
		if (node.children.length > 28) {
			const keep = node.children.slice(0, 27);
			const rest = node.children.slice(27);
			keep.push({
				name: `${rest.reduce((acc, n) => acc + n.count, 0)} smaller items`,
				path: `${node.path}/*other`,
				value: rest.reduce((acc, n) => acc + n.value, 0),
				count: rest.reduce((acc, n) => acc + n.count, 0),
				kind: 'dir',
				tracked: rest.some((r) => r.tracked)
			});
			node.children = keep;
		}
	}

	finalize(root);
	return root;
}

async function listTrackedFiles(): Promise<string[]> {
	try {
		const { stdout } = await execFileAsync('git', ['ls-files', '-z'], {
			cwd: BASE_DIR,
			maxBuffer: 10 * 1024 * 1024,
			windowsHide: true
		});
		return stdout.split('\0').filter(Boolean);
	} catch {
		return [];
	}
}

async function collectLocalFiles(): Promise<FlatFile[]> {
	const trackedSet = new Set(await listTrackedFiles());
	const files: FlatFile[] = [];

	async function visit(dir: string) {
		const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
		for (const entry of entries) {
			if (SKIP_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				await visit(full);
			} else if (entry.isFile()) {
				const st = await fs.stat(full).catch(() => null);
				if (!st) continue;
				const rel = path.relative(BASE_DIR, full).replace(/\\/g, '/');
				files.push({ rel, size: st.size, tracked: trackedSet.has(rel) });
			}
		}
	}

	await visit(BASE_DIR);
	return files;
}

export const GET: RequestHandler = async ({ url }) => {
	const scope = url.searchParams.get('scope') === 'local' ? 'local' : 'git';

	try {
		let files: FlatFile[] = [];

		if (scope === 'git') {
			const rels = await listTrackedFiles();
			const stats = await Promise.all(
				rels.map((rel) => fs.stat(path.join(BASE_DIR, rel)).catch(() => null))
			);
			for (let i = 0; i < rels.length; i++) {
				const st = stats[i];
				if (st?.isFile()) {
					files.push({ rel: rels[i], size: st.size, tracked: true });
				}
			}
		} else {
			files = await collectLocalFiles();
		}

		const tree = buildTree(files);
		let trackedBytes = 0;
		let ignoredBytes = 0;
		let trackedCount = 0;
		let ignoredCount = 0;

		for (const f of files) {
			if (f.tracked) {
				trackedCount += 1;
				trackedBytes += f.size;
			} else {
				ignoredCount += 1;
				ignoredBytes += f.size;
			}
		}

		return json({
			scope,
			totalFiles: files.length,
			totalBytes: tree.value,
			trackedCount,
			trackedBytes,
			ignoredCount,
			ignoredBytes,
			tree
		});
	} catch (err) {
		console.error('Error building storage tree:', err);
		return json({ error: 'Failed to analyze workspace files.' }, { status: 500 });
	}
};
