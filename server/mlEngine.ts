import type {
  MlBridgeStatus,
  MlInferenceSource,
  RiskCategory,
  ShapFactor,
  SimulationOverrides,
  SimulationResult,
  SmokingStatus,
  ActivityLevel,
} from '../src/types/cardiotwin.ts';
import { ensureMlBridgeRunning } from './mlBridgeProcess.ts';

export interface EnsembleInput {
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  systolicBp: number;
  diastolicBp: number;
  cholesterol: number;
  bmi: number;
  smokingStatus: SmokingStatus;
  physicalActivity: ActivityLevel;
  familyHistory: boolean;
  thyroidIssue: boolean;
  kidneyIssue: boolean;
  copd: boolean;
  chronicRespiratory: boolean;
  diabetes?: boolean;
  hypertension?: boolean | null;
  hdl?: number | null;
  ldl?: number | null;
  triglycerides?: number | null;
  glucose?: number | null;
  heartRate: number;
  spo2: number;
}

export interface ModelPrediction {
  modelScore: number;
  riskCategory: RiskCategory;
  modelType: string;
  modelVersion: string;
  validationMetrics: Record<string, number> | null;
  shapFactors: ShapFactor[];
  primaryNarrative: string;
  inferenceSource: MlInferenceSource;
  isDemo: boolean;
  artifactHash?: string;
  schemaVersion?: string;
  modelName?: string;
  modelStatus?: string;
  timestamp?: string;
}

export class MlBridgeUnavailableError extends Error {
  readonly code = 'ML_BRIDGE_UNAVAILABLE';

  constructor(message: string) {
    super(message);
    this.name = 'MlBridgeUnavailableError';
  }
}

export interface MlBridgeErrorResponseWriter {
  status(statusCode: number): MlBridgeErrorResponseWriter;
  json(payload: { error: string; code: string }): unknown;
}

export function sendMlBridgeError(error: unknown, response: MlBridgeErrorResponseWriter): boolean {
  if (!(error instanceof MlBridgeUnavailableError)) return false;
  response.status(503).json({ error: error.message, code: error.code });
  return true;
}

function getMlServiceBaseUrl(): string {
  const configured = process.env.ML_SERVICE_URL?.trim();
  return (configured || 'http://127.0.0.1:8001').replace(/\/+$/, '');
}

function getMlTimeoutMs(): number {
  const raw = Number(process.env.ML_BRIDGE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 500 && raw <= 15000 ? raw : 5000;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown bridge error.';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidationMetrics(value: unknown): value is Record<string, number> | null {
  return value === null ||
    (isRecord(value) && Object.values(value).every((metric) =>
      typeof metric === 'number' && Number.isFinite(metric)));
}

async function bridgePost(pathname: string, payload: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${getMlServiceBaseUrl()}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(getMlTimeoutMs()),
    });
  } catch (error) {
    await ensureMlBridgeRunning();
    try {
      response = await fetch(`${getMlServiceBaseUrl()}${pathname}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(getMlTimeoutMs()),
      });
    } catch (retryError) {
      throw new MlBridgeUnavailableError(
        `The ML service could not be reached after recovery was attempted: ${getErrorMessage(retryError)}.`
      );
    }
  }

  if (!response.ok) {
    throw new MlBridgeUnavailableError(`The ML service returned HTTP ${response.status} for ${pathname}.`);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new MlBridgeUnavailableError(`The ML service returned invalid JSON: ${getErrorMessage(error)}.`);
  }
}

export async function getMlBridgeStatus(): Promise<MlBridgeStatus> {
  const unavailable = (bridgeReachable: boolean, error: string): MlBridgeStatus => ({
    bridgeConfigured: true,
    bridgeReachable,
    activeEngine: 'unavailable',
    modelLoaded: false,
    modelVersion: null,
    modelType: null,
    validationMetrics: null,
    artifactHash: null,
    schemaVersion: null,
    modelName: null,
    modelStatus: null,
    expectedFeatures: [],
    error,
  });

  try {
    await ensureMlBridgeRunning();
    const res = await fetch(`${getMlServiceBaseUrl()}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) return unavailable(true, `ML bridge returned HTTP ${res.status}.`);
    const data = await res.json() as Record<string, unknown>;
    if (data.service !== 'cardiotwin-ml-bridge') {
      return unavailable(false, 'FastAPI ML bridge is not running on the configured port.');
    }
    const loaded = data.modelLoaded === true &&
      typeof data.modelVersion === 'string' &&
      typeof data.modelType === 'string';
    return {
      bridgeConfigured: true,
      bridgeReachable: true,
      activeEngine: loaded ? 'joblib-fastapi' : 'unavailable',
      modelLoaded: loaded,
      modelVersion: loaded ? String(data.modelVersion) : null,
      modelType: loaded ? String(data.modelType) : null,
      validationMetrics: isValidationMetrics(data.validationMetrics) ? data.validationMetrics as Record<string, number> | null : null,
      artifactHash: loaded && typeof data.artifactHash === 'string' ? data.artifactHash : null,
      schemaVersion: loaded && typeof data.schemaVersion === 'string' ? data.schemaVersion : null,
      modelName: loaded && typeof data.modelName === 'string' ? data.modelName : null,
      modelStatus: loaded && typeof data.modelStatus === 'string' ? data.modelStatus : null,
      expectedFeatures: Array.isArray(data.expectedFeatures)
        ? data.expectedFeatures.filter((feature): feature is string => typeof feature === 'string')
        : [],
      error: loaded ? undefined : String(data.error ?? 'No model is loaded in the ML bridge.'),
    };
  } catch (error) {
    return unavailable(false, `ML bridge is unavailable: ${getErrorMessage(error)}.`);
  }
}

export async function predictWithBridge(input: EnsembleInput): Promise<ModelPrediction> {
  const result = await bridgePost('/predict', input);
  if (
    !isRecord(result) ||
    typeof result.modelScore !== 'number' ||
    !Number.isFinite(result.modelScore) ||
    !['Low', 'Medium', 'High'].includes(String(result.riskCategory)) ||
    typeof result.modelType !== 'string' ||
    typeof result.modelVersion !== 'string' ||
    !isValidationMetrics(result.validationMetrics) ||
    !Array.isArray(result.shapFactors) ||
    typeof result.primaryNarrative !== 'string' ||
    result.inferenceSource !== 'joblib-fastapi'
  ) {
    throw new MlBridgeUnavailableError('The ML service returned an invalid prediction payload.');
  }

  return {
    modelScore: result.modelScore,
    riskCategory: result.riskCategory as RiskCategory,
    modelType: result.modelType,
    modelVersion: result.modelVersion,
    validationMetrics: result.validationMetrics,
    shapFactors: result.shapFactors as ShapFactor[],
    primaryNarrative: result.primaryNarrative,
    inferenceSource: 'joblib-fastapi',
    isDemo: false,
    artifactHash: typeof result.artifactHash === 'string' ? result.artifactHash : undefined,
    schemaVersion: typeof result.schemaVersion === 'string' ? result.schemaVersion : undefined,
    modelName: typeof result.modelName === 'string' ? result.modelName : undefined,
    modelStatus: typeof result.modelStatus === 'string' ? result.modelStatus : undefined,
    timestamp: typeof result.timestamp === 'string' ? result.timestamp : undefined,
  };
}

export async function simulateWithBridge(
  baselineInput: EnsembleInput,
  baselinePrediction: ModelPrediction,
  overrides: SimulationOverrides,
  assessmentId: string,
  label = 'Custom Intervention',
  description = 'Physician what-if clinical target comparison'
): Promise<SimulationResult> {
  const result = await bridgePost('/simulate', {
    assessmentId,
    baselineInput,
    baselinePrediction,
    overrides,
    label,
    description,
  });

  if (
    !isRecord(result) ||
    typeof result.originalScore !== 'number' ||
    typeof result.simulatedScore !== 'number' ||
    !Number.isFinite(result.simulatedScore) ||
    typeof result.delta !== 'number' ||
    !Array.isArray(result.shapFactors) ||
    !Array.isArray(result.shapShifts) ||
    typeof result.modelType !== 'string' ||
    typeof result.modelVersion !== 'string' ||
    result.inferenceSource !== 'joblib-fastapi'
  ) {
    throw new MlBridgeUnavailableError('The ML service returned an invalid simulation payload.');
  }

  return { ...(result as unknown as SimulationResult), isDemo: false };
}
