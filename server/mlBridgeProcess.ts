import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let managedProcess: ChildProcess | null = null;
let hooksRegistered = false;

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

  child.stderr?.on('data', (chunk: Buffer) => {
    const msg = chunk.toString().trim();
    if (msg && msg.toLowerCase().includes('error')) {
      console.warn(`[ML Bridge] ${msg}`);
    }
  });

  child.on('exit', (code) => {
    if (managedProcess === child) {
      managedProcess = null;
    }
    if (code !== null && code !== 0) {
      console.warn(`[ML Bridge] FastAPI process exited with code ${code}; live scoring is unavailable.`);
    }
  });

  // Wait briefly for FastAPI startup and .joblib load so the first request hits live inference
  for (let i = 0; i < 24; i++) {
    if (!managedProcess) break;
    if (await isBridgeHealthy(baseUrl)) {
      console.log(`[ML Bridge] FastAPI .joblib bridge ready on ${baseUrl}`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
