import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'fs-extra';
import path from 'path';

const execFileAsync = promisify(execFile);

export const BASE_DIR = path.resolve(process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..'));

export const FORBIDDEN_STAGE_RE =
	/(^|\/)auth\/|\.env($|\.)(?!example$)|token\.json$|oauth.*client|client_secret|\.(mp4|mov|webm|mkv|avi|wav|mp3|m4a|ogg|flac|aac)$/i;

async function git(args: string[]): Promise<{ stdout: string; stderr: string }> {
	return execFileAsync('git', args, {
		cwd: BASE_DIR,
		maxBuffer: 10 * 1024 * 1024,
		windowsHide: true
	});
}

export interface GitStatusReport {
	isRepo: boolean;
	branch: string | null;
	remoteUrl: string | null;
	repoWebUrl: string | null;
	ahead: number;
	behind: number;
	trackedCount: number;
	trackedBytes: number;
	lastCommit: {
		hash: string;
		shortHash: string;
		subject: string;
		date: string;
	} | null;
	changes: {
		modified: number;
		added: number;
		deleted: number;
		untracked: number;
		total: number;
	};
	changedPreview: Array<{ status: string; path: string }>;
	error?: string;
}

function remoteToWebUrl(remote: string | null): string | null {
	if (!remote) return null;
	const clean = remote.trim().replace(/\.git$/i, '');
	if (clean.startsWith('https://github.com/')) return clean;
	const sshMatch = /^git@github\.com:(.+)$/i.exec(clean);
	if (sshMatch) return `https://github.com/${sshMatch[1]}`;
	return null;
}

export async function getGitStatus(): Promise<GitStatusReport> {
	try {
		await git(['rev-parse', '--is-inside-work-tree']);
	} catch {
		return {
			isRepo: false,
			branch: null,
			remoteUrl: null,
			repoWebUrl: null,
			ahead: 0,
			behind: 0,
			trackedCount: 0,
			trackedBytes: 0,
			lastCommit: null,
			changes: { modified: 0, added: 0, deleted: 0, untracked: 0, total: 0 },
			changedPreview: [],
			error: 'Workspace root is not a Git repository.'
		};
	}

	const [branchRes, remoteRes, statusRes, logRes, lsRes] = await Promise.all([
		git(['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => ({ stdout: 'main', stderr: '' })),
		git(['remote', 'get-url', 'origin']).catch(() => ({ stdout: '', stderr: '' })),
		git(['status', '--porcelain=v1', '-uall']).catch(() => ({ stdout: '', stderr: '' })),
		git(['log', '-1', '--format=%H%x1f%s%x1f%cI']).catch(() => ({ stdout: '', stderr: '' })),
		git(['ls-files', '-z']).catch(() => ({ stdout: '', stderr: '' }))
	]);

	const branch = branchRes.stdout.trim() || null;
	const remoteUrl = remoteRes.stdout.trim() || null;

	let ahead = 0;
	let behind = 0;
	try {
		const ab = await git(['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
		const [a, b] = ab.stdout.trim().split(/\s+/).map(Number);
		ahead = Number.isFinite(a) ? a : 0;
		behind = Number.isFinite(b) ? b : 0;
	} catch {
		// No upstream configured
	}

	const logLine = logRes.stdout.trim();
	let lastCommit: GitStatusReport['lastCommit'] = null;
	if (logLine) {
		const [hash, subject, date] = logLine.split('\x1f');
		if (hash) {
			lastCommit = {
				hash,
				shortHash: hash.slice(0, 7),
				subject: subject || '',
				date: date || ''
			};
		}
	}

	let modified = 0;
	let added = 0;
	let deleted = 0;
	let untracked = 0;
	const changedPreview: Array<{ status: string; path: string }> = [];

	for (const line of statusRes.stdout.split(/\r?\n/)) {
		if (!line) continue;
		const code = line.slice(0, 2);
		const filePath = line.slice(3).trim();
		if (code === '??') untracked++;
		else if (code.includes('D')) deleted++;
		else if (code.includes('A')) added++;
		else modified++;

		if (changedPreview.length < 20) {
			changedPreview.push({ status: code.trim() || 'M', path: filePath });
		}
	}

	const trackedFiles = lsRes.stdout.split('\0').filter(Boolean);
	let trackedBytes = 0;
	const stats = await Promise.all(
		trackedFiles.map((rel) => fs.stat(path.join(BASE_DIR, rel)).catch(() => null))
	);
	for (const st of stats) {
		if (st?.isFile()) trackedBytes += st.size;
	}

	return {
		isRepo: true,
		branch,
		remoteUrl,
		repoWebUrl: remoteToWebUrl(remoteUrl),
		ahead,
		behind,
		trackedCount: trackedFiles.length,
		trackedBytes,
		lastCommit,
		changes: {
			modified,
			added,
			deleted,
			untracked,
			total: modified + added + deleted + untracked
		},
		changedPreview
	};
}

export async function runGitSync(
	action: 'pull' | 'push' | 'commit_push',
	commitMessage?: string
): Promise<{
	ok: boolean;
	action: string;
	message: string;
	status: GitStatusReport;
}> {
	if (action === 'pull') {
		try {
			await git(['pull', '--ff-only']);
			const status = await getGitStatus();
			return {
				ok: true,
				action,
				message: 'Pulled latest changes from GitHub.',
				status
			};
		} catch (err) {
			const detail = err instanceof Error ? err.message : 'Pull failed.';
			const status = await getGitStatus();
			return {
				ok: false,
				action,
				message: `Could not fast-forward pull. Commit or resolve local conflicts first. (${detail.split('\n')[0]})`,
				status
			};
		}
	}

	if (action === 'push') {
		try {
			await git(['push']);
			const status = await getGitStatus();
			return {
				ok: true,
				action,
				message: 'Pushed commits to GitHub.',
				status
			};
		} catch (err) {
			const detail = err instanceof Error ? err.message : 'Push failed.';
			const status = await getGitStatus();
			return {
				ok: false,
				action,
				message: `Push failed. Try pulling latest changes first. (${detail.split('\n')[0]})`,
				status
			};
		}
	}

	// commit_push: stage -> forbidden check -> commit -> push
	await git(['add', '-A']);
	const stagedRes = await git(['diff', '--cached', '--name-only', '-z']);
	const stagedFiles = stagedRes.stdout.split('\0').filter(Boolean);

	const blocked = stagedFiles.filter((f) => FORBIDDEN_STAGE_RE.test(f));
	if (blocked.length > 0) {
		await git(['reset', 'HEAD']);
		const status = await getGitStatus();
		return {
			ok: false,
			action,
			message: `Aborted commit: blocked forbidden secret/media file(s): ${blocked.slice(0, 5).join(', ')}. Update .gitignore first.`,
			status
		};
	}

	let committed = false;
	if (stagedFiles.length > 0) {
		const msg = (commitMessage || '').trim() || `chore: sync projects and manifests (${new Date().toISOString().slice(0, 10)})`;
		await git(['commit', '-m', msg]);
		committed = true;
	}

	try {
		await git(['push']);
		const status = await getGitStatus();
		return {
			ok: true,
			action,
			message: committed
				? `Committed ${stagedFiles.length} file${stagedFiles.length === 1 ? '' : 's'} and pushed to GitHub.`
				: 'Already up to date — pushed to GitHub.',
			status
		};
	} catch (err) {
		const detail = err instanceof Error ? err.message : 'Push failed.';
		const status = await getGitStatus();
		return {
			ok: false,
			action,
			message: committed
				? `Committed locally, but push failed. Pull remote changes and retry. (${detail.split('\n')[0]})`
				: `Push failed. (${detail.split('\n')[0]})`,
			status
		};
	}
}
