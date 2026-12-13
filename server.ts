import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  db,
  generateEcgWave,
  initSchema,
  newId,
  saveClinicalParametersRow,
  seedInitialData,
} from './server/db.ts';
import {
  hashPassword,
  requireAdmin,
  requireAuth,
  signJwt,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  getMlBridgeStatus,
  predictWithBridge,
  sendMlBridgeError,
  simulateWithBridge,
} from './server/mlEngine.ts';
import { ensureMlBridgeRunning } from './server/mlBridgeProcess.ts';
import { streamClinicalReportPdf } from './server/pdfService.ts';
import type {
  ActivityLevel,
  AuthUser,
  ClinicalParameters,
  RiskCategory,
  SensorReading,
  ShapFactor,
  SimulationResult,
  SmokingStatus,
  UserRole,
} from './src/types/cardiotwin.ts';

// Initialize SQLite schema and seed realistic clinical data
initSchema();
seedInitialData();

const app = express();
app.use(express.json({ limit: '1mb' }));

// In-memory latest live sensor frame (updated by simulator ticks or Raspberry Pi POST /api/sensor-stream)
const liveSensorMap = new Map<string, SensorReading>();
let simPhaseCounter = 0;

function getOrCreateSensorFrame(patientId: string): SensorReading {
  const existing = liveSensorMap.get(patientId);
  if (existing) return existing;

  const lastRow = db
    .prepare(
      'SELECT heart_rate, spo2, temperature, perfusion_index, ecg_waveform, rhythm_status, source, timestamp FROM sensor_reading WHERE patient_id = ? ORDER BY timestamp DESC LIMIT 1'
    )
    .get(patientId) as
    | {
        heart_rate: number;
        spo2: number;
        temperature: number;
        perfusion_index: number;
        ecg_waveform: string;
        rhythm_status: string;
        source: 'simulator' | 'raspberry-pi-4' | 'manual-override';
        timestamp: string;
      }
    | undefined;

  const hr = lastRow?.heart_rate ?? 76;
  const spo2 = lastRow?.spo2 ?? 97;
  const temp = lastRow?.temperature ?? 36.8;
  const pi = lastRow?.perfusion_index ?? 0.14;
  const frame: SensorReading = {
    patientId,
    heartRate: hr,
    spo2,
    temperature: temp,
    perfusionIndex: pi,
    ecgWaveform: generateEcgWave(hr, 0),
    rhythmStatus: hr > 100 ? 'Sinus Tachycardia' : 'Normal Sinus Rhythm',
    source: 'simulator',
    timestamp: new Date().toISOString(),
  };
  liveSensorMap.set(patientId, frame);
  return frame;
}

// Health check
app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'CardioTwin-H API' });
});

app.get('/api/ml-status', requireAuth, async (_req, res) => {
  const status = await getMlBridgeStatus();
  res.json(status);
});

// ==================== AUTHENTICATION ====================
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const userRow = db
    .prepare(
      `SELECT u.*, c.name AS clinic_name, c.unit_code
       FROM users u
       JOIN clinic c ON c.clinic_id = u.clinic_id
       WHERE lower(u.email) = lower(?) OR lower(u.username) = lower(?)`
    )
    .get(email.trim(), email.trim()) as
    | {
        user_id: string;
        clinic_id: string;
        clinic_name: string;
        unit_code: string;
        username: string;
        email: string;
        full_name: string;
        title: string;
        password_hash: string;
        role: UserRole;
      }
    | undefined;

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid clinician credentials.' });
    return;
  }

  const user: AuthUser = {
    userId: userRow.user_id,
    clinicId: userRow.clinic_id,
    clinicName: userRow.clinic_name,
    unitCode: userRow.unit_code,
    username: userRow.username,
    fullName: userRow.full_name,
    title: userRow.title,
    email: userRow.email,
    role: userRow.role,
  };

  const token = signJwt(user);
  res.json({ token, user });
});

app.post('/api/auth/register', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const { email, fullName, title, password, role } = req.body as {
    email?: string;
    fullName?: string;
    title?: string;
    password?: string;
    role?: UserRole;
  };

  if (!email || !fullName || !password || password.length < 8 || !role || !['doctor', 'admin'].includes(role)) {
    res.status(400).json({ error: 'Valid email, fullName, password (min 8 chars), and role (doctor/admin) are required.' });
    return;
  }

  const exists = db.prepare('SELECT user_id FROM users WHERE lower(email) = lower(?)').get(email.trim());
  if (exists) {
    res.status(409).json({ error: 'A clinic user with this email already exists.' });
    return;
  }

  const userId = newId('usr');
  const username = email.split('@')[0];
  db.prepare(
    'INSERT INTO users (user_id, clinic_id, username, email, full_name, title, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    userId,
    req.auth!.clinicId,
    username,
    email.trim().toLowerCase(),
    fullName.trim(),
    (title || (role === 'admin' ? 'Clinic Administrator' : 'Medical Officer')).trim(),
    hashPassword(password),
    role,
    new Date().toISOString()
  );

  res.status(201).json({
    userId,
    username,
    fullName: fullName.trim(),
    title: (title || (role === 'admin' ? 'Clinic Administrator' : 'Medical Officer')).trim(),
    email: email.trim().toLowerCase(),
    role,
    createdAt: new Date().toISOString(),
  });
});

app.get('/api/users', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      'SELECT user_id, username, full_name, title, email, role, created_at FROM users WHERE clinic_id = ? ORDER BY created_at ASC'
    )
    .all(req.auth!.clinicId) as Array<{
    user_id: string;
    username: string;
    full_name: string;
    title: string;
    email: string;
    role: UserRole;
    created_at: string;
  }>;

  res.json(
    rows.map((r) => ({
      userId: r.user_id,
      username: r.username,
      fullName: r.full_name,
      title: r.title,
      email: r.email,
      role: r.role,
      createdAt: r.created_at,
    }))
  );
});

// ==================== PATIENT MANAGEMENT ====================
app.get('/api/patients', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT
        p.*,
        (SELECT ra.risk_score FROM risk_assessment ra WHERE ra.patient_id = p.patient_id ORDER BY ra.created_at DESC LIMIT 1) AS latest_risk_score,
        (SELECT ra.risk_category FROM risk_assessment ra WHERE ra.patient_id = p.patient_id ORDER BY ra.created_at DESC LIMIT 1) AS latest_risk_category,
        (SELECT ra.systolic_bp || '/' || ra.diastolic_bp FROM risk_assessment ra WHERE ra.patient_id = p.patient_id ORDER BY ra.created_at DESC LIMIT 1) AS latest_bp,
        (SELECT ra.heart_rate FROM risk_assessment ra WHERE ra.patient_id = p.patient_id ORDER BY ra.created_at DESC LIMIT 1) AS latest_hr,
        (SELECT ra.spo2 FROM risk_assessment ra WHERE ra.patient_id = p.patient_id ORDER BY ra.created_at DESC LIMIT 1) AS latest_spo2,
        (SELECT ra.created_at FROM risk_assessment ra WHERE ra.patient_id = p.patient_id ORDER BY ra.created_at DESC LIMIT 1) AS last_visit_date,
        (SELECT COUNT(*) FROM risk_assessment ra WHERE ra.patient_id = p.patient_id) AS assessment_count
      FROM patient p
      WHERE p.clinic_id = ?
      ORDER BY COALESCE(last_visit_date, p.enrolled_at) DESC`
    )
    .all(req.auth!.clinicId) as Array<{
    patient_id: string;
    code: string;
    clinic_id: string;
    name: string;
    age: number;
    gender: 'Male' | 'Female' | 'Other';
    contact: string;
    history: string;
    enrolled_at: string;
    is_demo: number;
    latest_risk_score: number | null;
    latest_risk_category: RiskCategory | null;
    latest_bp: string | null;
    latest_hr: number | null;
    latest_spo2: number | null;
    last_visit_date: string | null;
    assessment_count: number;
  }>;

  const patients = rows.map((r) => ({
    patientId: r.patient_id,
    code: r.code,
    clinicId: r.clinic_id,
    name: r.name,
    age: r.age,
    gender: r.gender,
    contact: r.contact,
    history: r.history,
    enrolledAt: r.enrolled_at,
    latestBp: r.latest_bp ?? '120/80',
    latestHr: r.latest_hr ?? 72,
    latestSpo2: r.latest_spo2 ?? 98,
    latestModelScore: r.latest_risk_score,
    latestRiskCategory: r.latest_risk_category,
    lastVisitDate: r.last_visit_date ?? r.enrolled_at,
    assessmentCount: r.assessment_count,
    isDemo: Boolean(r.is_demo),
  }));

  const highRiskDue = patients.filter((p) => p.latestRiskCategory === 'High').length;
  const totalAssessments = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM risk_assessment ra
         JOIN patient p ON p.patient_id = ra.patient_id
         WHERE p.clinic_id = ?`
      )
      .get(req.auth!.clinicId) as { cnt: number }
  ).cnt;
  const simAgg = db
    .prepare(
      `SELECT COUNT(*) AS cnt, AVG(s.original_score - s.simulated_score) AS avg_drop
       FROM simulation s
       JOIN risk_assessment ra ON ra.assessment_id = s.assessment_id
       JOIN patient p ON p.patient_id = ra.patient_id
       WHERE p.clinic_id = ?`
    )
    .get(req.auth!.clinicId) as { cnt: number; avg_drop: number | null };

  res.json({
    patients,
    metrics: {
      totalPatients: patients.length,
      highRiskDue,
      assessmentsThisMonth: totalAssessments,
      avgSimulatedDrop: Math.round(simAgg.avg_drop ?? 19),
      simulationPlanCount: simAgg.cnt,
    },
  });
});

app.post('/api/patients', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  const {
    name,
    age,
    gender,
    contact,
    history,
    systolicBp,
    diastolicBp,
    cholesterol,
    bmi,
    smokingStatus,
    physicalActivity,
    familyHistory,
    diabetes,
    hypertension,
    hdl,
    ldl,
    triglycerides,
    glucose,
  } = req.body as {
    name?: string;
    age?: number;
    gender?: 'Male' | 'Female' | 'Other';
    contact?: string;
    history?: string;
    systolicBp?: number;
    diastolicBp?: number;
    cholesterol?: number;
    bmi?: number;
    smokingStatus?: SmokingStatus;
    physicalActivity?: ActivityLevel;
    familyHistory?: boolean;
    diabetes?: boolean;
    hypertension?: boolean | null;
    hdl?: number | null;
    ldl?: number | null;
    triglycerides?: number | null;
    glucose?: number | null;
  };

  if (!name || typeof age !== 'number' || !Number.isFinite(age) || age < 18 || age > 110 || !gender || !['Male', 'Female', 'Other'].includes(gender)) {
    res.status(400).json({ error: 'Patient name, valid age (18-110), and gender are required.' });
    return;
  }

  const patientId = newId('pat');
  const randomNum = 1043 + Math.floor(Math.random() * 8900);
  const code = `#CT-${randomNum}`;
  const now = new Date().toISOString();

  // Create baseline clinical parameters and initial assessment so longitudinal history starts immediately
  const sbp = Math.min(240, Math.max(80, Number(systolicBp ?? 128)));
  const dbp = Math.min(150, Math.max(50, Number(diastolicBp ?? 82)));
  const chol = Math.min(450, Math.max(100, Number(cholesterol ?? 198)));
  const safeBmi = Math.min(50, Math.max(15, Number(bmi ?? 25.2)));
  const smoke: SmokingStatus = smokingStatus ?? 'never';
  const act: ActivityLevel = physicalActivity ?? 'moderate';
  const fam = Boolean(familyHistory);
  const diab = Boolean(diabetes);
  const htn = typeof hypertension === 'boolean' ? hypertension : null;
  const optNum = (v: unknown, min: number, max: number): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
  };
  const safeHdl = optNum(hdl, 10, 150);
  const safeLdl = optNum(ldl, 15, 400);
  const safeTg = optNum(triglycerides, 20, 1000);
  const safeGlucose = optNum(glucose, 40, 600);

  let pred: Awaited<ReturnType<typeof predictWithBridge>>;
  try {
    pred = await predictWithBridge({
    age: Math.round(age),
    gender,
    systolicBp: sbp,
    diastolicBp: dbp,
    cholesterol: chol,
    bmi: safeBmi,
    smokingStatus: smoke,
    physicalActivity: act,
    familyHistory: fam,
    thyroidIssue: false,
    kidneyIssue: false,
    copd: false,
    chronicRespiratory: false,
    diabetes: diab,
    hypertension: htn,
    hdl: safeHdl,
    ldl: safeLdl,
    triglycerides: safeTg,
    glucose: safeGlucose,
    heartRate: 74,
    spo2: 98,
    });
  } catch (error) {
    if (sendMlBridgeError(error, res)) return;
    next(error);
    return;
  }

  const assessmentId = newId('asm');
  db.transaction(() => {
    db.prepare(
      'INSERT INTO patient (patient_id, clinic_id, code, name, age, gender, contact, history, enrolled_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      patientId,
      req.auth!.clinicId,
      code,
      name.trim(),
      Math.round(age),
      gender,
      (contact || '').trim(),
      (history || 'Primary care baseline enrollment').trim(),
      now,
      0
    );

    saveClinicalParametersRow({
      patientId,
      systolicBp: sbp,
      diastolicBp: dbp,
      cholesterol: chol,
      bmi: safeBmi,
      smokingStatus: smoke,
      physicalActivity: act,
      familyHistory: fam,
      thyroidIssue: false,
      kidneyIssue: false,
      copd: false,
      chronicRespiratory: false,
      diabetes: diab,
      hypertension: htn,
      hdl: safeHdl,
      ldl: safeLdl,
      triglycerides: safeTg,
      glucose: safeGlucose,
    });

    db.prepare(
      `INSERT INTO risk_assessment (
        assessment_id, patient_id, risk_score, risk_category, model_type, model_version,
        validation_metrics, inference_source, is_demo, systolic_bp, diastolic_bp, cholesterol,
        bmi, smoking_status, physical_activity, heart_rate, spo2, temperature, created_at,
        artifact_hash, schema_version, model_name, model_status, scored_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      assessmentId,
      patientId,
      pred.modelScore,
      pred.riskCategory,
      pred.modelType,
      pred.modelVersion,
      pred.validationMetrics ? JSON.stringify(pred.validationMetrics) : null,
      pred.inferenceSource,
      0,
      sbp,
      dbp,
      chol,
      safeBmi,
      smoke,
      act,
      74,
      98,
      36.7,
      now,
      pred.artifactHash ?? null,
      pred.schemaVersion ?? null,
      pred.modelName ?? null,
      pred.modelStatus ?? null,
      pred.timestamp ?? now
    );

    db.prepare(
      'INSERT INTO shap_report (report_id, assessment_id, feature_contributions, top_factors, primary_narrative) VALUES (?, ?, ?, ?, ?)'
    ).run(
      newId('shp'),
      assessmentId,
      JSON.stringify(pred.shapFactors),
      JSON.stringify(pred.shapFactors.slice(0, 3)),
      pred.primaryNarrative
    );
  })();

  res.status(201).json({
    patientId,
    code,
    clinicId: req.auth!.clinicId,
    name: name.trim(),
    age: Math.round(age),
    gender,
    contact: (contact || '').trim(),
    history: (history || 'Primary care baseline enrollment').trim(),
    enrolledAt: now,
    latestBp: `${sbp}/${dbp}`,
    latestHr: 74,
    latestSpo2: 98,
    latestModelScore: pred.modelScore,
    latestRiskCategory: pred.riskCategory,
    lastVisitDate: now,
    assessmentCount: 1,
    isDemo: false,
  });
});

app.get('/api/patients/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const patient = db
    .prepare('SELECT * FROM patient WHERE patient_id = ? AND clinic_id = ?')
    .get(req.params.id, req.auth!.clinicId) as
    | {
        patient_id: string;
        code: string;
        clinic_id: string;
        name: string;
        age: number;
        gender: 'Male' | 'Female' | 'Other';
        contact: string;
        history: string;
        enrolled_at: string;
        is_demo: number;
      }
    | undefined;

  if (!patient) {
    res.status(404).json({ error: 'Patient record not found.' });
    return;
  }

  const latestParams = db
    .prepare('SELECT * FROM clinical_parameters WHERE patient_id = ? ORDER BY recorded_at DESC LIMIT 1')
    .get(patient.patient_id) as
    | {
        param_id: string;
        systolic_bp: number;
        diastolic_bp: number;
        cholesterol: number;
        bmi: number;
        smoking_status: SmokingStatus;
        physical_activity: ActivityLevel;
        family_history: number;
        thyroid_issue: number;
        kidney_issue: number;
        copd: number;
        chronic_respiratory: number;
        diabetes: number;
        hypertension: number | null;
        hdl: number | null;
        ldl: number | null;
        triglycerides: number | null;
        glucose: number | null;
        notes: string;
        recorded_at: string;
      }
    | undefined;

  const historyRows = db
    .prepare(
      `SELECT ra.*, sr.feature_contributions, sr.primary_narrative
       FROM risk_assessment ra
       LEFT JOIN shap_report sr ON sr.assessment_id = ra.assessment_id
       WHERE ra.patient_id = ?
       ORDER BY ra.created_at ASC`
    )
    .all(patient.patient_id) as Array<{
    assessment_id: string;
    patient_id: string;
    risk_score: number;
    risk_category: RiskCategory;
    model_type: string;
    model_version: string;
    validation_metrics: string | null;
    inference_source: string;
    is_demo: number;
    artifact_hash: string | null;
    schema_version: string | null;
    model_name: string | null;
    model_status: string | null;
    scored_at: string | null;
    systolic_bp: number;
    diastolic_bp: number;
    cholesterol: number;
    bmi: number;
    smoking_status: SmokingStatus;
    physical_activity: ActivityLevel;
    heart_rate: number;
    spo2: number;
    temperature: number;
    created_at: string;
    feature_contributions: string;
    primary_narrative: string;
  }>;

  const assessments = historyRows.map((h) => ({
    assessmentId: h.assessment_id,
    patientId: h.patient_id,
    modelScore: h.risk_score,
    riskCategory: h.risk_category,
    modelType: h.model_type,
    modelVersion: h.model_version,
    validationMetrics: h.validation_metrics
      ? (JSON.parse(h.validation_metrics) as Record<string, number>)
      : null,
    isDemo: Boolean(h.is_demo),
    systolicBp: h.systolic_bp,
    diastolicBp: h.diastolic_bp,
    cholesterol: h.cholesterol,
    bmi: h.bmi,
    smokingStatus: h.smoking_status,
    physicalActivity: h.physical_activity,
    heartRate: h.heart_rate,
    spo2: h.spo2,
    temperature: h.temperature,
    createdAt: h.created_at,
    shapFactors: JSON.parse(h.feature_contributions || '[]') as ShapFactor[],
    primaryNarrative: h.primary_narrative || '',
    inferenceSource: h.inference_source as 'joblib-fastapi' | 'node-fallback' | 'demo-seed' | 'unknown',
    artifactHash: h.artifact_hash ?? undefined,
    schemaVersion: h.schema_version ?? undefined,
    modelName: h.model_name ?? undefined,
    modelStatus: h.model_status ?? undefined,
    scoredAt: h.scored_at ?? undefined,
  }));

  res.json({
    patient: {
      patientId: patient.patient_id,
      code: patient.code,
      clinicId: patient.clinic_id,
      name: patient.name,
      age: patient.age,
      gender: patient.gender,
      contact: patient.contact,
      history: patient.history,
      enrolledAt: patient.enrolled_at,
      isDemo: Boolean(patient.is_demo),
    },
    latestParams: latestParams
      ? {
          paramId: latestParams.param_id,
          patientId: patient.patient_id,
          systolicBp: latestParams.systolic_bp,
          diastolicBp: latestParams.diastolic_bp,
          cholesterol: latestParams.cholesterol,
          bmi: latestParams.bmi,
          smokingStatus: latestParams.smoking_status,
          physicalActivity: latestParams.physical_activity,
          familyHistory: Boolean(latestParams.family_history),
          thyroidIssue: Boolean(latestParams.thyroid_issue),
          kidneyIssue: Boolean(latestParams.kidney_issue),
          copd: Boolean(latestParams.copd),
          chronicRespiratory: Boolean(latestParams.chronic_respiratory),
          diabetes: Boolean(latestParams.diabetes),
          hypertension: latestParams.hypertension === null ? null : Boolean(latestParams.hypertension),
          hdl: latestParams.hdl,
          ldl: latestParams.ldl,
          triglycerides: latestParams.triglycerides,
          glucose: latestParams.glucose,
          notes: latestParams.notes,
          recordedAt: latestParams.recorded_at,
        }
      : null,
    assessments,
  });
});

// ==================== HARDWARE SENSOR STREAM & SIMULATOR ====================
/**
 * Real REST endpoint for Raspberry Pi 4 Model B firmware (POST /api/sensor-stream)
 * Accepts processed HR, SpO2, body temperature, perfusion index, and optional ECG waveform.
 */
app.post('/api/sensor-stream', (req, res) => {
  const { patientId, heartRate, spo2, temperature, perfusionIndex, ecgWaveform, source } = req.body as {
    patientId?: string;
    heartRate?: number;
    spo2?: number;
    temperature?: number;
    perfusionIndex?: number;
    ecgWaveform?: number[];
    source?: 'raspberry-pi-4' | 'simulator' | 'manual-override';
  };

  const targetPatientId = typeof patientId === 'string' && patientId.trim() ? patientId.trim() : 'pat-1042';
  const rawHr = Number(heartRate);
  const rawO2 = Number(spo2);
  const rawTemp = Number(temperature);
  const rawPi = Number(perfusionIndex);
  const hr = Number.isFinite(rawHr) ? Math.min(220, Math.max(35, Math.round(rawHr))) : 76;
  const o2 = Number.isFinite(rawO2) ? Math.min(100, Math.max(70, Math.round(rawO2))) : 97;
  const temp = Number.isFinite(rawTemp) ? Math.min(42, Math.max(33, Number(rawTemp.toFixed(1)))) : 36.8;
  const pi = Number.isFinite(rawPi) ? Math.min(5, Math.max(0.01, Number(rawPi.toFixed(2)))) : 0.14;

  const wave =
    Array.isArray(ecgWaveform) && ecgWaveform.length >= 16 && ecgWaveform.every((v) => Number.isFinite(Number(v)))
      ? ecgWaveform.slice(0, 64).map((v) => Math.min(2, Math.max(-2, Number(v))))
      : generateEcgWave(hr, ++simPhaseCounter);

  const frame: SensorReading = {
    readingId: newId('rd'),
    patientId: targetPatientId,
    heartRate: hr,
    spo2: o2,
    temperature: temp,
    perfusionIndex: pi,
    ecgWaveform: wave,
    rhythmStatus: hr > 100 ? 'Sinus Tachycardia' : hr < 55 ? 'Sinus Bradycardia' : 'Normal Sinus Rhythm',
    source: source ?? 'raspberry-pi-4',
    timestamp: new Date().toISOString(),
  };

  liveSensorMap.set(targetPatientId, frame);

  const patientExists = db.prepare('SELECT patient_id FROM patient WHERE patient_id = ?').get(targetPatientId);
  if (patientExists) {
    db.prepare(
      'INSERT INTO sensor_reading (reading_id, patient_id, heart_rate, spo2, temperature, perfusion_index, ecg_waveform, rhythm_status, source, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      frame.readingId,
      targetPatientId,
      frame.heartRate,
      frame.spo2,
      frame.temperature,
      frame.perfusionIndex,
      JSON.stringify(frame.ecgWaveform),
      frame.rhythmStatus,
      frame.source,
      frame.timestamp
    );
  }

  res.status(201).json(frame);
});

app.get('/api/sensor-stream/latest', requireAuth, (req, res) => {
  const patientId = String(req.query.patientId || 'pat-1042');
  const mode = String(req.query.mode || 'simulator');
  const forceLowPi = req.query.lowPi === 'true';

  const current = getOrCreateSensorFrame(patientId);

  if (mode === 'simulator') {
    simPhaseCounter += 4;
    const baseHr = current.heartRate || 77;
    const jitterHr = Math.min(115, Math.max(58, baseHr + (Math.random() > 0.65 ? (Math.random() > 0.5 ? 1 : -1) : 0)));
    const jitterSpo2 = Math.min(99, Math.max(94, current.spo2 + (Math.random() > 0.88 ? (Math.random() > 0.5 ? 1 : -1) : 0)));
    const jitterTemp = Number((36.6 + Math.sin(simPhaseCounter * 0.15) * 0.2).toFixed(1));
    const pi = forceLowPi ? 0.03 : Number((0.12 + Math.abs(Math.sin(simPhaseCounter * 0.2)) * 0.05).toFixed(2));

    const nextFrame: SensorReading = {
      patientId,
      heartRate: jitterHr,
      spo2: jitterSpo2,
      temperature: jitterTemp,
      perfusionIndex: pi,
      ecgWaveform: generateEcgWave(jitterHr, simPhaseCounter),
      rhythmStatus: jitterHr > 100 ? 'Sinus Tachycardia' : 'Normal Sinus Rhythm',
      source: 'simulator',
      timestamp: new Date().toISOString(),
    };
    liveSensorMap.set(patientId, nextFrame);
    res.json(nextFrame);
    return;
  }

  res.json(current);
});

// ==================== PREDICTION & EXPLAINABILITY ====================
app.post('/api/predict-risk', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  const body = req.body as Partial<ClinicalParameters> & {
    heartRate?: number;
    spo2?: number;
    temperature?: number;
  };

  if (!body.patientId) {
    res.status(400).json({ error: 'patientId is required.' });
    return;
  }

  const patient = db
    .prepare('SELECT * FROM patient WHERE patient_id = ? AND clinic_id = ?')
    .get(body.patientId, req.auth!.clinicId) as
    | { patient_id: string; age: number; gender: 'Male' | 'Female' | 'Other' }
    | undefined;

  if (!patient) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }

  const systolicBp = Number(body.systolicBp);
  const diastolicBp = Number(body.diastolicBp);
  const cholesterol = Number(body.cholesterol);
  const bmi = Number(body.bmi);
  const heartRate = Number(body.heartRate ?? 78);
  const spo2 = Number(body.spo2 ?? 97);
  const temperature = Number(body.temperature ?? 36.8);

  if (
    Number.isNaN(systolicBp) || systolicBp < 70 || systolicBp > 250 ||
    Number.isNaN(diastolicBp) || diastolicBp < 40 || diastolicBp > 160 ||
    Number.isNaN(cholesterol) || cholesterol < 90 || cholesterol > 500 ||
    Number.isNaN(bmi) || bmi < 12 || bmi > 60
  ) {
    res.status(422).json({
      error: 'Clinical parameters out of physiological validation bounds (SBP 70-250, DBP 40-160, Chol 90-500, BMI 12-60).',
    });
    return;
  }

  const smokingStatus: SmokingStatus = body.smokingStatus ?? 'never';
  const physicalActivity: ActivityLevel = body.physicalActivity ?? 'moderate';
  const optMetric = (val: unknown, min: number, max: number): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
  };
  const hdl = optMetric(body.hdl, 10, 150);
  const ldl = optMetric(body.ldl, 15, 400);
  const triglycerides = optMetric(body.triglycerides, 20, 1000);
  const glucose = optMetric(body.glucose, 40, 600);
  const diabetes = Boolean(body.diabetes);
  const hypertension = typeof body.hypertension === 'boolean' ? body.hypertension : null;

  let prediction: Awaited<ReturnType<typeof predictWithBridge>>;
  try {
    prediction = await predictWithBridge({
    age: patient.age,
    gender: patient.gender,
    systolicBp,
    diastolicBp,
    cholesterol,
    bmi,
    smokingStatus,
    physicalActivity,
    familyHistory: Boolean(body.familyHistory),
    thyroidIssue: Boolean(body.thyroidIssue),
    kidneyIssue: Boolean(body.kidneyIssue),
    copd: Boolean(body.copd),
    chronicRespiratory: Boolean(body.chronicRespiratory),
    diabetes,
    hypertension,
    hdl,
    ldl,
    triglycerides,
    glucose,
    heartRate,
    spo2,
    });
  } catch (error) {
    if (sendMlBridgeError(error, res)) return;
    next(error);
    return;
  }

  const assessmentId = newId('asm');
  const now = new Date().toISOString();

  saveClinicalParametersRow({
    patientId: patient.patient_id,
    systolicBp,
    diastolicBp,
    cholesterol,
    bmi,
    smokingStatus,
    physicalActivity,
    familyHistory: Boolean(body.familyHistory),
    thyroidIssue: Boolean(body.thyroidIssue),
    kidneyIssue: Boolean(body.kidneyIssue),
    copd: Boolean(body.copd),
    chronicRespiratory: Boolean(body.chronicRespiratory),
    diabetes,
    hypertension,
    hdl,
    ldl,
    triglycerides,
    glucose,
    notes: body.notes ?? 'Consultation risk assessment',
  });

  db.prepare(
    `INSERT INTO risk_assessment (
      assessment_id, patient_id, risk_score, risk_category, model_type, model_version,
      validation_metrics, inference_source, is_demo, systolic_bp, diastolic_bp, cholesterol,
      bmi, smoking_status, physical_activity, heart_rate, spo2, temperature, created_at,
      artifact_hash, schema_version, model_name, model_status, scored_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    assessmentId,
    patient.patient_id,
    prediction.modelScore,
    prediction.riskCategory,
    prediction.modelType,
    prediction.modelVersion,
    prediction.validationMetrics ? JSON.stringify(prediction.validationMetrics) : null,
    prediction.inferenceSource,
    0,
    systolicBp,
    diastolicBp,
    cholesterol,
    bmi,
    smokingStatus,
    physicalActivity,
    heartRate,
    spo2,
    temperature,
    now,
    prediction.artifactHash ?? null,
    prediction.schemaVersion ?? null,
    prediction.modelName ?? null,
    prediction.modelStatus ?? null,
    prediction.timestamp ?? now
  );

  db.prepare(
    'INSERT INTO shap_report (report_id, assessment_id, feature_contributions, top_factors, primary_narrative) VALUES (?, ?, ?, ?, ?)'
  ).run(
    newId('shp'),
    assessmentId,
    JSON.stringify(prediction.shapFactors),
    JSON.stringify(prediction.shapFactors.slice(0, 3)),
    prediction.primaryNarrative
  );

  const reportCode = `#RPT-${Math.floor(1115 + Math.random() * 8800)}`;
  db.prepare(
    'INSERT INTO clinical_report (report_id, report_code, assessment_id, patient_id, pdf_path, generated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(newId('rep'), reportCode, assessmentId, patient.patient_id, `/api/report/pdf/${assessmentId}`, now);

  res.status(201).json({
    assessmentId,
    patientId: patient.patient_id,
    ...prediction,
    systolicBp,
    diastolicBp,
    cholesterol,
    bmi,
    smokingStatus,
    physicalActivity,
    heartRate,
    spo2,
    temperature,
    createdAt: now,
    reportCode,
  });
});

app.get('/api/risk-history/:patientId', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT ra.*, sr.feature_contributions, sr.primary_narrative
       FROM risk_assessment ra
       JOIN patient p ON p.patient_id = ra.patient_id
       LEFT JOIN shap_report sr ON sr.assessment_id = ra.assessment_id
       WHERE ra.patient_id = ? AND p.clinic_id = ?
       ORDER BY ra.created_at ASC`
    )
    .all(req.params.patientId, req.auth!.clinicId);
  res.json(rows);
});

// ==================== SCENARIO SIMULATION ENGINE ====================
app.post('/api/simulate', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  const {
    assessmentId,
    patientId,
    systolicBp,
    cholesterol,
    bmi,
    smokingStatus,
    physicalActivity,
    label,
    description,
    persist,
  } = req.body as {
    assessmentId?: string;
    patientId?: string;
    systolicBp: number;
    cholesterol: number;
    bmi: number;
    smokingStatus: SmokingStatus;
    physicalActivity?: ActivityLevel;
    label?: string;
    description?: string;
    persist?: boolean;
  };

  if (!assessmentId || !patientId) {
    res.status(400).json({ error: 'assessmentId and patientId are required.' });
    return;
  }

  const assessment = db
    .prepare(
      `SELECT ra.*, p.age, p.gender
       FROM risk_assessment ra
       JOIN patient p ON p.patient_id = ra.patient_id
       WHERE ra.assessment_id = ? AND p.clinic_id = ?`
    )
    .get(assessmentId, req.auth!.clinicId) as
    | {
        assessment_id: string;
        patient_id: string;
        risk_score: number;
        risk_category: RiskCategory;
        model_type: string;
        model_version: string;
        validation_metrics: string | null;
        inference_source: string;
        is_demo: number;
        systolic_bp: number;
        diastolic_bp: number;
        cholesterol: number;
        bmi: number;
        smoking_status: SmokingStatus;
        physical_activity: ActivityLevel;
        heart_rate: number;
        spo2: number;
        age: number;
        gender: 'Male' | 'Female' | 'Other';
      }
    | undefined;

  if (!assessment) {
    res.status(404).json({ error: 'Baseline risk assessment not found.' });
    return;
  }

  const latestParams = db
    .prepare('SELECT family_history, thyroid_issue, kidney_issue, copd, chronic_respiratory, diabetes, hypertension, hdl, ldl, triglycerides, glucose FROM clinical_parameters WHERE patient_id = ? ORDER BY recorded_at DESC LIMIT 1')
    .get(assessment.patient_id) as
    | {
        family_history: number;
        thyroid_issue: number;
        kidney_issue: number;
        copd: number;
        chronic_respiratory: number;
        diabetes: number;
        hypertension: number | null;
        hdl: number | null;
        ldl: number | null;
        triglycerides: number | null;
        glucose: number | null;
      }
    | undefined;

  const baseInput = {
    age: assessment.age,
    gender: assessment.gender,
    systolicBp: assessment.systolic_bp,
    diastolicBp: assessment.diastolic_bp,
    cholesterol: assessment.cholesterol,
    bmi: assessment.bmi,
    smokingStatus: assessment.smoking_status,
    physicalActivity: assessment.physical_activity,
    familyHistory: Boolean(latestParams?.family_history),
    thyroidIssue: Boolean(latestParams?.thyroid_issue),
    kidneyIssue: Boolean(latestParams?.kidney_issue),
    copd: Boolean(latestParams?.copd),
    chronicRespiratory: Boolean(latestParams?.chronic_respiratory),
    diabetes: Boolean(latestParams?.diabetes),
    hypertension: latestParams?.hypertension == null ? null : Boolean(latestParams.hypertension),
    hdl: latestParams?.hdl ?? null,
    ldl: latestParams?.ldl ?? null,
    triglycerides: latestParams?.triglycerides ?? null,
    glucose: latestParams?.glucose ?? null,
    heartRate: assessment.heart_rate,
    spo2: assessment.spo2,
  };

  const shapRow = db
    .prepare('SELECT feature_contributions, primary_narrative FROM shap_report WHERE assessment_id = ?')
    .get(assessmentId) as { feature_contributions: string; primary_narrative: string } | undefined;

  const basePred = {
    modelScore: assessment.risk_score,
    riskCategory: assessment.risk_category,
    modelType: assessment.model_type,
    modelVersion: assessment.model_version,
    validationMetrics: assessment.validation_metrics
      ? (JSON.parse(assessment.validation_metrics) as Record<string, number>)
      : null,
    shapFactors: JSON.parse(shapRow?.feature_contributions || '[]') as ShapFactor[],
    primaryNarrative: shapRow?.primary_narrative || '',
    inferenceSource: assessment.inference_source as 'joblib-fastapi' | 'node-fallback' | 'demo-seed' | 'unknown',
    isDemo: Boolean(assessment.is_demo),
  };

  const rawSbp = Number(systolicBp);
  const rawChol = Number(cholesterol);
  const rawBmi = Number(bmi);
  const validSmoking: SmokingStatus = ['current', 'former', 'never'].includes(smokingStatus)
    ? smokingStatus
    : assessment.smoking_status;
  const validActivity: ActivityLevel =
    physicalActivity && ['sedentary', 'moderate', 'active'].includes(physicalActivity)
      ? physicalActivity
      : assessment.physical_activity;

  const overrides = {
    systolicBp: Number.isFinite(rawSbp) ? Math.min(240, Math.max(85, Math.round(rawSbp))) : assessment.systolic_bp,
    cholesterol: Number.isFinite(rawChol) ? Math.min(450, Math.max(100, Math.round(rawChol))) : assessment.cholesterol,
    bmi: Number.isFinite(rawBmi) ? Math.min(50, Math.max(15, Number(rawBmi.toFixed(1)))) : assessment.bmi,
    smokingStatus: validSmoking,
    physicalActivity: validActivity,
  };

  let simResult: SimulationResult;
  try {
    simResult = await simulateWithBridge(
      baseInput,
      basePred,
      overrides,
      assessmentId,
      label || `Intervention Plan (${overrides.systolicBp} mmHg)`,
      description ||
        `Target BP ${overrides.systolicBp} mmHg, Cholesterol ${overrides.cholesterol} mg/dL, BMI ${overrides.bmi.toFixed(1)}, ${overrides.smokingStatus === 'never' ? 'Smoking cessation' : 'Smoking unchanged'}.`
    );
  } catch (error) {
    if (sendMlBridgeError(error, res)) return;
    next(error);
    return;
  }

  if (persist) {
    const simId = newId('sim');
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT INTO simulation (sim_id, assessment_id, label, description, modified_params, original_score, simulated_score, simulated_category, delta, shap_factors, shap_shifts, created_at, model_type, model_version, validation_metrics, inference_source, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      simId,
      assessmentId,
      simResult.label,
      simResult.description,
      JSON.stringify(overrides),
      simResult.originalScore,
      simResult.simulatedScore,
      simResult.simulatedCategory,
      simResult.delta,
      JSON.stringify(simResult.shapFactors),
      JSON.stringify(simResult.shapShifts),
      createdAt,
      simResult.modelType,
      simResult.modelVersion,
      simResult.validationMetrics ? JSON.stringify(simResult.validationMetrics) : null,
      simResult.inferenceSource,
      Number(simResult.isDemo)
    );
    simResult.simId = simId;
    simResult.createdAt = createdAt;
  }

  res.json(simResult);
});

app.get('/api/simulations/:assessmentId', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT s.*
       FROM simulation s
       JOIN risk_assessment ra ON ra.assessment_id = s.assessment_id
       JOIN patient p ON p.patient_id = ra.patient_id
       WHERE s.assessment_id = ? AND p.clinic_id = ?
       ORDER BY s.created_at ASC`
    )
    .all(req.params.assessmentId, req.auth!.clinicId) as Array<{
    sim_id: string;
    assessment_id: string;
    label: string;
    description: string;
    modified_params: string;
    original_score: number;
    simulated_score: number;
    simulated_category: RiskCategory;
    delta: number;
    shap_factors: string;
    shap_shifts: string;
    created_at: string;
    model_type: string;
    model_version: string;
    validation_metrics: string | null;
    inference_source: string;
    is_demo: number;
  }>;

  res.json(
    rows.map((r) => ({
      simId: r.sim_id,
      assessmentId: r.assessment_id,
      label: r.label,
      description: r.description,
      modifiedParams: JSON.parse(r.modified_params),
      originalScore: r.original_score,
      originalCategory: r.original_score >= 60 ? 'High' : r.original_score >= 35 ? 'Medium' : 'Low',
      simulatedScore: r.simulated_score,
      simulatedCategory: r.simulated_category,
      delta: r.delta,
      shapFactors: JSON.parse(r.shap_factors || '[]'),
      shapShifts: JSON.parse(r.shap_shifts || '[]'),
      createdAt: r.created_at,
      modelType: r.model_type,
      modelVersion: r.model_version,
      validationMetrics: r.validation_metrics
        ? (JSON.parse(r.validation_metrics) as Record<string, number>)
        : null,
      inferenceSource: r.inference_source as 'joblib-fastapi' | 'node-fallback' | 'demo-seed' | 'unknown',
      isDemo: Boolean(r.is_demo),
    }))
  );
});

// ==================== REPORTS & PDF DOWNLOAD ====================
app.get('/api/reports', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT
        cr.report_id,
        cr.report_code,
        cr.assessment_id,
        cr.patient_id,
        cr.generated_at,
        p.name AS patient_name,
        p.code AS patient_code,
        p.age,
        p.gender,
        ra.risk_score,
        ra.risk_category,
        ra.model_type,
        ra.model_version,
        ra.validation_metrics,
        ra.inference_source,
        ra.is_demo,
        ra.artifact_hash,
        ra.schema_version,
        ra.model_name,
        ra.model_status,
        ra.scored_at,
        ra.systolic_bp,
        ra.diastolic_bp,
        ra.heart_rate,
        ra.spo2,
        sr.primary_narrative,
        (SELECT s.label || ': ' || s.original_score || '% → ' || s.simulated_score || '% (' || s.delta || '%)'
         FROM simulation s WHERE s.assessment_id = cr.assessment_id ORDER BY s.simulated_score ASC LIMIT 1) AS simulation_summary
      FROM clinical_report cr
      JOIN patient p ON p.patient_id = cr.patient_id
      JOIN risk_assessment ra ON ra.assessment_id = cr.assessment_id
      LEFT JOIN shap_report sr ON sr.assessment_id = cr.assessment_id
      WHERE p.clinic_id = ?
      ORDER BY cr.generated_at DESC`
    )
    .all(req.auth!.clinicId) as Array<{
    report_id: string;
    report_code: string;
    assessment_id: string;
    patient_id: string;
    generated_at: string;
    patient_name: string;
    patient_code: string;
    age: number;
    gender: string;
    risk_score: number;
    risk_category: RiskCategory;
    model_type: string;
    model_version: string;
    validation_metrics: string | null;
    inference_source: string;
    is_demo: number;
    artifact_hash: string | null;
    schema_version: string | null;
    model_name: string | null;
    model_status: string | null;
    scored_at: string | null;
    systolic_bp: number;
    diastolic_bp: number;
    heart_rate: number;
    spo2: number;
    primary_narrative: string;
    simulation_summary: string | null;
  }>;

  res.json(
    rows.map((r) => ({
      reportId: r.report_id,
      reportCode: r.report_code,
      assessmentId: r.assessment_id,
      patientId: r.patient_id,
      patientName: r.patient_name,
      patientCode: r.patient_code,
      modelScore: r.risk_score,
      riskCategory: r.risk_category,
      modelType: r.model_type,
      modelVersion: r.model_version,
      validationMetrics: r.validation_metrics
        ? (JSON.parse(r.validation_metrics) as Record<string, number>)
        : null,
      inferenceSource: r.inference_source as 'joblib-fastapi' | 'node-fallback' | 'demo-seed' | 'unknown',
      isDemo: Boolean(r.is_demo),
      artifactHash: r.artifact_hash,
      schemaVersion: r.schema_version,
      modelName: r.model_name,
      modelStatus: r.model_status,
      scoredAt: r.scored_at,
      generatedAt: r.generated_at,
      topShapSummary: r.primary_narrative,
      simulationSummary: r.simulation_summary,
      vitalsSummary: `${r.age}${r.gender[0]} • BP ${r.systolic_bp}/${r.diastolic_bp} mmHg • HR ${r.heart_rate} bpm • SpO₂ ${r.spo2}%`,
    }))
  );
});

app.get('/api/report/pdf/:assessmentId', requireAuth, (req: AuthenticatedRequest, res) => {
  const owns = db
    .prepare(
      `SELECT ra.assessment_id
       FROM risk_assessment ra
       JOIN patient p ON p.patient_id = ra.patient_id
       WHERE ra.assessment_id = ? AND p.clinic_id = ?`
    )
    .get(req.params.assessmentId, req.auth!.clinicId);

  if (!owns) {
    res.status(404).json({ error: 'Clinical assessment report not found.' });
    return;
  }

  const userRow = db
    .prepare('SELECT full_name FROM users WHERE user_id = ?')
    .get(req.auth!.userId) as { full_name: string } | undefined;

  const ok = streamClinicalReportPdf(req.params.assessmentId, userRow?.full_name ?? 'Demo Clinician', res);
  if (!ok) {
    res.status(404).json({ error: 'Clinical assessment report not found.' });
  }
});

// ==================== VITE / STATIC SERVING ====================
async function startServer() {
  await ensureMlBridgeRunning();
  const port = Number(process.env.PORT || 3000);
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`CardioTwin-H server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CardioTwin-H server:', err);
  process.exit(1);
});
