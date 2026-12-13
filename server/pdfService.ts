import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import { db } from './db.ts';
import type { ShapFactor } from '../src/types/cardiotwin.ts';

interface AssessmentRow {
  assessment_id: string;
  patient_id: string;
  risk_score: number;
  risk_category: string;
  model_type: string;
  model_version: string;
  validation_metrics: string | null;
  inference_source: string;
  is_demo: number;
  systolic_bp: number;
  diastolic_bp: number;
  cholesterol: number;
  bmi: number;
  smoking_status: string;
  physical_activity: string;
  heart_rate: number;
  spo2: number;
  temperature: number;
  created_at: string;
  patient_name: string;
  patient_code: string;
  age: number;
  gender: string;
  history: string;
  clinic_name: string;
  clinic_address: string;
  unit_code: string;
  feature_contributions: string;
  primary_narrative: string;
  artifact_hash: string | null;
  schema_version: string | null;
  model_name: string | null;
  model_status: string | null;
  scored_at: string | null;
}

export function streamClinicalReportPdf(
  assessmentId: string,
  doctorName: string,
  res: Response
): boolean {
  const row = db
    .prepare(
      `SELECT
        ra.*,
        p.name AS patient_name,
        p.code AS patient_code,
        p.age,
        p.gender,
        p.history,
        c.name AS clinic_name,
        c.address AS clinic_address,
        c.unit_code,
        sr.feature_contributions,
        sr.primary_narrative
      FROM risk_assessment ra
      JOIN patient p ON p.patient_id = ra.patient_id
      JOIN clinic c ON c.clinic_id = p.clinic_id
      LEFT JOIN shap_report sr ON sr.assessment_id = ra.assessment_id
      WHERE ra.assessment_id = ?`
    )
    .get(assessmentId) as AssessmentRow | undefined;

  if (!row) return false;

  const sims = db
    .prepare(
      'SELECT * FROM simulation WHERE assessment_id = ? ORDER BY created_at DESC LIMIT 3'
    )
    .all(assessmentId) as Array<{
    label: string;
    description: string;
    original_score: number;
    simulated_score: number;
    simulated_category: string;
    delta: number;
  }>;

  const reportRow = db
    .prepare('SELECT report_code FROM clinical_report WHERE assessment_id = ? LIMIT 1')
    .get(assessmentId) as { report_code: string } | undefined;

  const reportCode = reportRow?.report_code ?? `#RPT-${assessmentId.slice(-4).toUpperCase()}`;
  const cleanFileCode = reportCode.replace(/[^A-Za-z0-9_-]/g, '');
  const cleanPatientCode = row.patient_code.replace(/[^A-Za-z0-9_-]/g, '');
  const validationMetrics: Record<string, number> | null = row.validation_metrics
    ? (JSON.parse(row.validation_metrics) as Record<string, number>)
    : null;
  const validationSummary = validationMetrics
    ? Object.entries(validationMetrics)
        .map(([name, value]) => `${name}: ${value}`)
        .join(', ')
    : 'not available';

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${cleanFileCode}-${cleanPatientCode}.pdf"`);

  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  doc.pipe(res);

  // Header Banner — BFT × CardioTwin-H Dark Charcoal & Lime Accent
  doc.rect(48, 48, 499, 76).fill('#1A1C1A');
  doc.rect(48, 48, 499, 4).fill('#BBE829');

  const darkLogoPath = path.join(process.cwd(), 'public', 'assets', 'bft-cardiotwin-dark.png');
  if (fs.existsSync(darkLogoPath)) {
    doc.image(darkLogoPath, 64, 62, { height: 24 });
    doc
      .fillColor('#E2E3DF')
      .fontSize(13)
      .font('Helvetica-Bold')
      .text('Clinical Summary Report', 260, 67, { width: 272, align: 'right' });
  } else {
    doc
      .fillColor('#BBE829')
      .fontSize(18)
      .font('Helvetica-Bold')
      .text('BFT  |  CardioTwin-H Clinical Summary Report', 64, 64);
  }

  doc
    .fontSize(9.5)
    .font('Helvetica')
    .fillColor('#C4C9AE')
    .text(
      `CardioTwin-H by BFT  •  ${row.clinic_name} (${row.unit_code})  •  Attending: ${doctorName}  •  ${reportCode}`,
      64,
      98
    );

  // Date & Patient Demographics
  let y = 144;
  doc.fillColor('#1A1C1A').fontSize(12).font('Helvetica-Bold').text('Patient Identification & Consultation Vitals', 48, y);
  y += 18;
  doc.rect(48, y, 499, 68).fill('#F4F4F0');

  doc.fillColor('#1A1C1A').fontSize(10).font('Helvetica-Bold').text(`Patient ${row.patient_code}`, 62, y + 12);
  doc
    .font('Helvetica')
    .fillColor('#444934')
    .text(`${row.age} yrs, ${row.gender}  •  Date: ${new Date(row.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`, 62, y + 28);
  doc.text(`Clinical History: ${row.history}`, 62, y + 44);

  // Vitals summary right column
  doc
    .font('Helvetica-Bold')
    .fillColor('#506600')
    .text(`BP: ${row.systolic_bp}/${row.diastolic_bp} mmHg  |  HR: ${row.heart_rate} bpm  |  SpO2: ${row.spo2}%`, 315, y + 12);
  doc
    .font('Helvetica')
    .fillColor('#444934')
    .text(`Cholesterol: ${row.cholesterol} mg/dL  |  BMI: ${row.bmi.toFixed(1)} kg/m2  |  Temp: ${row.temperature.toFixed(1)} C`, 315, y + 28);
  doc.text(`Smoking: ${row.smoking_status}  |  Activity: ${row.physical_activity}`, 315, y + 44);

  y += 88;

  // Model risk score card
  const tierBg =
    row.risk_category === 'High' ? '#FFDAD6' : row.risk_category === 'Medium' ? '#FFDDB6' : '#C4EED0';
  const tierFg =
    row.risk_category === 'High' ? '#93000A' : row.risk_category === 'Medium' ? '#855300' : '#146C2E';

  doc.rect(48, y, 499, 64).fill(tierBg);
  doc.fillColor(tierFg).fontSize(11).font('Helvetica-Bold').text('CardioTwin-H Priority Index', 62, y + 12);
  doc.fontSize(24).text(`${row.risk_score}%  (${row.risk_category === 'Low' ? 'Not flagged' : 'Flagged for further assessment'})`, 62, y + 28);
  doc
    .fontSize(9)
    .font('Helvetica')
    .fillColor('#1A1C1A')
    .text(
      `Model: ${row.model_name ?? row.model_type} ${row.model_version}\nFamily: ${row.model_type} • Status: ${row.model_status ?? 'research baseline'}\nArtifact SHA-256: ${(row.artifact_hash ?? 'not available').slice(0, 16)}\nSchema: ${row.schema_version ?? 'not available'} • Scored: ${row.scored_at ?? row.created_at}\nValidation metrics: ${validationSummary}${row.is_demo ? '\nDemo data' : ''}`,
      290,
      y + 16
    );

  y += 84;

  // SHAP Explainability Section
  doc.fillColor('#1A1C1A').fontSize(12).font('Helvetica-Bold').text('SHAP Feature Attribution & Clinical Narrative', 48, y);
  y += 18;
  doc.fontSize(10).font('Helvetica').fillColor('#444934').text(row.primary_narrative, 48, y, { width: 499 });
  y += 30;

  let shapFactors: ShapFactor[] = [];
  try {
    shapFactors = JSON.parse(row.feature_contributions || '[]') as ShapFactor[];
  } catch {
    shapFactors = [];
  }

  for (const factor of shapFactors.slice(0, 5)) {
    doc.rect(48, y, 499, 38).fill('#F4F4F0');
    doc.fillColor('#1A1C1A').fontSize(10).font('Helvetica-Bold').text(factor.label, 60, y + 8);
    const sign = factor.shapValue >= 0 ? '+' : '';
    doc
      .fillColor(factor.shapValue >= 0 ? '#BA1A1A' : '#506600')
      .text(`${sign}${factor.shapValue.toFixed(2)} risk`, 460, y + 8, { width: 75, align: 'right' });
    doc.fillColor('#444934').fontSize(9).font('Helvetica').text(factor.narrative, 60, y + 22, { width: 475 });
    y += 44;
  }

  // Simulation Comparisons
  if (sims.length > 0) {
    y += 8;
    doc.fillColor('#1A1C1A').fontSize(12).font('Helvetica-Bold').text('Simulated What-If Intervention Pathways', 48, y);
    y += 18;

    for (const sim of sims) {
      if (y > 720) break;
      doc.rect(48, y, 499, 38).fill('#EEF6FA');
      doc.fillColor('#2E647F').fontSize(10).font('Helvetica-Bold').text(sim.label, 60, y + 8);
      const deltaSign = sim.delta > 0 ? '+' : '';
      doc
        .fillColor(sim.delta <= 0 ? '#146C2E' : '#BA1A1A')
        .text(`${sim.original_score}% -> ${sim.simulated_score}% (${deltaSign}${sim.delta}%) [${sim.simulated_category}]`, 320, y + 8, {
          width: 215,
          align: 'right',
        });
      doc.fillColor('#444934').fontSize(9).font('Helvetica').text(sim.description, 60, y + 22, { width: 475 });
      y += 44;
    }
  }

  // Footer
  doc
    .fontSize(8)
    .fillColor('#747962')
    .text(
      `CardioTwin-H by BFT  •  Clinical Decision Support Prototype (${row.clinic_address})  •  ISO 14971 Aligned Clinical Summary.`,
      48,
      775,
      { width: 499, align: 'center' }
    );

  doc.end();
  return true;
}
