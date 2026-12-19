export type GatewayId = 'omniroute' | 'freellmapi';
export type GatewayProcState = 'stopped' | 'starting' | 'running' | 'external' | 'error';

export interface LogEntry {
	id: number;
	ts: string;
	stream: 'stdout' | 'stderr' | 'system';
	text: string;
}

export interface GatewayStatus {
	id: GatewayId;
	label: string;
	description: string;
	keysPath: string;
	defaultStartCommand: string;
	isActive: boolean;
	config: {
		dir: string;
		baseUrl: string;
		port: number;
		startCommand: string;
		autoStart: boolean;
		hasApiKey: boolean;
	};
	validation: {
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
	};
	health: {
		reachable: boolean;
		status?: number;
		latencyMs?: number;
		needsKey?: boolean;
		modelCount?: number;
		models?: string[];
		error?: string;
	};
	process: {
		state: GatewayProcState;
		pid: number | null;
		startedAt: string | null;
		exitCode: number | null;
		lastError: string | null;
		managed: boolean;
	};
	logCount: number;
	latestLogId: number;
}

export interface GatewaysOverview {
	activeGateway: GatewayId;
	gateways: Record<GatewayId, GatewayStatus>;
}
