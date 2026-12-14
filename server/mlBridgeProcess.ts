import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let managedProcess: ChildProcess | null = null;
let hooksRegistered = false;
let startupPromise: Promise<void> | null = null;

function getMlServiceBaseUrl(): string {
  const configured = process.env.ML_SERVICE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  return 'http://127.0.0.1:8001';
}

async function isBridgeHealthy(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(700),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { service?: string };
    return data.service === 'cardiotwin-ml-bridge';
  } catch {
    return false;
  }
}

function resolvePythonExecutable(): string | null {
  const envBin = process.env.ML_PYTHON_BIN?.trim();
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }

  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, '.venv', 'Scripts', 'python.exe'),
    path.join(cwd, '.venv', 'bin', 'python'),
    path.join(cwd, 'ml_service', '.venv', 'Scripts', 'python.exe'),
    path.join(cwd, 'ml_service', '.venv', 'bin', 'python'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function registerShutdownHooks(): void {
  if (hooksRegistered) return;
  hooksRegistered = true;

  const stopChild = () => {
    if (managedProcess && !managedProcess.killed) {
      try {
        managedProcess.kill();
      } catch {
        // ignore cleanup error
      }
      managedProcess = null;
    }
  };

  process.once('exit', stopChild);
  process.once('SIGINT', () => {
    stopChild();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    stopChild();
    process.exit(0);
  });
}

async function waitForBridge(baseUrl: string, child: ChildProcess): Promise<void> {
  for (let i = 0; i < 45; i++) {
    if (await isBridgeHealthy(baseUrl)) {
      console.log(`[ML Bridge] FastAPI .joblib bridge ready on ${baseUrl}`);
      return;
    }
    if (managedProcess !== child) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  console.warn(`[ML Bridge] FastAPI did not become ready on ${baseUrl} within 45 seconds.`);
}

/**
 * Ensures the FastAPI .joblib inference bridge is running locally when Python + uvicorn
 * are present. Scoring remains fail-closed if the service or artifact is unavailable.
 */
export async function ensureMlBridgeRunning(): Promise<void> {
  if (process.env.ML_AUTO_START === 'false') {
    return;
  }

  const baseUrl = getMlServiceBaseUrl();
  if (await isBridgeHealthy(baseUrl)) {
    return;
  }

  if (startupPromise) {
    await startupPromise;
    return;
  }

  if (managedProcess && managedProcess.exitCode === null && managedProcess.signalCode === null) {
    await waitForBridge(baseUrl, managedProcess);
    return;
  }

  startupPromise = (async () => {
    const pythonBin = resolvePythonExecutable();
    if (!pythonBin) {
      console.warn('[ML Bridge] No local .venv Python runtime found; live scoring is unavailable.');
      return;
    }

    let host = '127.0.0.1';
    let port = '8001';
    try {
      const parsed = new URL(baseUrl);
      if (parsed.hostname) host = parsed.hostname;
      if (parsed.port) port = parsed.port;
    } catch {
      // keep default 127.0.0.1:8001
    }

    const child = spawn(
      pythonBin,
      ['-m', 'uvicorn', 'ml_service.app:app', '--host', host, '--port', port],
      {
        cwd: process.cwd(),
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      }
    );

    managedProcess = child;
    registerShutdownHooks();

    child.stdout?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString().trim();
      if (msg) console.log(`[ML Bridge] ${msg}`);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString().trim();
      if (msg) console.warn(`[ML Bridge] ${msg}`);
    });

    child.on('error', (error) => {
      if (managedProcess === child) managedProcess = null;
      console.error(`[ML Bridge] Could not start FastAPI: ${error.message}`);
    });

    child.on('exit', (code, signal) => {
      if (managedProcess === child) managedProcess = null;
      if (code !== 0) {
        console.warn(
          `[ML Bridge] FastAPI process exited (code=${code}, signal=${signal ?? 'none'}); live scoring is unavailable.`
        );
      }
    });

    await waitForBridge(baseUrl, child);
  })();

  try {
    await startupPromise;
  } finally {
    startupPromise = null;
  }
}
