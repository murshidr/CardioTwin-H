export type UserRole = 'doctor' | 'admin';

export type RiskCategory = 'Low' | 'Medium' | 'High';

export type SmokingStatus = 'current' | 'former' | 'never';

export type ActivityLevel = 'sedentary' | 'moderate' | 'active';

export type MlInferenceSource = 'joblib-fastapi' | 'node-fallback' | 'demo-seed' | 'unknown' | 'unavailable';
export type MlEngineStatus = 'joblib-fastapi' | 'unavailable';

export type AppView =
  | 'directory'
  | 'profile'
  | 'consultation'
  | 'simulation'
  | 'reports';

export interface AuthUser {
  userId: string;
  clinicId: string;
  clinicName: string;
  unitCode: string;
  username: string;
  fullName: string;
  title: string;
  email: string;
  role: UserRole;
}

export interface PatientSummary {
  patientId: string;
  code: string;
  clinicId: string;
  name: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  contact: string;
  history: string;
  enrolledAt: string;
  latestBp: string;
  latestHr: number;
  latestSpo2: number;
  latestModelScore: number | null;
  latestRiskCategory: RiskCategory | null;
  lastVisitDate: string;
  assessmentCount: number;
  isDemo: boolean;
}

export interface ClinicalParameters {
  paramId?: string;
  patientId: string;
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
  notes?: string;
  recordedAt?: string;
}

export interface SensorReading {
  readingId?: string;
  patientId: string;
  heartRate: number;
  spo2: number;
  temperature: number;
  perfusionIndex: number;
  ecgWaveform: number[];
  rhythmStatus: string;
  source: 'simulator' | 'raspberry-pi-4' | 'manual-override';
  timestamp: string;
}

export interface ShapFactor {
  feature: string;
  label: string;
  displayValue: string;
  shapValue: number;
  direction: 'increasing' | 'decreasing';
  narrative: string;
  barPct: number;
}

export interface RiskAssessment {
  assessmentId: string;
  patientId: string;
  modelScore: number;
  riskCategory: RiskCategory;
  modelType: string;
  modelVersion: string;
  validationMetrics: Record<string, number> | null;
  isDemo: boolean;
  systolicBp: number;
  diastolicBp: number;
  cholesterol: number;
  bmi: number;
  smokingStatus: SmokingStatus;
  physicalActivity: ActivityLevel;
  heartRate: number;
  spo2: number;
  temperature: number;
  createdAt: string;
  shapFactors: ShapFactor[];
  primaryNarrative: string;
  inferenceSource: MlInferenceSource;
  artifactHash?: string;
  schemaVersion?: string;
  modelName?: string;
  modelStatus?: string;
  scoredAt?: string;
}

export interface SimulationOverrides {
  systolicBp: number;
  cholesterol: number;
  bmi: number;
  smokingStatus: SmokingStatus;
  physicalActivity: ActivityLevel;
}

export interface SimulationResult {
  simId?: string;
  assessmentId: string;
  label: string;
  description: string;
  originalScore: number;
  originalCategory: RiskCategory;
  simulatedScore: number;
  simulatedCategory: RiskCategory;
  delta: number;
  modifiedParams: SimulationOverrides;
  shapFactors: ShapFactor[];
  modelType: string;
  modelVersion: string;
  validationMetrics: Record<string, number> | null;
  isDemo: boolean;
  shapShifts: Array<{
    feature: string;
    label: string;
    beforeShap: number;
    afterShap: number;
    summary: string;
  }>;
  createdAt?: string;
  inferenceSource: MlInferenceSource;
}

export interface MlBridgeStatus {
  bridgeConfigured: boolean;
  bridgeReachable: boolean;
  activeEngine: MlEngineStatus;
  modelLoaded: boolean;
  modelVersion: string | null;
  modelType: string | null;
  validationMetrics: Record<string, number> | null;
  artifactHash?: string | null;
  schemaVersion?: string | null;
  modelName?: string | null;
  modelStatus?: string | null;
  expectedFeatures: string[];
  error?: string;
}

export interface ClinicalReportRecord {
  reportId: string;
  reportCode: string;
  assessmentId: string;
  patientId: string;
  patientName: string;
  patientCode: string;
  modelScore: number;
  riskCategory: RiskCategory;
  modelType: string;
  modelVersion: string;
  inferenceSource: MlInferenceSource;
  validationMetrics: Record<string, number> | null;
  artifactHash?: string | null;
  schemaVersion?: string | null;
  modelName?: string | null;
  modelStatus?: string | null;
  scoredAt?: string | null;
  isDemo: boolean;
  generatedAt: string;
  topShapSummary: string;
  simulationSummary: string | null;
  vitalsSummary: string;
}

export interface ClinicUserRecord {
  userId: string;
  username: string;
  fullName: string;
  title: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface ClinicMetrics {
  totalPatients: number;
  highRiskDue: number;
  assessmentsThisMonth: number;
  avgSimulatedDrop: number;
  simulationPlanCount: number;
}
