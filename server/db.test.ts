import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';

test('seeded score overrides and their related records are marked as demo data', async () => {
  const originalCwd = process.cwd();
  const originalDemoPasscode = process.env.DEMO_USER_PASSCODE;
  process.env.DEMO_USER_PASSCODE = 'test-demo-passcode-2026';
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardiotwin-db-test-'));
  process.chdir(tempDir);

  let applicationDb: Database.Database | undefined;
  const testDb = new Database(':memory:');
  try {
    const { db, initSchema, seedInitialData } = await import('./db.ts');
    applicationDb = db;
    initSchema(testDb);
    seedInitialData(testDb);

    testDb.prepare(
      'INSERT INTO patient (patient_id, clinic_id, code, name, age, gender, contact, history, enrolled_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('legacy-patient', 'clinic-phc-maduravoyal', '#CT-LEGACY', 'Legacy Patient', 50, 'Other', '', '', '2026-01-01', 0);
    testDb.prepare(
      'INSERT INTO risk_assessment (assessment_id, patient_id, risk_score, risk_category, model_type, model_version, validation_metrics, inference_source, is_demo, systolic_bp, diastolic_bp, cholesterol, bmi, smoking_status, physical_activity, heart_rate, spo2, temperature, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('legacy-assessment', 'legacy-patient', 58, 'Medium', 'Legacy model', 'old-node-model', null, 'node-fallback', 0, 130, 80, 200, 25, 'never', 'moderate', 72, 98, 36.7, '2026-01-01');
    testDb.prepare(
      'INSERT INTO simulation (sim_id, assessment_id, label, description, modified_params, original_score, simulated_score, simulated_category, delta, shap_factors, shap_shifts, created_at, model_type, model_version, validation_metrics, inference_source, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('legacy-simulation', 'legacy-assessment', 'Legacy plan', '', '{}', 58, 50, 'Medium', -8, '[]', '[]', '2026-01-01', 'Legacy model', 'old-node-model', null, 'node-fallback', 0);
    testDb.exec(`
      ALTER TABLE risk_assessment ADD COLUMN rf_score INTEGER;
      ALTER TABLE risk_assessment ADD COLUMN xgb_score INTEGER;
      ALTER TABLE risk_assessment ADD COLUMN logreg_score INTEGER;
      ALTER TABLE risk_assessment ADD COLUMN validation_accuracy REAL;
      UPDATE risk_assessment SET rf_score = 58, xgb_score = 58, logreg_score = 58, validation_accuracy = 84.2 WHERE assessment_id = 'legacy-assessment';
    `);
    initSchema(testDb);

    const assessment = testDb
      .prepare(
        'SELECT model_version, inference_source, is_demo FROM risk_assessment WHERE assessment_id = ?'
      )
      .get('asm-1042-may') as
      | { model_version: string; inference_source: string; is_demo: number }
      | undefined;
    assert.ok(assessment);
    assert.match(assessment.model_version, /manual score/);
    assert.equal(assessment.inference_source, 'demo-seed');
    assert.equal(assessment.is_demo, 1);

    const patient = testDb
      .prepare('SELECT is_demo FROM patient WHERE patient_id = ?')
      .get('pat-1042') as { is_demo: number };
    assert.equal(patient.is_demo, 1);

    const simulation = testDb
      .prepare('SELECT is_demo FROM simulation WHERE sim_id = ?')
      .get('sim-1042-a') as { is_demo: number };
    assert.equal(simulation.is_demo, 1);

    const migratedAssessment = testDb
      .prepare('SELECT risk_score, is_demo FROM risk_assessment WHERE assessment_id = ?')
      .get('legacy-assessment') as { risk_score: number; is_demo: number };
    assert.deepEqual(migratedAssessment, { risk_score: 58, is_demo: 1 });
    const migratedPatient = testDb
      .prepare('SELECT is_demo FROM patient WHERE patient_id = ?')
      .get('legacy-patient') as { is_demo: number };
    assert.equal(migratedPatient.is_demo, 1);
    const migratedSimulation = testDb
      .prepare('SELECT is_demo FROM simulation WHERE sim_id = ?')
      .get('legacy-simulation') as { is_demo: number };
    assert.equal(migratedSimulation.is_demo, 1);
    const assessmentColumns = testDb
      .prepare('PRAGMA table_info(risk_assessment)')
      .all() as Array<{ name: string }>;
    assert.equal(
      assessmentColumns.some(({ name }) => ['rf_score', 'xgb_score', 'logreg_score', 'validation_accuracy'].includes(name)),
      false
    );
  } finally {
    testDb.close();
    applicationDb?.close();
    process.chdir(originalCwd);
    if (originalDemoPasscode === undefined) delete process.env.DEMO_USER_PASSCODE;
    else process.env.DEMO_USER_PASSCODE = originalDemoPasscode;
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
