import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  MlBridgeUnavailableError,
  predictWithBridge,
  sendMlBridgeError,
  simulateWithBridge,
} from './mlEngine.ts';

const originalFetch = globalThis.fetch;
const originalServiceUrl = process.env.ML_SERVICE_URL;
const originalAutoStart = process.env.ML_AUTO_START;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalServiceUrl === undefined) delete process.env.ML_SERVICE_URL;
  else process.env.ML_SERVICE_URL = originalServiceUrl;
  if (originalAutoStart === undefined) delete process.env.ML_AUTO_START;
  else process.env.ML_AUTO_START = originalAutoStart;
});

function installBridgeResponse(status: number, payload: unknown): void {
  process.env.ML_SERVICE_URL = 'http://ml-bridge.test';
  process.env.ML_AUTO_START = 'false';
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
}

const input = {
  age: 48,
  gender: 'Male' as const,
  systolicBp: 132,
  diastolicBp: 84,
  cholesterol: 210,
  bmi: 26.4,
  smokingStatus: 'never' as const,
  physicalActivity: 'moderate' as const,
  familyHistory: false,
  thyroidIssue: false,
  kidneyIssue: false,
  copd: false,
  chronicRespiratory: false,
  heartRate: 76,
  spo2: 97,
};

const predictionPayload = {
  modelScore: 42,
  riskCategory: 'Medium',
  modelType: 'GradientBoostingClassifier',
  modelVersion: 'model-v1',
  validationMetrics: null,
  shapFactors: [],
  primaryNarrative: 'Test narrative',
  inferenceSource: 'joblib-fastapi',
};

test('prediction exposes one model score and rejects legacy duplicate scores', async () => {
  installBridgeResponse(200, predictionPayload);
  const prediction = await predictWithBridge(input);
  assert.equal(prediction.modelScore, 42);
  assert.equal(prediction.modelType, 'GradientBoostingClassifier');
  assert.equal(prediction.inferenceSource, 'joblib-fastapi');
  assert.equal('rfScore' in prediction, false);
  assert.equal('xgbScore' in prediction, false);
  assert.equal('logregScore' in prediction, false);

  installBridgeResponse(200, {
    ...predictionPayload,
    modelScore: undefined,
    rfScore: 42,
    xgbScore: 42,
    logregScore: 42,
  });
  await assert.rejects(predictWithBridge(input), MlBridgeUnavailableError);
});

test('a bridge connection failure attempts recovery and retries once', async () => {
  process.env.ML_SERVICE_URL = 'http://ml-bridge.test';
  process.env.ML_AUTO_START = 'false';
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts += 1;
    if (attempts === 1) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(predictionPayload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const prediction = await predictWithBridge(input);

  assert.equal(prediction.modelScore, 42);
  assert.equal(attempts, 2);
});

test('simulation bridge failures map to HTTP 503 without a fallback result', async () => {
  installBridgeResponse(503, { detail: 'Model is not loaded' });
  await assert.rejects(predictWithBridge(input), MlBridgeUnavailableError);
  const error = await simulateWithBridge(
    input,
    {
      ...predictionPayload,
      riskCategory: 'Medium',
      shapFactors: [],
      primaryNarrative: 'Test narrative',
      inferenceSource: 'joblib-fastapi',
      isDemo: false,
    },
    {
      systolicBp: 120,
      cholesterol: 190,
      bmi: 24,
      smokingStatus: 'never',
      physicalActivity: 'moderate',
    },
    'assessment-1'
  ).catch((caught: unknown) => caught);

  assert.ok(error instanceof MlBridgeUnavailableError);
  let statusCode = 0;
  let body: unknown;
  const sent = sendMlBridgeError(error, {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
    },
  });
  assert.equal(sent, true);
  assert.equal(statusCode, 503);
  assert.deepEqual(body, {
    error: 'The ML service returned HTTP 503 for /simulate.',
    code: 'ML_BRIDGE_UNAVAILABLE',
  });
});

test('model-backed simulations are marked as non-demo before persistence', async () => {
  installBridgeResponse(200, {
    assessmentId: 'assessment-1',
    label: 'Plan A',
    description: 'Test intervention',
    originalScore: 42,
    originalCategory: 'Medium',
    simulatedScore: 37,
    simulatedCategory: 'Medium',
    delta: -5,
    modifiedParams: {
      systolicBp: 120,
      cholesterol: 190,
      bmi: 24,
      smokingStatus: 'never',
      physicalActivity: 'moderate',
    },
    shapFactors: [],
    shapShifts: [],
    modelType: 'GradientBoostingClassifier',
    modelVersion: 'model-v1',
    validationMetrics: null,
    inferenceSource: 'joblib-fastapi',
  });

  const simulation = await simulateWithBridge(
    input,
    {
      ...predictionPayload,
      riskCategory: 'Medium',
      shapFactors: [],
      primaryNarrative: 'Test narrative',
      inferenceSource: 'joblib-fastapi',
      isDemo: false,
    },
    {
      systolicBp: 120,
      cholesterol: 190,
      bmi: 24,
      smokingStatus: 'never',
      physicalActivity: 'moderate',
    },
    'assessment-1'
  );

  assert.equal(simulation.isDemo, false);
});
