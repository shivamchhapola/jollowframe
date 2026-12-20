process.env.RUN_LIVE_PROVIDER_TESTS = '1';
const { spawn } = await import('node:child_process');

const child = spawn(process.execPath, ['--import', 'tsx', '--test', 'tests/live-providers.test.ts'], {
  stdio: 'inherit',
  env: process.env,
  windowsHide: true,
});

child.on('exit', (code) => process.exit(code ?? 1));
