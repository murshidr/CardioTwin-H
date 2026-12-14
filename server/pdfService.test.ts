import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { Response } from 'express';
import { test } from 'node:test';
import type { ShapFactor } from '../src/types/cardiotwin.ts';

class PdfResponse extends PassThrough {
  setHeader(_name: string, _value: string): this {
    return this;
  }
}

async function renderPdf(
  assessmentId: string,
  streamClinicalReportPdf: (assessmentId: string, doctorName: string, res: Response) => boolean
): Promise<Buffer> {
  const response = new PdfResponse();
  const chunks: Buffer[] = [];
  response.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<void>((resolve, reject) => {
    response.once('finish', resolve);
    response.once('error', reject);
  });
  assert.equal(streamClinicalReportPdf(assessmentId, 'Synthetic Clinician', response as unknown as Response), true);
  await finished;
  return Buffer.concat(chunks);
}

test('clinical summary stays two pages and adds a page only when scenarios overflow', async () => {
  const originalDataDir = process.env.DATA_DIR;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardiotwin-pdf-test-'));
  process.env.DATA_DIR = tempDir;

  let applicationDb: import('better-sqlite3').Database | undefined;
  try {
    const { db, initSchema } = await import('./db.ts');
    const { streamClinicalReportPdf } = await import('./pdfService.ts');
    applicationDb = db;
    initSchema(db);

    const now = '2026-12-14T00:00:00.000Z';
    db.prepare('INSERT INTO clinic (clinic_id, name, address, unit_code) VALUES (?, ?, ?, ?)').run(
      'synthetic-clinic',
      'Synthetic Clinic',
      'Not recorded',
      'TEST'
    );
    db.prepare(
      'INSERT INTO patient (patient_id, clinic_id, code, name, age, gender, contact, history, enrolled_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      'synthetic-patient',
      'synthetic-clinic',
      'CTH-SYNTHETIC',
      'Synthetic Test Patient',
      48,
      'Other',
      '',
      'Synthetic PDF validation only',
      now,
      0
    );
    db.prepare(
      `INSERT INTO risk_assessment (
        assessment_id, patient_id, risk_score, risk_category, model_type, model_version,
        validation_metrics, inference_source, is_demo, systolic_bp, diastolic_bp, cholesterol,
        bmi, smoking_status, physical_activity, heart_rate, spo2, temperature, created_at,
        artifact_hash, schema_version, model_name, model_status, scored_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'synthetic-assessment',
      'synthetic-patient',
      48,
      'Medium',
      'SyntheticClassifier',
      'smoke-test-v1',
      null,
      'joblib-fastapi',
      0,
      128,
      82,
      198,
      25.2,
      'never',
      'moderate',
      74,
      98,
      36.7,
      now,
      'a'.repeat(64),
      'test-schema-v1',
      'Synthetic Model',
      'research baseline',
      now
    );
    const factors: ShapFactor[] = [
      {
        feature: 'synthetic_feature_a',
        label: 'Synthetic input A',
        displayValue: 'test',
        shapValue: 0.3,
        direction: 'increasing',
        narrative: 'Synthetic attribution text.',
        barPct: 50,
      },
      {
        feature: 'synthetic_feature_b',
        label: 'Synthetic input B',
        displayValue: 'test',
        shapValue: -0.2,
        direction: 'decreasing',
        narrative: 'Another synthetic attribution.',
        barPct: 30,
      },
    ];
    db.prepare(
      'INSERT INTO shap_report (report_id, assessment_id, feature_contributions, top_factors, primary_narrative) VALUES (?, ?, ?, ?, ?)'
    ).run(
      'synthetic-shap',
      'synthetic-assessment',
      JSON.stringify(factors),
      '[]',
      'Synthetic summary for PDF layout validation.'
    );
    db.prepare(
      'INSERT INTO clinical_report (report_id, report_code, assessment_id, patient_id, pdf_path, generated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'synthetic-report-id',
      'RPT-SYNTHETIC',
      'synthetic-assessment',
      'synthetic-patient',
      '/synthetic',
      now
    );

    const twoPagePdf = await renderPdf('synthetic-assessment', streamClinicalReportPdf);
    const countPages = (pdf: Buffer) =>
      (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
    assert.equal(countPages(twoPagePdf), 2);
    assert.ok(twoPagePdf.length < 1024 * 1024);
    assert.ok(twoPagePdf.toString('latin1').includes('/Title'));
    assert.match(twoPagePdf.toString('latin1'), /\/FontFile[23]/);

    const insertScenario = db.prepare(
      `INSERT INTO simulation (
        sim_id, assessment_id, label, description, modified_params, original_score,
        simulated_score, simulated_category, delta, shap_factors, shap_shifts,
        created_at, model_type, model_version, validation_metrics, inference_source, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (let index = 0; index < 7; index += 1) {
      insertScenario.run(
        `synthetic-scenario-${index}`,
        'synthetic-assessment',
        `Synthetic scenario ${index + 1}`,
        'Synthetic layout check; not a treatment recommendation.',
        '{}',
        48,
        47 - index,
        'Medium',
        -1 - index,
        '[]',
        '[]',
        new Date(Date.parse(now) + index * 1000).toISOString(),
        'SyntheticClassifier',
        'smoke-test-v1',
        null,
        'joblib-fastapi',
        0
      );
    }

    const overflowPdf = await renderPdf('synthetic-assessment', streamClinicalReportPdf);
    assert.equal(countPages(overflowPdf), 3);
    assert.ok(overflowPdf.length < 1024 * 1024);
  } finally {
    applicationDb?.close();
    if (originalDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = originalDataDir;
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
