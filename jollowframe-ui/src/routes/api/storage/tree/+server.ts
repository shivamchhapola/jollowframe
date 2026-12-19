import { json } from '@sveltejs/kit';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'fs-extra';
import path from 'path';
import type { RequestHandler } from './$types';
import { BASE_DIR } from '$lib/server/git';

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

	for (const f of files) {
		const parts = f.rel.split('/');
		root.value += f.size;
		root.count += 1;

		// Aggregate deeper paths at MAX_DEPTH so ECharts stays fast and crisp
		if (parts.length > MAX_DEPTH) {
			const dirParts = parts.slice(0, MAX_DEPTH);
			let parentPath = '';
			for (let i = 0; i < dirParts.length; i++) {
				const curPath = parentPath ? `${parentPath}/${dirParts[i]}` : dirParts[i];
				let node = dirMap.get(curPath);
				if (!node) {
					node = {
						name: dirParts[i],
						path: curPath,
						value: 0,
						count: 0,
						kind: 'dir',
						tracked: f.tracked,
						children: []
					};
					dirMap.set(curPath, node);
					dirMap.get(parentPath)!.children!.push(node);
				}
				node.value += f.size;
				node.count += 1;
				if (f.tracked) node.tracked = true;
				parentPath = curPath;
			}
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
			let parentPath = '';
			for (let i = 0; i < parts.length - 1; i++) {
				const curPath = parentPath ? `${parentPath}/${parts[i]}` : parts[i];
				let node = dirMap.get(curPath);
				if (!node) {
					node = {
						name: parts[i],
						path: curPath,
						value: 0,
						count: 0,
						kind: 'dir',
						tracked: f.tracked,
						children: []
					};
					dirMap.set(curPath, node);
					dirMap.get(parentPath)!.children!.push(node);
				}
				node.value += f.size;
				node.count += 1;
				if (f.tracked) node.tracked = true;
				parentPath = curPath;
			}
			const leafName = parts[parts.length - 1];
			dirMap.get(parentPath)!.children!.push({
				name: leafName,
				path: f.rel,
				value: f.size,
				count: 1,
				kind: 'file',
				tracked: f.tracked
			});
		}
	}

	for (const [, bucket] of bucketMap) {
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

	// Sort children descending and cap huge flat file lists per folder
	function finalize(node: TreeNode) {
		if (!node.children || node.children.length === 0) return;
		node.children.forEach(finalize);
		node.children.sort((a, b) => b.value - a.value || b.count - a.count);
		if (node.children.length > 28) {
			const keep = node.children.slice(0, 27);
			const rest = node.children.slice(27);
			const restVal = rest.reduce((acc, n) => acc + n.value, 0);
			const restCount = rest.reduce((acc, n) => acc + n.count, 0);
			keep.push({
				name: `${restCount} smaller items`,
				path: `${node.path}/*other`,
				value: restVal,
				count: restCount,
				kind: 'dir',
				tracked: rest.some((r) => r.tracked)
			});
			node.children = keep;
		}
	}

	finalize(root);
	return root;
}

async function collectLocalFiles(): Promise<FlatFile[]> {
	let trackedSet = new Set<string>();
	try {
		const { stdout } = await execFileAsync('git', ['ls-files', '-z'], {
			cwd: BASE_DIR,
			maxBuffer: 10 * 1024 * 1024,
			windowsHide: true
		});
		trackedSet = new Set(stdout.split('\0').filter(Boolean));
	} catch {}

	const files: FlatFile[] = [];

	async function visit(dir: string) {
		const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
		for (const entry of entries) {
			if (SKIP_DIRS.has(entry.name)) continue;
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				await visit(full);
			} else if (entry.isFile()) {
				const st = await fs.stat(full).catch(() => null);
				if (!st) continue;
				const rel = path.relative(BASE_DIR, full).replace(/\\/g, '/');
				files.push({
					rel,
					size: st.size,
					tracked: trackedSet.has(rel)
				});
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
			const { stdout } = await execFileAsync('git', ['ls-files', '-z'], {
				cwd: BASE_DIR,
				maxBuffer: 10 * 1024 * 1024,
				windowsHide: true
			});
			const rels = stdout.split('\0').filter(Boolean);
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
		const trackedBytes = files.filter((f) => f.tracked).reduce((a, f) => a + f.size, 0);
		const ignoredBytes = files.filter((f) => !f.tracked).reduce((a, f) => a + f.size, 0);
		const trackedCount = files.filter((f) => f.tracked).length;
		const ignoredCount = files.filter((f) => !f.tracked).length;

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
