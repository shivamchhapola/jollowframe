import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'fs-extra';
import path from 'path';
import { BASE_DIR } from './paths';

const execFileAsync = promisify(execFile);

const GATEWAYS_CONFIG_PATH = path.join(BASE_DIR, 'global', 'auth', 'llm-gateways.json');
const LEGACY_FREELLM_CONFIG_PATH = path.join(BASE_DIR, 'global', 'auth', 'freellmapi-config.json');

export type GatewayId = 'omniroute' | 'freellmapi';
export type GatewayProcessState = 'stopped' | 'starting' | 'running' | 'external' | 'error';

export interface GatewayConfig {
	id: GatewayId;
	label: string;
	dir: string;
	baseUrl: string;
	port: number;
	startCommand: string;
	autoStart: boolean;
	apiKey: string;
}

export interface GatewaysStore {
	activeGateway: GatewayId;
	gateways: Record<GatewayId, GatewayConfig>;
}

export interface GatewayValidation {
	valid: boolean;
	mode: 'cli' | 'local' | 'missing';
	exists: boolean;
	hasPackageJson: boolean;
	hasServerWorkspace: boolean;
	hasNodeModules: boolean;
	hasEnvFile: boolean;
	cliAvailable: boolean;
	detectedPort: number | null;
	error?: string;
}

export interface GatewayHealth {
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

export const GATEWAY_META: Record<
	GatewayId,
	{
		label: string;
		defaultBaseUrl: string;
		defaultPort: number;
		defaultStartCommand: string;
		keysPath: string;
		description: string;
	}
> = {
	omniroute: {
		label: 'OmniRoute',
		defaultBaseUrl: 'http://127.0.0.1:20128/v1',
		defaultPort: 20128,
		defaultStartCommand: 'omniroute serve --no-open',
		keysPath: '/dashboard/api-keys',
		description: 'Unified open-source AI router with live model catalog, auto routing, and automatic provider fallbacks.'
	},
	freellmapi: {
		label: 'FreeLLMAPI',
		defaultBaseUrl: 'http://127.0.0.1:3001/v1',
		defaultPort: 3001,
		defaultStartCommand: 'npm run dev -w server',
		keysPath: '/keys',
		description: 'Local FreeLLMAPI monorepo gateway (legacy option).'
	}
};

export function isGatewayId(value: unknown): value is GatewayId {
	return value === 'omniroute' || value === 'freellmapi';
}

export function portFromBaseUrl(baseUrl: string, fallback = 20128): number {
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

function defaultGatewayConfig(id: GatewayId): GatewayConfig {
	const meta = GATEWAY_META[id];
	return {
		id,
		label: meta.label,
		dir: '',
		baseUrl: meta.defaultBaseUrl,
		port: meta.defaultPort,
		startCommand: meta.defaultStartCommand,
		autoStart: id === 'omniroute',
		apiKey: ''
	};
}

function normalizeGatewayConfig(id: GatewayId, raw: Partial<GatewayConfig> | null | undefined): GatewayConfig {
	const meta = GATEWAY_META[id];
	const fallbackPort =
		Number(raw?.port) > 0 && Number(raw?.port) < 65536 ? Math.floor(Number(raw?.port)) : meta.defaultPort;
	const baseUrl =
		typeof raw?.baseUrl === 'string' && raw.baseUrl.trim()
			? raw.baseUrl.trim().replace(/\/+$/, '')
			: `http://127.0.0.1:${fallbackPort}/v1`;
	const port = portFromBaseUrl(baseUrl, fallbackPort);
	const rawCmd =
		typeof raw?.startCommand === 'string' ? raw.startCommand.replace(/[\r\n]+/g, ' ').trim() : '';

	return {
		id,
		label: meta.label,
		dir: typeof raw?.dir === 'string' ? raw.dir.trim() : '',
		baseUrl,
		port,
		startCommand: rawCmd || meta.defaultStartCommand,
		autoStart: typeof raw?.autoStart === 'boolean' ? raw.autoStart : id === 'omniroute',
		apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey : ''
	};
}

export async function readGatewaysStore(): Promise<GatewaysStore> {
	const saved = (await fs.readJson(GATEWAYS_CONFIG_PATH).catch(() => null)) as Partial<GatewaysStore> | null;
	if (saved && saved.gateways) {
		return {
			activeGateway: isGatewayId(saved.activeGateway) ? saved.activeGateway : 'omniroute',
			gateways: {
				omniroute: normalizeGatewayConfig('omniroute', saved.gateways.omniroute),
				freellmapi: normalizeGatewayConfig('freellmapi', saved.gateways.freellmapi)
			}
		};
	}

	// One-time migration from legacy freellmapi-config.json
	const legacy = (await fs.readJson(LEGACY_FREELLM_CONFIG_PATH).catch(() => null)) as Partial<GatewayConfig> | null;
	const store: GatewaysStore = {
		activeGateway: 'omniroute',
		gateways: {
			omniroute: defaultGatewayConfig('omniroute'),
			freellmapi: normalizeGatewayConfig('freellmapi', legacy ? { ...legacy, autoStart: false } : null)
		}
	};
	return store;
}

export async function writeGatewaysStore(store: GatewaysStore): Promise<void> {
	await fs.ensureDir(path.dirname(GATEWAYS_CONFIG_PATH));
	await fs.writeJson(GATEWAYS_CONFIG_PATH, store, { spaces: 2 });
}

export async function getActiveGatewayConfig(): Promise<GatewayConfig> {
	const store = await readGatewaysStore();
	return store.gateways[store.activeGateway];
}

export async function setActiveGateway(id: GatewayId): Promise<GatewaysStore> {
	const store = await readGatewaysStore();
	store.activeGateway = id;
	await writeGatewaysStore(store);
	return store;
}

export async function updateGatewayConfig(
	id: GatewayId,
	patch: {
		dir?: string;
		baseUrl?: string;
		startCommand?: string;
		autoStart?: boolean;
		apiKey?: string;
		clearApiKey?: boolean;
	}
): Promise<GatewayConfig> {
	const store = await readGatewaysStore();
	const existing = store.gateways[id];
	const meta = GATEWAY_META[id];

	const dir = typeof patch.dir === 'string' ? patch.dir.trim() : existing.dir;
	const rawBaseUrl = typeof patch.baseUrl === 'string' ? patch.baseUrl.trim() : '';
	const baseUrl = rawBaseUrl ? rawBaseUrl.replace(/\/+$/, '') : existing.baseUrl || meta.defaultBaseUrl;
	const port = portFromBaseUrl(baseUrl, meta.defaultPort);
	const rawCmd =
		typeof patch.startCommand === 'string'
			? patch.startCommand.replace(/[\r\n]+/g, ' ').trim()
			: existing.startCommand;
	const startCommand = rawCmd || meta.defaultStartCommand;
	const autoStart = typeof patch.autoStart === 'boolean' ? patch.autoStart : existing.autoStart;

	let apiKey = existing.apiKey;
	if (patch.clearApiKey === true) {
		apiKey = '';
	} else if (typeof patch.apiKey === 'string' && patch.apiKey.trim().length > 0) {
		apiKey = patch.apiKey.trim();
	}

	const next: GatewayConfig = { id, label: meta.label, dir, baseUrl, port, startCommand, autoStart, apiKey };
	store.gateways[id] = next;
	await writeGatewaysStore(store);
	return next;
}

// Per-gateway singleton runtime state
interface RuntimeState {
	child: ChildProcess | null;
	procState: GatewayProcessState;
	procPid: number | null;
	startedAt: string | null;
	exitCode: number | null;
	lastError: string | null;
	logs: LogEntry[];
	logSeq: number;
	stdoutRemainder: string;
	stderrRemainder: string;
}

const MAX_LOGS = 500;
const ANSI_RE = /\x1b\[[0-9;]*[a-zA-Z]/g;

function createRuntime(): RuntimeState {
	return {
		child: null,
		procState: 'stopped',
		procPid: null,
		startedAt: null,
		exitCode: null,
		lastError: null,
		logs: [],
		logSeq: 0,
		stdoutRemainder: '',
		stderrRemainder: ''
	};
}

const runtimes: Record<GatewayId, RuntimeState> = {
	omniroute: createRuntime(),
	freellmapi: createRuntime()
};

function pushLog(id: GatewayId, stream: LogEntry['stream'], raw: string) {
	const rt = runtimes[id];
	const clean = raw.replace(ANSI_RE, '').replace(/\r$/, '');
	if (!clean.trim() && stream !== 'system') return;
	rt.logs.push({
		id: ++rt.logSeq,
		ts: new Date().toISOString(),
		stream,
		text: clean
	});
	if (rt.logs.length > MAX_LOGS) {
		rt.logs = rt.logs.slice(rt.logs.length - MAX_LOGS);
	}
}

let cachedOmniCli: { available: boolean; checkedAt: number } | null = null;
async function isOmniRouteCliAvailable(): Promise<boolean> {
	const now = Date.now();
	if (cachedOmniCli && now - cachedOmniCli.checkedAt < 15000) {
		return cachedOmniCli.available;
	}
	try {
		const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
		await execFileAsync(cmd, ['omniroute'], { windowsHide: true, timeout: 4000 });
		cachedOmniCli = { available: true, checkedAt: now };
		return true;
	} catch {
		cachedOmniCli = { available: false, checkedAt: now };
		return false;
	}
}

export async function validateGatewayDir(id: GatewayId, dirInput: string): Promise<GatewayValidation> {
	const dir = (dirInput || '').trim();

	if (id === 'omniroute') {
		const cliAvailable = await isOmniRouteCliAvailable();
		if (!dir) {
			if (cliAvailable) {
				return {
					valid: true,
					mode: 'cli',
					exists: true,
					hasPackageJson: false,
					hasServerWorkspace: false,
					hasNodeModules: false,
					hasEnvFile: false,
					cliAvailable: true,
					detectedPort: GATEWAY_META.omniroute.defaultPort
				};
			}
			return {
				valid: false,
				mode: 'missing',
				exists: false,
				hasPackageJson: false,
				hasServerWorkspace: false,
				hasNodeModules: false,
				hasEnvFile: false,
				cliAvailable: false,
				detectedPort: GATEWAY_META.omniroute.defaultPort,
				error: 'OmniRoute CLI not found on PATH. Install with "npm install -g omniroute" or select a local OmniRoute folder.'
			};
		}

		const exists = await fs.pathExists(dir);
		if (!exists) {
			return {
				valid: false,
				mode: 'missing',
				exists: false,
				hasPackageJson: false,
				hasServerWorkspace: false,
				hasNodeModules: false,
				hasEnvFile: false,
				cliAvailable,
				detectedPort: GATEWAY_META.omniroute.defaultPort,
				error: `Folder does not exist: ${dir}`
			};
		}

		const hasPackageJson = await fs.pathExists(path.join(dir, 'package.json'));
		return {
			valid: true,
			mode: 'local',
			exists: true,
			hasPackageJson,
			hasServerWorkspace: false,
			hasNodeModules: await fs.pathExists(path.join(dir, 'node_modules')),
			hasEnvFile: await fs.pathExists(path.join(dir, '.env')),
			cliAvailable,
			detectedPort: GATEWAY_META.omniroute.defaultPort
		};
	}

	// FreeLLMAPI monorepo validation
	if (!dir) {
		return {
			valid: false,
			mode: 'missing',
			exists: false,
			hasPackageJson: false,
			hasServerWorkspace: false,
			hasNodeModules: false,
			hasEnvFile: false,
			cliAvailable: false,
			detectedPort: null,
			error: 'Select the folder where FreeLLMAPI is installed.'
		};
	}

	const exists = await fs.pathExists(dir);
	if (!exists) {
		return {
			valid: false,
			mode: 'missing',
			exists: false,
			hasPackageJson: false,
			hasServerWorkspace: false,
			hasNodeModules: false,
			hasEnvFile: false,
			cliAvailable: false,
			detectedPort: null,
			error: `Folder does not exist: ${dir}`
		};
	}

	const [hasPackageJson, hasServerPkg, hasNodeModules, hasEnvFile] = await Promise.all([
		fs.pathExists(path.join(dir, 'package.json')),
		fs.pathExists(path.join(dir, 'server', 'package.json')),
		fs.pathExists(path.join(dir, 'node_modules')),
		fs.pathExists(path.join(dir, '.env'))
	]);

	let hasServerWorkspace = false;
	if (hasPackageJson && hasServerPkg) {
		const serverPkg = await fs.readJson(path.join(dir, 'server', 'package.json')).catch(() => null);
		const name = String(serverPkg?.name || '');
		const hasDev = Boolean(serverPkg?.scripts?.dev);
		hasServerWorkspace = (name.includes('freellmapi') || hasDev) && hasDev;
	}

	let detectedPort: number | null = 3001;
	if (hasEnvFile) {
		const rawEnv = await fs.readFile(path.join(dir, '.env'), 'utf8').catch(() => '');
		const match = /^\s*PORT\s*=\s*(\d+)\s*$/m.exec(rawEnv);
		if (match) {
			const parsed = Number(match[1]);
			if (parsed > 0 && parsed < 65536) detectedPort = parsed;
		}
	}

	if (!hasPackageJson) {
		return {
			valid: false,
			mode: 'local',
			exists,
			hasPackageJson,
			hasServerWorkspace,
			hasNodeModules,
			hasEnvFile,
			cliAvailable: false,
			detectedPort,
			error: 'No package.json found in this folder.'
		};
	}
	if (!hasServerWorkspace) {
		return {
			valid: false,
			mode: 'local',
			exists,
			hasPackageJson,
			hasServerWorkspace,
			hasNodeModules,
			hasEnvFile,
			cliAvailable: false,
			detectedPort,
			error: 'Expected a FreeLLMAPI monorepo containing server/package.json with a dev script.'
		};
	}
	if (!hasNodeModules) {
		return {
			valid: false,
			mode: 'local',
			exists,
			hasPackageJson,
			hasServerWorkspace,
			hasNodeModules,
			hasEnvFile,
			cliAvailable: false,
			detectedPort,
			error: 'node_modules is missing. Run "npm install" inside the FreeLLMAPI folder first.'
		};
	}

	return {
		valid: true,
		mode: 'local',
		exists,
		hasPackageJson,
		hasServerWorkspace,
		hasNodeModules,
		hasEnvFile,
		cliAvailable: false,
		detectedPort
	};
}

export async function checkGatewayHealth(
	baseUrl: string,
	apiKey?: string,
	includeModels = false,
	label = 'Gateway'
): Promise<GatewayHealth> {
	const started = Date.now();
	const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 2500);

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
				error: `${label} is running, but rejected the API key. Add a valid API key.`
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
			error: `${label} responded with HTTP ${res.status}.`
		};
	} catch (err) {
		return {
			reachable: false,
			error:
				err instanceof Error && err.name === 'AbortError'
					? 'Timed out.'
					: `${label} is not reachable.`
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function getGatewayStatus(id: GatewayId) {
	const store = await readGatewaysStore();
	const config = store.gateways[id];
	const meta = GATEWAY_META[id];
	const rt = runtimes[id];

	const [validation, health] = await Promise.all([
		validateGatewayDir(id, config.dir),
		checkGatewayHealth(config.baseUrl, config.apiKey, false, meta.label)
	]);

	let effectiveState: GatewayProcessState = rt.procState;
	if (health.reachable) {
		if (rt.child && !rt.child.killed && rt.procState === 'starting') {
			rt.procState = 'running';
			effectiveState = 'running';
		} else if (!rt.child || rt.child.killed) {
			effectiveState = 'external';
		} else {
			effectiveState = 'running';
		}
	} else if (rt.procState === 'running') {
		effectiveState = 'starting';
	} else if (!rt.child) {
		effectiveState = rt.procState === 'error' ? 'error' : 'stopped';
	}

	return {
		id,
		label: meta.label,
		description: meta.description,
		keysPath: meta.keysPath,
		defaultStartCommand: meta.defaultStartCommand,
		isActive: store.activeGateway === id,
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
			pid: rt.procPid,
			startedAt: rt.startedAt,
			exitCode: rt.exitCode,
			lastError: rt.lastError,
			managed: Boolean(rt.child && !rt.child.killed)
		},
		logCount: rt.logs.length,
		latestLogId: rt.logSeq
	};
}

export async function getAllGatewaysStatus() {
	const store = await readGatewaysStore();
	const [omniroute, freellmapi] = await Promise.all([
		getGatewayStatus('omniroute'),
		getGatewayStatus('freellmapi')
	]);
	return {
		activeGateway: store.activeGateway,
		gateways: { omniroute, freellmapi }
	};
}

export async function startGatewayServer(id: GatewayId) {
	const store = await readGatewaysStore();
	const config = store.gateways[id];
	const meta = GATEWAY_META[id];
	const rt = runtimes[id];

	const health = await checkGatewayHealth(config.baseUrl, config.apiKey, false, meta.label);
	if (health.reachable) {
		pushLog(id, 'system', `${meta.label} is already reachable at ${config.baseUrl}.`);
		return {
			ok: true,
			alreadyRunning: true,
			status: await getGatewayStatus(id)
		};
	}

	if (rt.child && !rt.child.killed) {
		return {
			ok: true,
			alreadyRunning: true,
			status: await getGatewayStatus(id)
		};
	}

	const validation = await validateGatewayDir(id, config.dir);
	if (!validation.valid) {
		rt.procState = 'error';
		rt.lastError = validation.error || `Invalid ${meta.label} configuration.`;
		pushLog(id, 'system', `Cannot start: ${rt.lastError}`);
		return {
			ok: false,
			error: rt.lastError,
			status: await getGatewayStatus(id)
		};
	}

	rt.procState = 'starting';
	rt.exitCode = null;
	rt.lastError = null;
	rt.startedAt = new Date().toISOString();
	rt.stdoutRemainder = '';
	rt.stderrRemainder = '';

	const commandToRun = (config.startCommand || meta.defaultStartCommand).replace(/[\r\n]+/g, ' ').trim();
	const cwd = config.dir && (await fs.pathExists(config.dir)) ? config.dir : BASE_DIR;
	pushLog(id, 'system', `Running "${commandToRun}" (port ${config.port})…`);

	try {
		const spawned = spawn(commandToRun, {
			cwd,
			windowsHide: true,
			shell: true,
			env: {
				...process.env,
				PORT: String(config.port),
				FORCE_COLOR: '0',
				NO_COLOR: '1'
			}
		});

		rt.child = spawned;
		rt.procPid = spawned.pid ?? null;

		spawned.stdout?.setEncoding('utf8');
		spawned.stdout?.on('data', (chunk: string) => {
			rt.stdoutRemainder += chunk;
			const lines = rt.stdoutRemainder.split(/\r?\n/);
			rt.stdoutRemainder = lines.pop() ?? '';
			for (const line of lines) pushLog(id, 'stdout', line);
		});

		spawned.stderr?.setEncoding('utf8');
		spawned.stderr?.on('data', (chunk: string) => {
			rt.stderrRemainder += chunk;
			const lines = rt.stderrRemainder.split(/\r?\n/);
			rt.stderrRemainder = lines.pop() ?? '';
			for (const line of lines) pushLog(id, 'stderr', line);
		});

		spawned.on('error', (err) => {
			rt.lastError = err.message;
			rt.procState = 'error';
			pushLog(id, 'system', `Failed to spawn ${meta.label}: ${err.message}`);
			rt.child = null;
			rt.procPid = null;
		});

		spawned.on('exit', (code) => {
			if (rt.stdoutRemainder.trim()) pushLog(id, 'stdout', rt.stdoutRemainder);
			if (rt.stderrRemainder.trim()) pushLog(id, 'stderr', rt.stderrRemainder);
			rt.stdoutRemainder = '';
			rt.stderrRemainder = '';
			rt.exitCode = code;
			rt.child = null;
			rt.procPid = null;
			if (code && code !== 0) {
				rt.procState = 'error';
				rt.lastError = `Process exited with code ${code}. Check logs below.`;
				pushLog(id, 'system', rt.lastError);
			} else {
				rt.procState = 'stopped';
				pushLog(id, 'system', `${meta.label} server stopped.`);
			}
		});

		return {
			ok: true,
			alreadyRunning: false,
			status: await getGatewayStatus(id)
		};
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Failed to start process.';
		rt.procState = 'error';
		rt.lastError = msg;
		rt.child = null;
		rt.procPid = null;
		pushLog(id, 'system', `Error starting ${meta.label}: ${msg}`);
		return {
			ok: false,
			error: msg,
			status: await getGatewayStatus(id)
		};
	}
}

export async function stopGatewayServer(id: GatewayId) {
	const store = await readGatewaysStore();
	const config = store.gateways[id];
	const meta = GATEWAY_META[id];
	const rt = runtimes[id];

	if (rt.child && rt.child.pid) {
		const pid = rt.child.pid;
		pushLog(id, 'system', `Stopping managed ${meta.label} server (PID ${pid})…`);
		try {
			if (process.platform === 'win32') {
				await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
			} else {
				rt.child.kill('SIGTERM');
			}
		} catch {
			try {
				rt.child?.kill();
			} catch {}
		}
		rt.child = null;
		rt.procPid = null;
		rt.procState = 'stopped';
		return {
			ok: true,
			message: `Managed ${meta.label} server stopped.`,
			status: await getGatewayStatus(id)
		};
	}

	const port = config.port;
	pushLog(id, 'system', `Attempting to stop external ${meta.label} process on port ${port}…`);
	try {
		if (process.platform === 'win32') {
			const { stdout } = await execFileAsync('netstat', ['-ano'], { windowsHide: true });
			const lines = stdout.split(/\r?\n/);
			const pids = new Set<string>();
			const portPattern = new RegExp(`:${port}\\s`);
			for (const line of lines) {
				if (portPattern.test(line) && line.includes('LISTENING')) {
					const parts = line.trim().split(/\s+/);
					const pid = parts[parts.length - 1];
					if (pid && pid !== '0') pids.add(pid);
				}
			}
			for (const pid of pids) {
				await execFileAsync('taskkill', ['/PID', pid, '/T', '/F'], { windowsHide: true });
				pushLog(id, 'system', `Killed process ${pid} on port ${port}.`);
			}
		} else {
			await execFileAsync('fuser', ['-k', `${port}/tcp`], { windowsHide: false });
		}
		rt.procState = 'stopped';
		return {
			ok: true,
			message: `Stopped ${meta.label} on port ${port}.`,
			status: await getGatewayStatus(id)
		};
	} catch (e) {
		return {
			ok: false,
			message: `Failed to stop process on port ${port}: ${e instanceof Error ? e.message : 'Unknown error'}`,
			status: await getGatewayStatus(id)
		};
	}
}

export function getGatewayLogs(id: GatewayId, sinceId = 0) {
	const rt = runtimes[id];
	const entries = sinceId > 0 ? rt.logs.filter((entry) => entry.id > sinceId) : rt.logs;
	return {
		entries,
		latestLogId: rt.logSeq,
		state: rt.procState,
		pid: rt.procPid,
		managed: Boolean(rt.child && !rt.child.killed)
	};
}

export function clearGatewayLogs(id: GatewayId) {
	const rt = runtimes[id];
	rt.logs = [];
	pushLog(id, 'system', 'Log buffer cleared.');
	return { ok: true, latestLogId: rt.logSeq };
}

export async function browseForFolder(label = 'folder'): Promise<{ cancelled: boolean; path?: string; error?: string }> {
	if (process.platform !== 'win32') {
		return { cancelled: true, error: 'Native folder picker is only available on Windows.' };
	}

	const script = [
		'Add-Type -AssemblyName System.Windows.Forms',
		'$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
		`$dlg.Description = 'Select your ${label.replace(/'/g, '')}'`,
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
