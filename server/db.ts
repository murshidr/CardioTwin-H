import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { hashPassword } from './auth.ts';
import type {
  ActivityLevel,
  ClinicalParameters,
  RiskCategory,
  SmokingStatus,
} from '../src/types/cardiotwin.ts';

const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'cardiotwin.db');
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

type SqliteDatabase = InstanceType<typeof Database>;

const DEMO_PATIENT_IDS = ['pat-1042', 'pat-1038', 'pat-1035', 'pat-1029', 'pat-1024', 'pat-1019'];
const DEMO_ASSESSMENT_IDS = [
  'asm-1042-may',
  'asm-1042-jul',
  'asm-1042-aug',
  'asm-1042-oct',
  'asm-1042-nov',
  'asm-1038-nov',
  'asm-1035-nov',
  'asm-1029-nov',
  'asm-1024-nov',
  'asm-1019-oct',
];
const DEMO_SIMULATION_IDS = ['sim-1042-a', 'sim-1042-b', 'sim-1042-c'];

export function initSchema(database: SqliteDatabase = db): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS clinic (
      clinic_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      unit_code TEXT NOT NULL,
      subscription_status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      title TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('doctor', 'admin')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (clinic_id) REFERENCES clinic(clinic_id)
    );

    CREATE TABLE IF NOT EXISTS patient (
      patient_id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      contact TEXT NOT NULL,
      history TEXT NOT NULL,
      enrolled_at TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (clinic_id) REFERENCES clinic(clinic_id)
    );

    CREATE TABLE IF NOT EXISTS clinical_parameters (
      param_id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      systolic_bp INTEGER NOT NULL,
      diastolic_bp INTEGER NOT NULL,
      cholesterol INTEGER NOT NULL,
      bmi REAL NOT NULL,
      smoking_status TEXT NOT NULL,
      physical_activity TEXT NOT NULL,
      family_history INTEGER NOT NULL DEFAULT 0,
      thyroid_issue INTEGER NOT NULL DEFAULT 0,
      kidney_issue INTEGER NOT NULL DEFAULT 0,
      copd INTEGER NOT NULL DEFAULT 0,
      chronic_respiratory INTEGER NOT NULL DEFAULT 0,
      diabetes INTEGER NOT NULL DEFAULT 0,
      hypertension INTEGER,
      hdl REAL,
      ldl REAL,
      triglycerides REAL,
      glucose REAL,
      notes TEXT DEFAULT '',
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (patient_id) REFERENCES patient(patient_id)
    );

    CREATE TABLE IF NOT EXISTS sensor_reading (
      reading_id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      heart_rate INTEGER NOT NULL,
      spo2 INTEGER NOT NULL,
      temperature REAL NOT NULL,
      perfusion_index REAL NOT NULL,
      ecg_waveform TEXT NOT NULL,
      rhythm_status TEXT NOT NULL,
      source TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      FOREIGN KEY (patient_id) REFERENCES patient(patient_id)
    );

    CREATE TABLE IF NOT EXISTS risk_assessment (
      assessment_id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      risk_score INTEGER NOT NULL,
      risk_category TEXT NOT NULL CHECK(risk_category IN ('Low', 'Medium', 'High')),
      model_type TEXT NOT NULL,
      model_version TEXT NOT NULL,
      validation_metrics TEXT,
      inference_source TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      systolic_bp INTEGER NOT NULL,
      diastolic_bp INTEGER NOT NULL,
      cholesterol INTEGER NOT NULL,
      bmi REAL NOT NULL,
      smoking_status TEXT NOT NULL,
      physical_activity TEXT NOT NULL,
      heart_rate INTEGER NOT NULL,
      spo2 INTEGER NOT NULL,
      temperature REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (patient_id) REFERENCES patient(patient_id)
    );

    CREATE TABLE IF NOT EXISTS shap_report (
      report_id TEXT PRIMARY KEY,
      assessment_id TEXT NOT NULL UNIQUE,
      feature_contributions TEXT NOT NULL,
      top_factors TEXT NOT NULL,
      primary_narrative TEXT NOT NULL,
      FOREIGN KEY (assessment_id) REFERENCES risk_assessment(assessment_id)
    );

    CREATE TABLE IF NOT EXISTS simulation (
      sim_id TEXT PRIMARY KEY,
      assessment_id TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT NOT NULL,
      modified_params TEXT NOT NULL,
      original_score INTEGER NOT NULL,
      simulated_score INTEGER NOT NULL,
      simulated_category TEXT NOT NULL,
      delta INTEGER NOT NULL,
      shap_factors TEXT NOT NULL,
      shap_shifts TEXT NOT NULL,
      created_at TEXT NOT NULL,
      model_type TEXT NOT NULL,
      model_version TEXT NOT NULL,
      validation_metrics TEXT,
      inference_source TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (assessment_id) REFERENCES risk_assessment(assessment_id)
    );

    CREATE TABLE IF NOT EXISTS clinical_report (
      report_id TEXT PRIMARY KEY,
      report_code TEXT NOT NULL UNIQUE,
      assessment_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      pdf_path TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      FOREIGN KEY (assessment_id) REFERENCES risk_assessment(assessment_id),
      FOREIGN KEY (patient_id) REFERENCES patient(patient_id)
    );
  `);

  // Safe additive schema migrations for existing SQLite databases
  const existingCols = new Set(
    (database.prepare('PRAGMA table_info(clinical_parameters)').all() as Array<{ name: string }>).map(
      (col) => col.name
    )
  );
  const migrations: Array<[string, string]> = [
    ['diabetes', 'ALTER TABLE clinical_parameters ADD COLUMN diabetes INTEGER NOT NULL DEFAULT 0'],
    ['hypertension', 'ALTER TABLE clinical_parameters ADD COLUMN hypertension INTEGER'],
    ['hdl', 'ALTER TABLE clinical_parameters ADD COLUMN hdl REAL'],
    ['ldl', 'ALTER TABLE clinical_parameters ADD COLUMN ldl REAL'],
    ['triglycerides', 'ALTER TABLE clinical_parameters ADD COLUMN triglycerides REAL'],
    ['glucose', 'ALTER TABLE clinical_parameters ADD COLUMN glucose REAL'],
  ];
  for (const [col, sql] of migrations) {
    if (!existingCols.has(col)) {
      database.exec(sql);
    }
  }

  const columnsFor = (table: string) =>
    new Set(
      (database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
        (col) => col.name
      )
    );

  let patientCols = columnsFor('patient');
  if (!patientCols.has('is_demo')) {
    database.exec('ALTER TABLE patient ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');
  }

  let assessmentCols = columnsFor('risk_assessment');
  for (const obsolete of ['rf_score', 'xgb_score', 'logreg_score', 'validation_accuracy']) {
    if (assessmentCols.has(obsolete)) {
      database.exec(`ALTER TABLE risk_assessment DROP COLUMN ${obsolete}`);
    }
  }
  assessmentCols = columnsFor('risk_assessment');
  const assessmentMigrations: Array<[string, string]> = [
    ['model_type', "ALTER TABLE risk_assessment ADD COLUMN model_type TEXT NOT NULL DEFAULT 'Unknown'"],
    ['validation_metrics', 'ALTER TABLE risk_assessment ADD COLUMN validation_metrics TEXT'],
    ['inference_source', "ALTER TABLE risk_assessment ADD COLUMN inference_source TEXT NOT NULL DEFAULT 'unknown'"],
    ['is_demo', 'ALTER TABLE risk_assessment ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0'],
    ['artifact_hash', 'ALTER TABLE risk_assessment ADD COLUMN artifact_hash TEXT'],
    ['schema_version', 'ALTER TABLE risk_assessment ADD COLUMN schema_version TEXT'],
    ['model_name', 'ALTER TABLE risk_assessment ADD COLUMN model_name TEXT'],
    ['model_status', 'ALTER TABLE risk_assessment ADD COLUMN model_status TEXT'],
    ['scored_at', 'ALTER TABLE risk_assessment ADD COLUMN scored_at TEXT'],
  ];
  for (const [column, sql] of assessmentMigrations) {
    if (!assessmentCols.has(column)) database.exec(sql);
  }

  database.exec(`
    UPDATE risk_assessment
    SET model_type = CASE
      WHEN model_version LIKE '%GradientBoostingClassifier%' THEN 'GradientBoostingClassifier'
      ELSE 'Legacy model'
    END
    WHERE model_type = 'Unknown';
    UPDATE risk_assessment
    SET inference_source = CASE
      WHEN model_version LIKE '%.joblib%' THEN 'joblib-fastapi'
      ELSE 'node-fallback'
    END
    WHERE inference_source = 'unknown';
  `);

  const simulationCols = columnsFor('simulation');
  const simulationMigrations: Array<[string, string]> = [
    ['model_type', "ALTER TABLE simulation ADD COLUMN model_type TEXT NOT NULL DEFAULT 'Unknown'"],
    ['model_version', "ALTER TABLE simulation ADD COLUMN model_version TEXT NOT NULL DEFAULT 'Legacy simulation'"],
    ['validation_metrics', 'ALTER TABLE simulation ADD COLUMN validation_metrics TEXT'],
    ['inference_source', "ALTER TABLE simulation ADD COLUMN inference_source TEXT NOT NULL DEFAULT 'unknown'"],
    ['is_demo', 'ALTER TABLE simulation ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0'],
  ];
  for (const [column, sql] of simulationMigrations) {
    if (!simulationCols.has(column)) database.exec(sql);
  }

  database.exec(`
    UPDATE simulation
    SET model_type = COALESCE(
      (SELECT model_type FROM risk_assessment WHERE assessment_id = simulation.assessment_id),
      'Legacy model'
    ),
    model_version = COALESCE(
      (SELECT model_version FROM risk_assessment WHERE assessment_id = simulation.assessment_id),
      'Legacy simulation'
    ),
    validation_metrics = (
      SELECT validation_metrics FROM risk_assessment WHERE assessment_id = simulation.assessment_id
    ),
    inference_source = COALESCE(
      (SELECT inference_source FROM risk_assessment WHERE assessment_id = simulation.assessment_id),
      'unknown'
    )
    WHERE model_type = 'Unknown';
  `);

  const patientPlaceholders = DEMO_PATIENT_IDS.map(() => '?').join(', ');
  const assessmentPlaceholders = DEMO_ASSESSMENT_IDS.map(() => '?').join(', ');
  const simulationPlaceholders = DEMO_SIMULATION_IDS.map(() => '?').join(', ');
  database
    .prepare(`UPDATE patient SET is_demo = 1 WHERE patient_id IN (${patientPlaceholders})`)
    .run(...DEMO_PATIENT_IDS);
  database
    .prepare(`UPDATE risk_assessment SET is_demo = 1 WHERE assessment_id IN (${assessmentPlaceholders})`)
    .run(...DEMO_ASSESSMENT_IDS);
  database
    .prepare(
      `UPDATE simulation SET is_demo = 1, inference_source = 'demo-seed', model_type = 'Demo seed data', model_version = 'CardioTwin-H demo seed data' WHERE sim_id IN (${simulationPlaceholders})`
    )
    .run(...DEMO_SIMULATION_IDS);
  database.exec(`
    UPDATE risk_assessment SET is_demo = 1
    WHERE inference_source IN ('node-fallback', 'demo-seed')
      OR model_version LIKE '%demo%'
      OR model_version LIKE '%manual score%'
      OR model_version LIKE '%override%';
    UPDATE patient SET is_demo = 1
    WHERE EXISTS (
      SELECT 1 FROM risk_assessment
      WHERE risk_assessment.patient_id = patient.patient_id AND risk_assessment.is_demo = 1
    );
    UPDATE simulation SET is_demo = 1, inference_source = 'demo-seed'
    WHERE assessment_id IN (
      SELECT assessment_id FROM risk_assessment WHERE is_demo = 1
    );
  `);
}

export function generateEcgWave(bpm: number, phase = 0): number[] {
  // Single-lead P-QRS-T synthetic waveform (64 samples per window)
  const samples = 64;
  const pts: number[] = [];
  const cyclePeriod = Math.max(18, Math.round((60 / Math.max(45, bpm)) * 32));
  for (let i = 0; i < samples; i++) {
    const pos = ((i + phase) % cyclePeriod) / cyclePeriod;
    let v = 0;
    // P wave
    if (pos > 0.12 && pos < 0.22) {
      v = 0.16 * Math.sin(((pos - 0.12) / 0.1) * Math.PI);
    } else if (pos >= 0.28 && pos < 0.32) {
      // Q dip
      v = -0.15 * ((pos - 0.28) / 0.04);
    } else if (pos >= 0.32 && pos < 0.36) {
      // R spike
      v = 0.95 - Math.abs(pos - 0.34) * 45;
    } else if (pos >= 0.36 && pos < 0.41) {
      // S dip
      v = -0.32 * (1 - (pos - 0.36) / 0.05);
    } else if (pos >= 0.52 && pos < 0.68) {
      // T wave
      v = 0.24 * Math.sin(((pos - 0.52) / 0.16) * Math.PI);
    }
    pts.push(Number(v.toFixed(3)));
  }
  return pts;
}

export function seedInitialData(database: SqliteDatabase = db): void {
  const existingClinic = database.prepare('SELECT clinic_id FROM clinic LIMIT 1').get();
  if (existingClinic) return;

  const clinicId = 'clinic-phc-maduravoyal';
  database.prepare(
    'INSERT INTO clinic (clinic_id, name, address, unit_code, subscription_status) VALUES (?, ?, ?, ?, ?)'
  ).run(
    clinicId,
    'PHC Maduravoyal',
    'Periyar E.V.R. High Road, Maduravoyal, Chennai-95, Tamil Nadu',
    'Unit #02',
    'active'
  );

  const demoPass = process.env.DEMO_USER_PASSCODE;
  if (!demoPass || demoPass.length < 12) {
    throw new Error('Set DEMO_USER_PASSCODE to at least 12 characters before seeding clinic users.');
  }
  const insertUser = database.prepare(
    'INSERT INTO users (user_id, clinic_id, username, email, full_name, title, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertUser.run(
    'user-doc-1',
    clinicId,
    'demo.doctor',
    'demo.doctor@example.invalid',
    'Demo Clinician',
    'Medical Officer',
    hashPassword(demoPass),
    'doctor',
    '2026-04-10T09:00:00Z'
  );
  insertUser.run(
    'user-admin-1',
    clinicId,
    'demo.admin',
    'demo.admin@example.invalid',
    'Demo Administrator',
    'Clinic Administrator',
    hashPassword(demoPass),
    'admin',
    '2026-04-10T09:00:00Z'
  );

  interface SeedPatient {
    id: string;
    code: string;
    name: string;
    age: number;
    gender: 'Male' | 'Female';
    contact: string;
    history: string;
    enrolled: string;
    visits: Array<{
      assessmentId: string;
      reportCode: string;
      date: string;
      sbp: number;
      dbp: number;
      chol: number;
      bmi: number;
      smoking: SmokingStatus;
      activity: ActivityLevel;
      family: boolean;
      hr: number;
      spo2: number;
      temp: number;
      overrideScore?: number;
    }>;
  }

  const seedPatients: SeedPatient[] = [
    {
      id: 'pat-1042',
      code: '#CT-1042',
      name: 'Demo Patient 1042',
      age: 54,
      gender: 'Male',
      contact: '',
      history: 'Paternal CAD (age 52) • No COPD / Thyroid',
      enrolled: '2026-05-14T10:15:00Z',
      visits: [
        {
          assessmentId: 'asm-1042-may',
          reportCode: '#RPT-0514',
          date: '2026-05-14T10:30:00Z',
          sbp: 136,
          dbp: 86,
          chol: 218,
          bmi: 28.2,
          smoking: 'current',
          activity: 'sedentary',
          family: true,
          hr: 73,
          spo2: 98,
          temp: 36.7,
          overrideScore: 52,
        },
        {
          assessmentId: 'asm-1042-jul',
          reportCode: '#RPT-0709',
          date: '2026-07-09T11:05:00Z',
          sbp: 140,
          dbp: 88,
          chol: 224,
          bmi: 28.5,
          smoking: 'current',
          activity: 'sedentary',
          family: true,
          hr: 74,
          spo2: 98,
          temp: 36.7,
          overrideScore: 55,
        },
        {
          assessmentId: 'asm-1042-aug',
          reportCode: '#RPT-0818',
          date: '2026-08-18T11:20:00Z',
          sbp: 142,
          dbp: 88,
          chol: 232,
          bmi: 28.8,
          smoking: 'current',
          activity: 'sedentary',
          family: true,
          hr: 74,
          spo2: 98,
          temp: 36.8,
          overrideScore: 57,
        },
        {
          assessmentId: 'asm-1042-oct',
          reportCode: '#RPT-1006',
          date: '2026-10-06T10:45:00Z',
          sbp: 148,
          dbp: 92,
          chol: 240,
          bmi: 29.1,
          smoking: 'current',
          activity: 'sedentary',
          family: true,
          hr: 76,
          spo2: 97,
          temp: 36.8,
          overrideScore: 62,
        },
        {
          assessmentId: 'asm-1042-nov',
          reportCode: '#RPT-1112',
          date: '2026-11-12T12:24:08Z',
          sbp: 154,
          dbp: 94,
          chol: 248,
          bmi: 29.4,
          smoking: 'current',
          activity: 'sedentary',
          family: true,
          hr: 78,
          spo2: 97,
          temp: 36.8,
          overrideScore: 68,
        },
      ],
    },
    {
      id: 'pat-1038',
      code: '#CT-1038',
      name: 'Demo Patient 1038',
      age: 61,
      gender: 'Male',
      contact: '',
      history: 'Hypertension (6 yrs) • Mild Renal Insufficiency',
      enrolled: '2026-06-02T09:20:00Z',
      visits: [
        {
          assessmentId: 'asm-1038-nov',
          reportCode: '#RPT-1110',
          date: '2026-11-10T10:15:00Z',
          sbp: 162,
          dbp: 98,
          chol: 264,
          bmi: 30.8,
          smoking: 'current',
          activity: 'sedentary',
          family: true,
          hr: 84,
          spo2: 96,
          temp: 36.9,
          overrideScore: 74,
        },
      ],
    },
    {
      id: 'pat-1035',
      code: '#CT-1035',
      name: 'Demo Patient 1035',
      age: 49,
      gender: 'Female',
      contact: '',
      history: 'Hypothyroidism (managed) • Gestational HTN history',
      enrolled: '2026-07-12T11:00:00Z',
      visits: [
        {
          assessmentId: 'asm-1035-nov',
          reportCode: '#RPT-1108',
          date: '2026-11-08T14:30:00Z',
          sbp: 138,
          dbp: 86,
          chol: 222,
          bmi: 26.8,
          smoking: 'never',
          activity: 'moderate',
          family: true,
          hr: 74,
          spo2: 98,
          temp: 36.6,
          overrideScore: 46,
        },
      ],
    },
    {
      id: 'pat-1029',
      code: '#CT-1029',
      name: 'Demo Patient 1029',
      age: 57,
      gender: 'Female',
      contact: '',
      history: 'No smoking • Maternal hypertension',
      enrolled: '2026-06-20T09:45:00Z',
      visits: [
        {
          assessmentId: 'asm-1029-nov',
          reportCode: '#RPT-1104',
          date: '2026-11-04T09:50:00Z',
          sbp: 134,
          dbp: 84,
          chol: 210,
          bmi: 25.9,
          smoking: 'never',
          activity: 'moderate',
          family: false,
          hr: 71,
          spo2: 98,
          temp: 36.7,
          overrideScore: 42,
        },
      ],
    },
    {
      id: 'pat-1024',
      code: '#CT-1024',
      name: 'Demo Patient 1024',
      age: 39,
      gender: 'Male',
      contact: '',
      history: 'Annual preventive screening • Physically active',
      enrolled: '2026-08-05T15:10:00Z',
      visits: [
        {
          assessmentId: 'asm-1024-nov',
          reportCode: '#RPT-1101',
          date: '2026-11-01T11:10:00Z',
          sbp: 118,
          dbp: 76,
          chol: 174,
          bmi: 22.8,
          smoking: 'never',
          activity: 'active',
          family: false,
          hr: 66,
          spo2: 99,
          temp: 36.6,
          overrideScore: 19,
        },
      ],
    },
    {
      id: 'pat-1019',
      code: '#CT-1019',
      name: 'Demo Patient 1019',
      age: 42,
      gender: 'Female',
      contact: '',
      history: 'No comorbidities • Non-smoker',
      enrolled: '2026-07-28T10:00:00Z',
      visits: [
        {
          assessmentId: 'asm-1019-oct',
          reportCode: '#RPT-1028',
          date: '2026-10-28T16:15:00Z',
          sbp: 122,
          dbp: 78,
          chol: 184,
          bmi: 23.4,
          smoking: 'never',
          activity: 'active',
          family: false,
          hr: 69,
          spo2: 98,
          temp: 36.7,
          overrideScore: 24,
        },
      ],
    },
  ];

  const insertPatient = database.prepare(
    'INSERT INTO patient (patient_id, clinic_id, code, name, age, gender, contact, history, enrolled_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertParams = database.prepare(
    'INSERT INTO clinical_parameters (param_id, patient_id, systolic_bp, diastolic_bp, cholesterol, bmi, smoking_status, physical_activity, family_history, thyroid_issue, kidney_issue, copd, chronic_respiratory, notes, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertReading = database.prepare(
    'INSERT INTO sensor_reading (reading_id, patient_id, heart_rate, spo2, temperature, perfusion_index, ecg_waveform, rhythm_status, source, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertAssessment = database.prepare(
    'INSERT INTO risk_assessment (assessment_id, patient_id, risk_score, risk_category, model_type, model_version, validation_metrics, inference_source, is_demo, systolic_bp, diastolic_bp, cholesterol, bmi, smoking_status, physical_activity, heart_rate, spo2, temperature, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertShap = database.prepare(
    'INSERT INTO shap_report (report_id, assessment_id, feature_contributions, top_factors, primary_narrative) VALUES (?, ?, ?, ?, ?)'
  );
  const insertReport = database.prepare(
    'INSERT INTO clinical_report (report_id, report_code, assessment_id, patient_id, pdf_path, generated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  for (const p of seedPatients) {
    insertPatient.run(
      p.id,
      clinicId,
      p.code,
      p.name,
      p.age,
      p.gender,
      p.contact,
      p.history,
      p.enrolled,
      1
    );

    for (const v of p.visits) {
      const finalScore = v.overrideScore ?? 25;
      const finalCategory: RiskCategory =
        finalScore >= 60 ? 'High' : finalScore >= 35 ? 'Medium' : 'Low';
      const demoPrediction = {
        modelScore: finalScore,
        riskCategory: finalCategory,
        modelType: 'Demo seed data',
        modelVersion: 'CardioTwin-H demo seed data (manual score)',
        inferenceSource: 'demo-seed' as const,
        shapFactors: [] as Array<unknown>,
        primaryNarrative: 'Seed-only demonstration score. Not a model prediction.',
      };

      insertParams.run(
        `prm-${v.assessmentId}`,
        p.id,
        v.sbp,
        v.dbp,
        v.chol,
        v.bmi,
        v.smoking,
        v.activity,
        v.family ? 1 : 0,
        p.id === 'pat-1035' ? 1 : 0,
        p.id === 'pat-1038' ? 1 : 0,
        0,
        0,
        'Recorded during outpatient consultation',
        v.date
      );

      insertReading.run(
        `rd-${v.assessmentId}`,
        p.id,
        v.hr,
        v.spo2,
        v.temp,
        0.14,
        JSON.stringify(generateEcgWave(v.hr)),
        v.hr > 100 ? 'Sinus Tachycardia' : 'Normal Sinus Rhythm',
        'raspberry-pi-4',
        v.date
      );

      insertAssessment.run(
        v.assessmentId,
        p.id,
        finalScore,
        finalCategory,
        demoPrediction.modelType,
        demoPrediction.modelVersion,
        null,
        demoPrediction.inferenceSource,
        1,
        v.sbp,
        v.dbp,
        v.chol,
        v.bmi,
        v.smoking,
        v.activity,
        v.hr,
        v.spo2,
        v.temp,
        v.date
      );

      insertShap.run(
        `shp-${v.assessmentId}`,
        v.assessmentId,
        JSON.stringify(demoPrediction.shapFactors),
        JSON.stringify(demoPrediction.shapFactors.slice(0, 3)),
        demoPrediction.primaryNarrative
      );

      insertReport.run(
        `rep-${v.assessmentId}`,
        v.reportCode,
        v.assessmentId,
        p.id,
        `/api/report/pdf/${v.assessmentId}`,
        v.date
      );
    }
  }

  const presetPlans = [
    {
      id: 'sim-1042-a',
      label: 'Plan A: Antihypertensive',
      description: 'Reduces systolic BP from 154 to 130 mmHg; smoking and cholesterol unchanged.',
      overrides: { systolicBp: 130, cholesterol: 248, bmi: 29.4, smokingStatus: 'current' as const, physicalActivity: 'sedentary' as const },
      overrideSimScore: 53,
    },
    {
      id: 'sim-1042-b',
      label: 'Plan B: Smoking + Diet',
      description: 'Smoking cessation plus BMI reduction from 29.4 to 26.0 kg/m².',
      overrides: { systolicBp: 154, cholesterol: 248, bmi: 26.0, smokingStatus: 'never' as const, physicalActivity: 'moderate' as const },
      overrideSimScore: 47,
    },
    {
      id: 'sim-1042-c',
      label: 'Plan C: Combined Care',
      description: 'BP 126 mmHg, cholesterol 190 mg/dL, BMI 25.5 kg/m², and smoking cessation.',
      overrides: { systolicBp: 126, cholesterol: 190, bmi: 25.5, smokingStatus: 'never' as const, physicalActivity: 'moderate' as const },
      overrideSimScore: 31,
    },
  ];

  const insertSim = database.prepare(
    'INSERT INTO simulation (sim_id, assessment_id, label, description, modified_params, original_score, simulated_score, simulated_category, delta, shap_factors, shap_shifts, created_at, model_type, model_version, validation_metrics, inference_source, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );

  for (const plan of presetPlans) {
    const simScore = plan.overrideSimScore;
    const simCategory: RiskCategory = simScore >= 60 ? 'High' : simScore >= 35 ? 'Medium' : 'Low';
    const delta = simScore - 68;
    const simResult = {
      modelType: 'Demo seed data',
      modelVersion: 'CardioTwin-H demo seed data (manual score)',
      inferenceSource: 'demo-seed' as const,
      shapFactors: [] as Array<unknown>,
      shapShifts: [] as Array<unknown>,
    };

    insertSim.run(
      plan.id,
      'asm-1042-nov',
      plan.label,
      plan.description,
      JSON.stringify(plan.overrides),
      68,
      simScore,
      simCategory,
      delta,
      JSON.stringify(simResult.shapFactors),
      JSON.stringify(simResult.shapShifts),
      '2026-11-12T12:28:00Z',
      simResult.modelType,
      simResult.modelVersion,
      null,
      simResult.inferenceSource,
      1
    );
  }
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function saveClinicalParametersRow(params: ClinicalParameters): string {
  const paramId = newId('prm');
  db.prepare(
    'INSERT INTO clinical_parameters (param_id, patient_id, systolic_bp, diastolic_bp, cholesterol, bmi, smoking_status, physical_activity, family_history, thyroid_issue, kidney_issue, copd, chronic_respiratory, diabetes, hypertension, hdl, ldl, triglycerides, glucose, notes, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    paramId,
    params.patientId,
    params.systolicBp,
    params.diastolicBp,
    params.cholesterol,
    params.bmi,
    params.smokingStatus,
    params.physicalActivity,
    params.familyHistory ? 1 : 0,
    params.thyroidIssue ? 1 : 0,
    params.kidneyIssue ? 1 : 0,
    params.copd ? 1 : 0,
    params.chronicRespiratory ? 1 : 0,
    params.diabetes ? 1 : 0,
    params.hypertension == null ? null : params.hypertension ? 1 : 0,
    params.hdl ?? null,
    params.ldl ?? null,
    params.triglycerides ?? null,
    params.glucose ?? null,
    params.notes ?? '',
    new Date().toISOString()
  );
  return paramId;
}
