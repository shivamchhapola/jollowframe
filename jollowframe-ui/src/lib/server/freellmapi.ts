import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'fs-extra';
import path from 'path';

const execFileAsync = promisify(execFile);

const BASE_DIR = process.env.JOLLOWFRAME_BASE || path.join(process.cwd(), '..');
const CONFIG_PATH = path.join(BASE_DIR, 'global', 'auth', 'freellmapi-config.json');

export type FreeLlmProcessState = 'stopped' | 'starting' | 'running' | 'external' | 'error';

export interface FreeLlmConfig {
	dir: string;
	baseUrl: string;
	port: number;
	startCommand: string;
	autoStart: boolean;
	apiKey: string;
}

export interface FreeLlmValidation {
	valid: boolean;
	exists: boolean;
	hasPackageJson: boolean;
	hasServerWorkspace: boolean;
	hasNodeModules: boolean;
	hasEnvFile: boolean;
	detectedPort: number | null;
	error?: string;
}

export interface FreeLlmHealth {
	reachable: boolean;
	status?: number;
	latencyMs?: number;
	needsKey?: boolean;
	modelCount?: number;
	models?: string[];
	error?: string;
}

export interface LogEntry {
	id: number;
	ts: string;
	stream: 'stdout' | 'stderr' | 'system';
	text: string;
}

export const DEFAULT_START_COMMAND = 'npm run dev -w server';

const DEFAULT_CONFIG: FreeLlmConfig = {
	dir: '',
	baseUrl: 'http://127.0.0.1:3001/v1',
	port: 3001,
	startCommand: DEFAULT_START_COMMAND,
	autoStart: true,
	apiKey: ''
};

// Module-level singleton state (survives across requests in dev/node server)
const MAX_LOGS = 500;
let logSeq = 0;
let logs: LogEntry[] = [];
let child: ChildProcess | null = null;
let procState: FreeLlmProcessState = 'stopped';
let procPid: number | null = null;
let startedAt: string | null = null;
let exitCode: number | null = null;
let lastError: string | null = null;
let stdoutRemainder = '';
let stderrRemainder = '';

const ANSI_RE = /\x1b\[[0-9;]*[a-zA-Z]/g;

function pushLog(stream: LogEntry['stream'], raw: string) {
	const clean = raw.replace(ANSI_RE, '').replace(/\r$/, '');
	if (!clean.trim() && stream !== 'system') return;
	logs.push({
		id: ++logSeq,
		ts: new Date().toISOString(),
		stream,
		text: clean
	});
	if (logs.length > MAX_LOGS) {
		logs = logs.slice(logs.length - MAX_LOGS);
	}
}

export function portFromBaseUrl(baseUrl: string, fallback = 3001): number {
	try {
		const u = new URL(baseUrl);
		if (u.port) {
			const p = Number(u.port);
			if (p > 0 && p < 65536) return p;
		}
		return u.protocol === 'https:' ? 443 : 80;
	} catch {
		return fallback;
	}
}

export async function readConfig(): Promise<FreeLlmConfig> {
	const saved = (await fs.readJson(CONFIG_PATH).catch(() => null)) as Partial<FreeLlmConfig> | null;
	if (!saved) return { ...DEFAULT_CONFIG };
	const fallbackPort = Number(saved.port) > 0 && Number(saved.port) < 65536 ? Math.floor(Number(saved.port)) : 3001;
	const baseUrl =
		typeof saved.baseUrl === 'string' && saved.baseUrl.trim()
			? saved.baseUrl.trim().replace(/\/+$/, '')
			: `http://127.0.0.1:${fallbackPort}/v1`;
	const port = portFromBaseUrl(baseUrl, fallbackPort);
	const rawCmd = typeof saved.startCommand === 'string' ? saved.startCommand.replace(/[\r\n]+/g, ' ').trim() : '';
	return {
		dir: typeof saved.dir === 'string' ? saved.dir.trim() : '',
		port,
		baseUrl,
		startCommand: rawCmd || DEFAULT_START_COMMAND,
		autoStart: saved.autoStart !== false,
		apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : ''
	};
}

export async function writeConfig(cfg: FreeLlmConfig): Promise<void> {
	await fs.ensureDir(path.dirname(CONFIG_PATH));
	await fs.writeJson(CONFIG_PATH, cfg, { spaces: 2 });
}

export async function validateFreeLlmApiDir(dirInput: string): Promise<FreeLlmValidation> {
	const dir = (dirInput || '').trim();
	if (!dir) {
		return {
			valid: false,
			exists: false,
			hasPackageJson: false,
			hasServerWorkspace: false,
			hasNodeModules: false,
			hasEnvFile: false,
			detectedPort: null,
			error: 'Select the folder where FreeLLMAPI is installed.'
		};
	}

	const exists = await fs.pathExists(dir);
	if (!exists) {
		return {
			valid: false,
			exists: false,
			hasPackageJson: false,
			hasServerWorkspace: false,
			hasNodeModules: false,
			hasEnvFile: false,
			detectedPort: null,
			error: `Folder does not exist: ${dir}`
		};
	}

	const pkgPath = path.join(dir, 'package.json');
	const serverPkgPath = path.join(dir, 'server', 'package.json');
	const nodeModulesPath = path.join(dir, 'node_modules');
	const envPath = path.join(dir, '.env');

	const [hasPackageJson, hasServerPkg, hasNodeModules, hasEnvFile] = await Promise.all([
		fs.pathExists(pkgPath),
		fs.pathExists(serverPkgPath),
		fs.pathExists(nodeModulesPath),
		fs.pathExists(envPath)
	]);

	let hasServerWorkspace = false;
	if (hasPackageJson && hasServerPkg) {
		const serverPkg = await fs.readJson(serverPkgPath).catch(() => null);
		const name = String(serverPkg?.name || '');
		const hasDev = Boolean(serverPkg?.scripts?.dev);
		hasServerWorkspace = (name.includes('freellmapi') || hasDev) && hasDev;
	}

	// Read PORT only from .env (never expose secrets)
	let detectedPort: number | null = 3001;
	if (hasEnvFile) {
		const rawEnv = await fs.readFile(envPath, 'utf8').catch(() => '');
		const match = /^\s*PORT\s*=\s*(\d+)\s*$/m.exec(rawEnv);
		if (match) {
			const parsed = Number(match[1]);
			if (parsed > 0 && parsed < 65536) detectedPort = parsed;
		}
	}

	if (!hasPackageJson) {
		return {
			valid: false,
			exists,
			hasPackageJson,
			hasServerWorkspace,
			hasNodeModules,
			hasEnvFile,
			detectedPort,
			error: 'No package.json found in this folder.'
		};
	}

	if (!hasServerWorkspace) {
		return {
			valid: false,
			exists,
			hasPackageJson,
			hasServerWorkspace,
			hasNodeModules,
			hasEnvFile,
			detectedPort,
			error: 'Expected a FreeLLMAPI monorepo containing server/package.json with a dev script.'
		};
	}

	if (!hasNodeModules) {
		return {
			valid: false,
			exists,
			hasPackageJson,
			hasServerWorkspace,
			hasNodeModules,
			hasEnvFile,
			detectedPort,
			error: 'node_modules is missing. Run "npm install" inside the FreeLLMAPI folder first.'
		};
	}

	return {
		valid: true,
		exists,
		hasPackageJson,
		hasServerWorkspace,
		hasNodeModules,
		hasEnvFile,
		detectedPort
	};
}

export async function checkHealth(
	baseUrl: string,
	apiKey?: string,
	includeModels = false
): Promise<FreeLlmHealth> {
	const started = Date.now();
	const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 1800);

	try {
		const headers: Record<string, string> = {};
		if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
		const res = await fetch(modelsUrl, { headers, signal: controller.signal });
		const latencyMs = Date.now() - started;

		if (res.status === 401 || res.status === 403) {
			return {
				reachable: true,
				status: res.status,
				latencyMs,
				needsKey: true,
				error: 'Server is running, but rejected the API key. Add a valid FreeLLMAPI gateway key.'
			};
		}

		if (res.ok) {
			if (includeModels) {
				const body = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
				const models = Array.isArray(body?.data)
					? body.data.map((m) => String(m?.id || '')).filter(Boolean)
					: [];
				return {
					reachable: true,
					status: res.status,
					latencyMs,
					needsKey: false,
					modelCount: models.length,
					models
				};
			}
			return {
				reachable: true,
				status: res.status,
				latencyMs,
				needsKey: false
			};
		}

		return {
			reachable: true,
			status: res.status,
			latencyMs,
			error: `Server responded with HTTP ${res.status}.`
		};
	} catch (err) {
		return {
			reachable: false,
			error: err instanceof Error && err.name === 'AbortError' ? 'Timed out.' : 'Server is not reachable.'
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function getFreeLlmStatus() {
	const config = await readConfig();
	const validation = await validateFreeLlmApiDir(config.dir);
	const health = await checkHealth(config.baseUrl, config.apiKey, false);

	// Reconcile state with real reachability
	let effectiveState: FreeLlmProcessState = procState;
	if (health.reachable) {
		if (child && !child.killed && procState === 'starting') {
			procState = 'running';
			effectiveState = 'running';
		} else if (!child || child.killed) {
			effectiveState = 'external';
		} else {
			effectiveState = 'running';
		}
	} else if (procState === 'running') {
		effectiveState = 'starting';
	} else if (!child) {
		effectiveState = procState === 'error' ? 'error' : 'stopped';
	}

	return {
		config: {
			dir: config.dir,
			baseUrl: config.baseUrl,
			port: config.port,
			startCommand: config.startCommand,
			autoStart: config.autoStart,
			hasApiKey: Boolean(config.apiKey)
		},
		validation,
		health,
		process: {
			state: effectiveState,
			pid: procPid,
			startedAt,
			exitCode,
			lastError,
			managed: Boolean(child && !child.killed)
		},
		logCount: logs.length,
		latestLogId: logSeq
	};
}

export async function startFreeLlmServer() {
	const config = await readConfig();
	const health = await checkHealth(config.baseUrl, config.apiKey, false);

	if (health.reachable) {
		pushLog('system', `FreeLLMAPI is already reachable at ${config.baseUrl}.`);
		return {
			ok: true,
			alreadyRunning: true,
			status: await getFreeLlmStatus()
		};
	}

	if (child && !child.killed) {
		return {
			ok: true,
			alreadyRunning: true,
			status: await getFreeLlmStatus()
		};
	}

	const validation = await validateFreeLlmApiDir(config.dir);
	if (!validation.valid) {
		procState = 'error';
		lastError = validation.error || 'Invalid FreeLLMAPI folder.';
		pushLog('system', `Cannot start: ${lastError}`);
		return {
			ok: false,
			error: lastError,
			status: await getFreeLlmStatus()
		};
	}

	procState = 'starting';
	exitCode = null;
	lastError = null;
	startedAt = new Date().toISOString();
	stdoutRemainder = '';
	stderrRemainder = '';

	const commandToRun = (config.startCommand || DEFAULT_START_COMMAND).replace(/[\r\n]+/g, ' ').trim();
	pushLog('system', `Running "${commandToRun}" in ${config.dir} (port ${config.port})…`);

	try {
		const spawned = spawn(commandToRun, {
			cwd: config.dir,
			windowsHide: true,
			shell: true,
			env: {
				...process.env,
				PORT: String(config.port),
				FORCE_COLOR: '0',
				NO_COLOR: '1'
			}
		});

		child = spawned;
		procPid = spawned.pid ?? null;

		spawned.stdout?.setEncoding('utf8');
		spawned.stdout?.on('data', (chunk: string) => {
			stdoutRemainder += chunk;
			const lines = stdoutRemainder.split(/\r?\n/);
			stdoutRemainder = lines.pop() ?? '';
			for (const line of lines) pushLog('stdout', line);
		});

		spawned.stderr?.setEncoding('utf8');
		spawned.stderr?.on('data', (chunk: string) => {
			stderrRemainder += chunk;
			const lines = stderrRemainder.split(/\r?\n/);
			stderrRemainder = lines.pop() ?? '';
			for (const line of lines) pushLog('stderr', line);
		});

		spawned.on('error', (err) => {
			lastError = err.message;
			procState = 'error';
			pushLog('system', `Failed to spawn FreeLLMAPI: ${err.message}`);
			child = null;
			procPid = null;
		});

		spawned.on('exit', (code) => {
			if (stdoutRemainder.trim()) pushLog('stdout', stdoutRemainder);
			if (stderrRemainder.trim()) pushLog('stderr', stderrRemainder);
			stdoutRemainder = '';
			stderrRemainder = '';
			exitCode = code;
			child = null;
			procPid = null;
			if (code && code !== 0) {
				procState = 'error';
				lastError = `Process exited with code ${code}. Check logs below.`;
				pushLog('system', lastError);
			} else {
				procState = 'stopped';
				pushLog('system', 'FreeLLMAPI server stopped.');
			}
		});

		return {
			ok: true,
			alreadyRunning: false,
			status: await getFreeLlmStatus()
		};
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Failed to start process.';
		procState = 'error';
		lastError = msg;
		child = null;
		procPid = null;
		pushLog('system', `Error starting FreeLLMAPI: ${msg}`);
		return {
			ok: false,
			error: msg,
			status: await getFreeLlmStatus()
		};
	}
}

export async function stopFreeLlmServer() {
	if (child && child.pid) {
		const pid = child.pid;
		pushLog('system', `Stopping managed FreeLLMAPI server (PID ${pid})…`);
		try {
			if (process.platform === 'win32') {
				await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
			} else {
				child.kill('SIGTERM');
			}
		} catch {
			try { child?.kill(); } catch {}
		}
		child = null;
		procPid = null;
		procState = 'stopped';
		return { ok: true, message: 'Managed FreeLLMAPI server stopped.', status: await getFreeLlmStatus() };
	}

	const config = await readConfig();
	const port = config.port;

	pushLog('system', `Attempting to stop external FreeLLMAPI server on port ${port}…`);
	try {
		if (process.platform === 'win32') {
			const { stdout } = await execFileAsync('netstat', ['-ano'], { windowsHide: true });
			const lines = stdout.split('\r\n');
			for (const line of lines) {
				if (line.includes(`:${port}`)) {
					const parts = line.trim().split(/\s+/);
					const pid = parts[parts.length - 1];
					if (pid && pid !== '0') {
						await execFileAsync('taskkill', ['/PID', pid, '/T', '/F'], { windowsHide: true });
						pushLog('system', `Killed process ${pid} on port ${port}.`);
					}
				}
			}
		} else {
			await execFileAsync('fuser', ['-k', `${port}/tcp`], { windowsHide: false });
		}
		procState = 'stopped';
		return { ok: true, message: `Stopped process on port ${port}.`, status: await getFreeLlmStatus() };
	} catch (e) {
		return { ok: false, message: `Failed to stop process on port ${port}: ${e instanceof Error ? e.message : 'Unknown error'}`, status: await getFreeLlmStatus() };
	}
}

export function getFreeLlmLogs(sinceId = 0) {
	const entries = sinceId > 0 ? logs.filter((entry) => entry.id > sinceId) : logs;
	return {
		entries,
		latestLogId: logSeq,
		state: procState,
		pid: procPid,
		managed: Boolean(child && !child.killed)
	};
}

export function clearFreeLlmLogs() {
	logs = [];
	pushLog('system', 'Log buffer cleared.');
	return { ok: true, latestLogId: logSeq };
}

export async function browseForFolder(): Promise<{ cancelled: boolean; path?: string; error?: string }> {
	if (process.platform !== 'win32') {
		return { cancelled: true, error: 'Native folder picker is only available on Windows.' };
	}

	const script = [
		'Add-Type -AssemblyName System.Windows.Forms',
		'$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
		"$dlg.Description = 'Select your FreeLLMAPI folder'",
		'$dlg.ShowNewFolderButton = $false',
		'$top = New-Object System.Windows.Forms.Form',
		'$top.TopMost = $true',
		'if ($dlg.ShowDialog($top) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
		'$top.Dispose()'
	].join('; ');

	try {
		const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
			windowsHide: true,
			timeout: 120000
		});
		const selected = stdout.trim();
		if (!selected) return { cancelled: true };
		return { cancelled: false, path: selected };
	} catch (err) {
		return {
			cancelled: true,
			error: err instanceof Error ? err.message : 'Folder picker failed.'
		};
	}
}
