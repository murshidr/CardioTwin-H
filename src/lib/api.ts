import type {
  ActivityLevel,
  AuthUser,
  ClinicMetrics,
  ClinicalParameters,
  ClinicalReportRecord,
  ClinicUserRecord,
  MlBridgeStatus,
  PatientSummary,
  RiskAssessment,
  SensorReading,
  SimulationResult,
  SmokingStatus,
  UserRole,
} from '../types/cardiotwin';

let inMemoryToken: string | null = null;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isMlBridgeUnavailableError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 503 &&
    error.code === 'ML_BRIDGE_UNAVAILABLE'
  );
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const errData = (await res.json()) as { error?: string; code?: string };
      if (errData.error) message = errData.error;
      code = errData.code;
    } catch {
      // Non-JSON errors still retain their HTTP status.
    }
    throw new ApiError(message, res.status, code);
  }
  return (await res.json()) as T;
}

export async function loginApi(
  email: string,
  password: string
): Promise<{ token: string; user: AuthUser }> {
  const data = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setAuthToken(data.token);
  return data;
}

export async function getPatientsApi(): Promise<{
  patients: PatientSummary[];
  metrics: ClinicMetrics;
}> {
  return apiFetch('/api/patients');
}

export async function createPatientApi(payload: {
  name: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  contact: string;
  history: string;
  systolicBp: number;
  diastolicBp: number;
  cholesterol: number;
  bmi: number;
  smokingStatus: SmokingStatus;
  physicalActivity: ActivityLevel;
  familyHistory: boolean;
}): Promise<PatientSummary> {
  return apiFetch('/api/patients', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getPatientDetailApi(patientId: string): Promise<{
  patient: {
    patientId: string;
    code: string;
    clinicId: string;
    name: string;
    age: number;
    gender: 'Male' | 'Female' | 'Other';
    contact: string;
    history: string;
    enrolledAt: string;
    isDemo: boolean;
  };
  latestParams: ClinicalParameters | null;
  assessments: RiskAssessment[];
}> {
  return apiFetch(`/api/patients/${encodeURIComponent(patientId)}`);
}

export async function getLatestSensorApi(
  patientId: string,
  mode: 'simulator' | 'raspberry-pi-4',
  lowPi: boolean
): Promise<SensorReading> {
  return apiFetch(
    `/api/sensor-stream/latest?patientId=${encodeURIComponent(patientId)}&mode=${mode}&lowPi=${lowPi}`
  );
}

export async function pushHardwareSensorApi(payload: {
  patientId: string;
  heartRate: number;
  spo2: number;
  temperature: number;
  perfusionIndex: number;
  source?: 'raspberry-pi-4' | 'manual-override';
}): Promise<SensorReading> {
  return apiFetch('/api/sensor-stream', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function predictRiskApi(
  payload: ClinicalParameters & { heartRate: number; spo2: number; temperature: number }
): Promise<RiskAssessment & { reportCode: string }> {
  return apiFetch('/api/predict-risk', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function simulateScenarioApi(payload: {
  assessmentId: string;
  patientId: string;
  systolicBp: number;
  cholesterol: number;
  bmi: number;
  smokingStatus: SmokingStatus;
  physicalActivity?: ActivityLevel;
  label?: string;
  description?: string;
  persist?: boolean;
}): Promise<SimulationResult> {
  return apiFetch('/api/simulate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getSimulationsApi(assessmentId: string): Promise<SimulationResult[]> {
  return apiFetch(`/api/simulations/${encodeURIComponent(assessmentId)}`);
}

export async function getReportsApi(): Promise<ClinicalReportRecord[]> {
  return apiFetch('/api/reports');
}

export async function downloadReportPdfApi(
  assessmentId: string,
  filenameHint = 'CardioTwin-Clinical-Report.pdf'
): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(`/api/report/pdf/${encodeURIComponent(assessmentId)}`, {
    headers,
  });
  if (!res.ok) {
    throw new Error('Unable to generate PDF clinical report.');
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filenameHint;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}

export async function getClinicUsersApi(): Promise<ClinicUserRecord[]> {
  return apiFetch('/api/users');
}

export async function registerClinicUserApi(payload: {
  email: string;
  fullName: string;
  title: string;
  password: string;
  role: UserRole;
}): Promise<ClinicUserRecord> {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getMlStatusApi(): Promise<MlBridgeStatus> {
  return apiFetch('/api/ml-status');
}
