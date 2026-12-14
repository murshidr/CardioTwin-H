import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import { db } from './db.ts';
import type { ShapFactor } from '../src/types/cardiotwin.ts';

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 51;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const COLORS = {
  charcoal: '#222222',
  lime: '#C6E827',
  teal: '#1F5F7A',
  red: '#C0392B',
  grey: '#F4F6F8',
  line: '#D9DEE3',
  text: '#222222',
  muted: '#5C6670',
  white: '#FFFFFF',
};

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
  feature_contributions: string | null;
  primary_narrative: string | null;
  artifact_hash: string | null;
  schema_version: string | null;
  model_name: string | null;
  model_status: string | null;
  scored_at: string | null;
}

interface SavedScenario {
  label: string;
  description: string;
  original_score: number;
  simulated_score: number;
  simulated_category: string;
  delta: number;
  is_demo: number;
}

interface ReportRecord {
  report_id: string;
  report_code: string;
  generated_at: string;
}

interface Measurement {
  parameter: string;
  value: string;
  unit: string;
  source: string;
  missing: string;
}

function formatIstDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Date not recorded';
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date)} IST`;
}

function isShapFactor(factor: unknown): factor is ShapFactor {
  if (typeof factor !== 'object' || factor === null) return false;
  const candidate = factor as Record<string, unknown>;
  return (
    typeof candidate.feature === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.displayValue === 'string' &&
    typeof candidate.shapValue === 'number' &&
    Number.isFinite(candidate.shapValue) &&
    (candidate.direction === 'increasing' || candidate.direction === 'decreasing') &&
    typeof candidate.narrative === 'string' &&
    typeof candidate.barPct === 'number' &&
    Number.isFinite(candidate.barPct)
  );
}

function parseShapFactors(value: string | null): ShapFactor[] {
  if (!value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Stored SHAP contributions are not valid JSON.');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('Stored SHAP contributions must be an array.');
  }
  if (!parsed.every(isShapFactor)) {
    throw new Error('Stored SHAP contributions contain an invalid factor.');
  }
  return parsed;
}

function parseValidationMetrics(value: string | null): Record<string, number> | null {
  if (!value) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Stored validation metrics are not valid JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Stored validation metrics must be an object.');
  }
  const metrics: Record<string, number> = {};
  for (const [name, metric] of Object.entries(parsed)) {
    if (typeof metric !== 'number' || !Number.isFinite(metric)) {
      throw new Error(`Stored validation metric "${name}" is not numeric.`);
    }
    metrics[name] = metric;
  }
  return Object.keys(metrics).length ? metrics : null;
}

function formatMetric(name: string, value: number): string {
  const percentageMetric = /accuracy|auc|precision|recall|f1/i.test(name) && value >= 0 && value <= 1;
  return percentageMetric ? `${(value * 100).toFixed(1)}%` : value.toFixed(3);
}

function measurementRows(row: AssessmentRow): Measurement[] {
  return [
    { parameter: 'Age', value: String(row.age), unit: 'years', source: 'Score record', missing: 'No' },
    { parameter: 'Sex', value: row.gender, unit: '-', source: 'Score record', missing: 'No' },
    { parameter: 'Systolic blood pressure', value: String(row.systolic_bp), unit: 'mmHg', source: 'Score record', missing: 'No' },
    { parameter: 'Diastolic blood pressure', value: String(row.diastolic_bp), unit: 'mmHg', source: 'Score record', missing: 'No' },
    { parameter: 'Total cholesterol', value: String(row.cholesterol), unit: 'mg/dL', source: 'Score record', missing: 'No' },
    { parameter: 'Body mass index', value: Number(row.bmi).toFixed(1), unit: 'kg/m2', source: 'Score record', missing: 'No' },
    { parameter: 'Smoking status', value: row.smoking_status, unit: '-', source: 'Score record', missing: 'No' },
    { parameter: 'Physical activity', value: row.physical_activity, unit: '-', source: 'Score record', missing: 'No' },
    { parameter: 'Heart rate', value: String(row.heart_rate), unit: 'bpm', source: 'Score record', missing: 'No' },
    { parameter: 'Oxygen saturation', value: String(row.spo2), unit: '%', source: 'Score record', missing: 'No' },
    { parameter: 'Temperature', value: Number(row.temperature).toFixed(1), unit: 'C', source: 'Score record', missing: 'No' },
    { parameter: 'HDL / LDL cholesterol', value: 'Not retained', unit: 'mg/dL', source: 'Not stored', missing: 'Unverified' },
    { parameter: 'Triglycerides / glucose', value: 'Not retained', unit: 'mg/dL', source: 'Not stored', missing: 'Unverified' },
  ];
}

function getVerificationCode(
  row: AssessmentRow,
  report: ReportRecord,
  factors: ShapFactor[],
  scenarios: SavedScenario[]
): string {
  const source = JSON.stringify({
    report,
    assessment: row,
    factors,
    scenarios,
  });
  return crypto.createHash('sha256').update(source).digest('hex').slice(0, 12).toUpperCase();
}

function drawSectionHeading(doc: PDFKit.PDFDocument, title: string, y: number): void {
  doc.font('SourceSans-Bold').fontSize(11).fillColor(COLORS.text).text(title.toUpperCase(), MARGIN, y);
  doc
    .moveTo(MARGIN, y + 15)
    .lineTo(MARGIN + CONTENT_WIDTH, y + 15)
    .lineWidth(1)
    .strokeColor(COLORS.lime)
    .stroke();
}

function addDraftWatermark(doc: PDFKit.PDFDocument): void {
  doc.save();
  doc.rotate(-35, { origin: [PAGE_WIDTH / 2, PAGE_HEIGHT / 2] });
  doc
    .font('SourceSans-Bold')
    .fontSize(76)
    .fillColor(COLORS.line)
    .opacity(0.13)
    .text('DRAFT', 145, PAGE_HEIGHT / 2 - 30, { lineBreak: false });
  doc.restore();
}

function drawPageHeader(
  doc: PDFKit.PDFDocument,
  row: AssessmentRow,
  report: ReportRecord,
  pageTitle: string,
  clinicianName: string
): void {
  addDraftWatermark(doc);
  doc.rect(MARGIN, MARGIN, CONTENT_WIDTH, 48).fill(COLORS.charcoal);
  doc.rect(MARGIN, MARGIN, 4, 48).fill(COLORS.lime);
  doc
    .font('SourceSans-Bold')
    .fontSize(20)
    .fillColor(COLORS.white)
    .text('Clinical Summary Report', MARGIN + 14, MARGIN + 4, {
      width: 300,
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('SourceSans')
    .fontSize(8)
    .fillColor('#E6E8EA')
    .text(`BFT  |  CardioTwin-H  |  ${pageTitle}`, MARGIN + 14, MARGIN + 29, {
      width: 300,
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('SourceSans')
    .fontSize(8)
    .fillColor(COLORS.white)
    .text(report.report_code, MARGIN + CONTENT_WIDTH - 140, MARGIN + 9, {
      width: 126,
      align: 'right',
      lineBreak: false,
    });
  doc
    .font('SourceSans')
    .fontSize(7)
    .fillColor('#E6E8EA')
    .text(formatIstDate(report.generated_at), MARGIN + CONTENT_WIDTH - 140, MARGIN + 19, {
      width: 126,
      align: 'right',
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('SourceSans-Bold')
    .fontSize(8)
    .fillColor(COLORS.lime)
    .text('DRAFT', MARGIN + CONTENT_WIDTH - 140, MARGIN + 33, {
      width: 126,
      align: 'right',
      lineBreak: false,
    });

  const visit = formatIstDate(row.created_at);
  const demographic = `${row.age} years  |  ${row.gender}`;
  doc
    .font('SourceSans-Bold')
    .fontSize(9)
    .fillColor(COLORS.text)
    .text(`${row.patient_code}  |  ${demographic}`, MARGIN, MARGIN + 55, { lineBreak: false });
  doc
    .font('SourceSans')
    .fontSize(7.6)
    .fillColor(COLORS.muted)
    .text(`Assessment ${visit}  |  Clinician ${clinicianName}  |  Device ID not recorded`, MARGIN, MARGIN + 70, {
      width: CONTENT_WIDTH,
      lineBreak: false,
      ellipsis: true,
    });
}

function drawScoreGauge(doc: PDFKit.PDFDocument, score: number, x: number, y: number, width: number): void {
  const clampedScore = Math.max(0, Math.min(100, score));
  const lowWidth = width * 0.35;
  const mediumWidth = width * 0.25;
  const highWidth = width - lowWidth - mediumWidth;
  const height = 11;
  doc.rect(x, y, lowWidth, height).fill(COLORS.grey);
  doc.rect(x + lowWidth, y, mediumWidth, height).fill('#E7EAED');
  doc.rect(x + lowWidth + mediumWidth, y, highWidth, height).fill('#CDD2D7');
  const markerX = x + (clampedScore / 100) * width;
  doc
    .moveTo(markerX, y - 4)
    .lineTo(markerX, y + height + 4)
    .lineWidth(2)
    .strokeColor(COLORS.charcoal)
    .stroke();
  doc.font('SourceSans').fontSize(7).fillColor(COLORS.muted);
  doc.text('LOW 0-34', x, y + 14, { lineBreak: false });
  doc.text('MEDIUM 35-59', x + lowWidth, y + 14, { lineBreak: false });
  doc.text('HIGH 60-100', x + lowWidth + mediumWidth, y + 14, { lineBreak: false });
}

function drawAttributionBars(doc: PDFKit.PDFDocument, factors: ShapFactor[], y: number): void {
  const visibleFactors = factors.slice(0, 8);
  if (!visibleFactors.length) {
    doc
      .font('SourceSans')
      .fontSize(9)
      .fillColor(COLORS.muted)
      .text('No feature attribution was stored for this assessment.', MARGIN, y + 10, {
        width: CONTENT_WIDTH,
      });
    return;
  }

  const maxMagnitude = Math.max(...visibleFactors.map((factor) => Math.abs(factor.shapValue)), 0.0001);
  const barX = MARGIN + 293;
  const barWidth = 144;
  const centerX = barX + barWidth / 2;
  const rowHeight = 32;

  visibleFactors.forEach((factor, index) => {
    const rowY = y + index * rowHeight;
    if (index % 2 === 0) doc.rect(MARGIN, rowY, CONTENT_WIDTH, rowHeight - 1).fill(COLORS.grey);
    doc.font('SourceSans-Bold').fontSize(9).fillColor(COLORS.text).text(factor.label, MARGIN + 6, rowY + 4, {
      width: 222,
      lineBreak: false,
      ellipsis: true,
    });
    doc.font('SourceSans').fontSize(8).fillColor(COLORS.muted).text(factor.narrative, MARGIN + 6, rowY + 17, {
      width: 224,
      lineBreak: false,
      ellipsis: true,
    });

    doc.rect(barX, rowY + 10, barWidth, 7).fill('#E1E5E8');
    doc
      .moveTo(centerX, rowY + 7)
      .lineTo(centerX, rowY + 21)
      .lineWidth(0.6)
      .strokeColor(COLORS.muted)
      .stroke();
    const magnitude = (Math.abs(factor.shapValue) / maxMagnitude) * (barWidth / 2);
    const positive = factor.shapValue >= 0;
    doc
      .rect(positive ? centerX : centerX - magnitude, rowY + 10, magnitude, 7)
      .fill(positive ? COLORS.red : COLORS.teal);
    const sign = positive ? '+' : '';
    doc
      .font('SourceSans-Bold')
      .fontSize(7.5)
      .fillColor(positive ? COLORS.red : COLORS.teal)
      .text(`${sign}${factor.shapValue.toFixed(3)}`, barX + barWidth + 5, rowY + 8, {
        width: 47,
        lineBreak: false,
      });
    doc
      .font('SourceSans')
      .fontSize(7.5)
      .fillColor(COLORS.muted)
      .text(positive ? 'PUSHES UP' : 'PUSHES DOWN', barX, rowY + 21, {
        width: barWidth,
        align: 'center',
        lineBreak: false,
      });
  });
}

function drawMeasurementTable(doc: PDFKit.PDFDocument, row: AssessmentRow, y: number): number {
  const rows = measurementRows(row);
  const columns = [
    { title: 'PARAMETER', x: MARGIN, width: 154 },
    { title: 'VALUE', x: MARGIN + 154, width: 94 },
    { title: 'UNIT', x: MARGIN + 248, width: 62 },
    { title: 'SOURCE', x: MARGIN + 310, width: 91 },
    { title: 'MISSING / STATUS', x: MARGIN + 401, width: 92 },
  ];
  doc.rect(MARGIN, y, CONTENT_WIDTH, 17).fill(COLORS.charcoal);
  doc.font('SourceSans-Bold').fontSize(8.5).fillColor(COLORS.white);
  for (const column of columns) {
    doc.text(column.title, column.x + 4, y + 5, { width: column.width - 8, lineBreak: false });
  }

  const rowHeight = 15;
  rows.forEach((entry, index) => {
    const rowY = y + 17 + index * rowHeight;
    if (index % 2 === 0) doc.rect(MARGIN, rowY, CONTENT_WIDTH, rowHeight).fill(COLORS.grey);
    doc.font('SourceSans').fontSize(9).fillColor(COLORS.text);
    doc.text(entry.parameter, columns[0].x + 4, rowY + 3, {
      width: columns[0].width - 8,
      lineBreak: false,
      ellipsis: true,
    });
    doc.text(entry.value, columns[1].x + 4, rowY + 3, {
      width: columns[1].width - 8,
      lineBreak: false,
      ellipsis: true,
    });
    doc.text(entry.unit, columns[2].x + 4, rowY + 3, { width: columns[2].width - 8, lineBreak: false });
    doc
      .font('SourceSans-Bold')
      .fontSize(7.5)
      .fillColor(entry.source === 'Not stored' ? COLORS.red : COLORS.teal)
      .text(entry.source, columns[3].x + 4, rowY + 3, {
        width: columns[3].width - 8,
        lineBreak: false,
        ellipsis: true,
      });
    doc
      .font('SourceSans')
      .fontSize(7.5)
      .fillColor(entry.missing === 'No' ? COLORS.muted : COLORS.red)
      .text(entry.missing, columns[4].x + 4, rowY + 3, {
        width: columns[4].width - 8,
        lineBreak: false,
        ellipsis: true,
      });
    doc
      .moveTo(MARGIN, rowY + rowHeight)
      .lineTo(MARGIN + CONTENT_WIDTH, rowY + rowHeight)
      .lineWidth(0.3)
      .strokeColor(COLORS.line)
      .stroke();
  });

  return y + 17 + rows.length * rowHeight;
}

function drawScenarioRow(
  doc: PDFKit.PDFDocument,
  scenario: SavedScenario,
  index: number,
  x: number,
  y: number,
  width: number
): void {
  const rowHeight = 23;
  if (index % 2 === 0) doc.rect(x, y, width, rowHeight).fill(COLORS.grey);
  const deltaSign = scenario.delta > 0 ? '+' : '';
  doc
    .font('SourceSans-Bold')
    .fontSize(8.5)
    .fillColor(COLORS.text)
    .text(`${scenario.label}${scenario.is_demo ? ' (demo)' : ''}`, x + 5, y + 4, {
      width: 130,
      lineBreak: false,
      ellipsis: true,
    });

  const chartX = x + 140;
  const chartWidth = Math.min(96, width - 255);
  doc.rect(chartX, y + 7, chartWidth, 7).fill('#E1E5E8');
  doc.rect(chartX, y + 7, (Math.max(0, Math.min(100, scenario.original_score)) / 100) * chartWidth, 7).fill('#929BA3');
  doc
    .rect(
      chartX,
      y + 7,
      (Math.max(0, Math.min(100, scenario.simulated_score)) / 100) * chartWidth,
      3
    )
    .fill(scenario.delta <= 0 ? COLORS.teal : COLORS.red);
  doc
    .font('SourceSans')
    .fontSize(7.5)
    .fillColor(COLORS.text)
    .text(
      `${scenario.original_score} -> ${scenario.simulated_score}  (${deltaSign}${scenario.delta})`,
      x + width - 112,
      y + 4,
      { width: 108, align: 'right', lineBreak: false }
    );
}

function drawDisclaimer(doc: PDFKit.PDFDocument, y: number): void {
  doc.rect(MARGIN, y, CONTENT_WIDTH, 31).fill(COLORS.charcoal);
  doc.rect(MARGIN, y, 4, 31).fill(COLORS.lime);
  doc
    .font('SourceSans-Bold')
    .fontSize(8.2)
    .fillColor(COLORS.white)
    .text('RESEARCH PROTOTYPE. NOT A MEDICAL DEVICE. NOT FOR DIAGNOSIS OR TREATMENT DECISIONS.', MARGIN + 12, y + 5, {
      width: CONTENT_WIDTH - 22,
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('SourceSans')
    .fontSize(7)
    .fillColor('#E6E8EA')
    .text('Model output is not an individual probability and must not replace clinical assessment.', MARGIN + 12, y + 18, {
      width: CONTENT_WIDTH - 22,
      lineBreak: false,
      ellipsis: true,
    });
}

function drawFooter(
  doc: PDFKit.PDFDocument,
  report: ReportRecord,
  verificationCode: string,
  page: number,
  totalPages: number
): void {
  const y = PAGE_HEIGHT - MARGIN - 10;
  doc
    .moveTo(MARGIN, y - 7)
    .lineTo(MARGIN + CONTENT_WIDTH, y - 7)
    .lineWidth(0.5)
    .strokeColor(COLORS.line)
    .stroke();
  doc.font('SourceSans').fontSize(7).fillColor(COLORS.muted);
  doc.text(`ID ${report.report_id}  |  Check ${verificationCode}`, MARGIN, y, {
    width: CONTENT_WIDTH - 90,
    lineBreak: false,
    ellipsis: true,
  });
  doc.text(`Page ${page} of ${totalPages}`, MARGIN + CONTENT_WIDTH - 88, y, {
    width: 88,
    align: 'right',
    lineBreak: false,
  });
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
        sr.feature_contributions,
        sr.primary_narrative
      FROM risk_assessment ra
      JOIN patient p ON p.patient_id = ra.patient_id
      LEFT JOIN shap_report sr ON sr.assessment_id = ra.assessment_id
      WHERE ra.assessment_id = ?`
    )
    .get(assessmentId) as AssessmentRow | undefined;

  if (!row) return false;

  const reportRow = db
    .prepare('SELECT report_id, report_code, generated_at FROM clinical_report WHERE assessment_id = ? LIMIT 1')
    .get(assessmentId) as ReportRecord | undefined;
  const report: ReportRecord = reportRow ?? {
    report_id: `rep-${row.assessment_id}`,
    report_code: `RPT-${row.assessment_id.slice(-8).toUpperCase()}`,
    generated_at: row.scored_at ?? row.created_at,
  };
  const scenarios = db
    .prepare(
      `SELECT label, description, original_score, simulated_score, simulated_category, delta, is_demo
       FROM simulation
       WHERE assessment_id = ?
       ORDER BY created_at ASC, sim_id ASC`
    )
    .all(assessmentId) as SavedScenario[];
  const factors = parseShapFactors(row.feature_contributions);
  const validationMetrics = parseValidationMetrics(row.validation_metrics);
  const verificationCode = getVerificationCode(row, report, factors, scenarios);
  const generatedAt = report.generated_at || row.scored_at || row.created_at;
  const safeReportCode = report.report_code.replace(/[^A-Za-z0-9_-]/g, '');
  const safePatientCode = row.patient_code.replace(/[^A-Za-z0-9_-]/g, '');

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${safeReportCode}-${safePatientCode}.pdf"`
  );

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: {
      Title: `Clinical Summary Report ${report.report_code}`,
      Author: 'BFT | CardioTwin-H',
      Subject: `Draft model summary for ${row.patient_code}`,
      Keywords: 'CardioTwin-H, clinical summary, research prototype, draft',
      Creator: 'CardioTwin-H',
      CreationDate: new Date(generatedAt),
      ModDate: new Date(generatedAt),
    },
  });
  const fontDirectory = path.join(
    process.cwd(),
    'node_modules',
    '@fontsource',
    'source-sans-3',
    'files'
  );
  doc.registerFont(
    'SourceSans',
    path.join(fontDirectory, 'source-sans-3-latin-400-normal.woff')
  );
  doc.registerFont(
    'SourceSans-Bold',
    path.join(fontDirectory, 'source-sans-3-latin-700-normal.woff')
  );
  doc.pipe(res);
  doc.outline.addItem('Verdict');
  const clinicianDisplay = doctorName.trim() || 'Not recorded';
  drawPageHeader(doc, row, report, 'VERDICT', clinicianDisplay);

  const columnGap = 10;
  const columnOneX = MARGIN;
  const columnOneWidth = 151;
  const columnTwoX = columnOneX + columnOneWidth + columnGap;
  const columnTwoWidth = 151;
  const columnThreeX = columnTwoX + columnTwoWidth + columnGap;
  const columnThreeWidth = CONTENT_WIDTH - columnOneWidth - columnTwoWidth - columnGap * 2;
  const cardY = MARGIN + 91;
  const cardHeight = 133;
  for (const [x, width] of [
    [columnOneX, columnOneWidth],
    [columnTwoX, columnTwoWidth],
    [columnThreeX, columnThreeWidth],
  ]) {
    doc.rect(x, cardY, width, cardHeight).fill(COLORS.grey);
  }

  doc.font('SourceSans-Bold').fontSize(8.5).fillColor(COLORS.text).text('PRIORITY INDEX', columnOneX + 9, cardY + 9);
  doc.font('SourceSans-Bold').fontSize(27).fillColor(COLORS.charcoal).text(String(row.risk_score), columnOneX + 9, cardY + 25);
  doc.font('SourceSans').fontSize(8).fillColor(COLORS.muted).text('/ 100 model output', columnOneX + 9, cardY + 58);
  drawScoreGauge(doc, row.risk_score, columnOneX + 9, cardY + 78, columnOneWidth - 18);
  doc
    .font('SourceSans-Bold')
    .fontSize(7.5)
    .fillColor(row.risk_category === 'Low' ? COLORS.teal : COLORS.red)
    .text(`${row.risk_category.toUpperCase()} MODEL CATEGORY`, columnOneX + 9, cardY + 112, {
      width: columnOneWidth - 18,
      lineBreak: false,
      ellipsis: true,
    });

  doc.font('SourceSans-Bold').fontSize(8.5).fillColor(COLORS.text).text('MODEL EVIDENCE', columnTwoX + 9, cardY + 9);
  doc.font('SourceSans').fontSize(8).fillColor(COLORS.text);
  const evidenceText = validationMetrics
    ? 'Validation metrics are recorded below. No confidence intervals or reference cohort percentile are available.'
    : 'No validation report or confidence intervals are attached. Reliability grade and cohort percentile are not available.';
  doc.text(evidenceText, columnTwoX + 9, cardY + 29, {
    width: columnTwoWidth - 18,
    height: 54,
    lineGap: 2,
  });
  doc
    .font('SourceSans')
    .fontSize(7.2)
    .fillColor(COLORS.muted)
    .text(`Status: ${row.model_status ?? 'not recorded'}\nSource: ${row.inference_source}`, columnTwoX + 9, cardY + 91, {
      width: columnTwoWidth - 18,
      lineGap: 2,
    });

  doc.font('SourceSans-Bold').fontSize(8.5).fillColor(COLORS.text).text('PATIENT TWIN', columnThreeX + 9, cardY + 9);
  const heartImage = path.join(process.cwd(), 'public', 'assets', 'realistic-heart-preview.jpeg');
  if (fs.existsSync(heartImage)) {
    doc.image(heartImage, columnThreeX + 9, cardY + 26, { fit: [columnThreeWidth - 18, 61], align: 'center' });
  } else {
    doc.rect(columnThreeX + 9, cardY + 26, columnThreeWidth - 18, 61).stroke(COLORS.line);
    doc.font('SourceSans').fontSize(7).fillColor(COLORS.muted).text('Illustration unavailable', columnThreeX + 14, cardY + 50);
  }
  doc
    .font('SourceSans')
    .fontSize(7.2)
    .fillColor(COLORS.muted)
    .text('Illustrative anatomy only. Not patient-specific; does not show disease location.', columnThreeX + 9, cardY + 94, {
      width: columnThreeWidth - 18,
      height: 30,
    });

  drawSectionHeading(doc, 'Why this score', MARGIN + 239);
  doc
    .font('SourceSans')
    .fontSize(8)
    .fillColor(COLORS.text)
    .text(row.primary_narrative || 'No plain-language summary was stored for this assessment.', MARGIN, MARGIN + 260, {
      width: CONTENT_WIDTH,
      height: 27,
      lineGap: 1,
      ellipsis: true,
    });
  doc
    .font('SourceSans')
    .fontSize(7)
    .fillColor(COLORS.muted)
    .text('SHAP contribution direction within this model output; not a clinical effect size. Red: pushes up. Teal: pushes down.', MARGIN, MARGIN + 290, {
      width: CONTENT_WIDTH,
      lineBreak: false,
      ellipsis: true,
    });
  drawAttributionBars(doc, factors, MARGIN + 304);

  if (row.risk_category !== 'Low') {
    const alertY = 720;
    doc.roundedRect(MARGIN, alertY, CONTENT_WIDTH, 42, 4).lineWidth(1).strokeColor(COLORS.red).stroke();
    doc.font('SourceSans-Bold').fontSize(8.5).fillColor(COLORS.red).text(`MODEL FLAG: ${row.risk_category.toUpperCase()}`, MARGIN + 10, alertY + 7);
    doc
      .font('SourceSans')
      .fontSize(8)
      .fillColor(COLORS.text)
      .text('For clinician review only; this output is not a diagnosis or an individual probability.', MARGIN + 10, alertY + 22, {
        width: CONTENT_WIDTH - 20,
        lineBreak: false,
        ellipsis: true,
      });
  }

  doc.addPage();
  doc.outline.addItem('Evidence and decision');
  drawPageHeader(doc, row, report, 'EVIDENCE AND DECISION', clinicianDisplay);

  drawSectionHeading(doc, 'Measurements', 129);
  const tableEndY = drawMeasurementTable(doc, row, 149);
  doc
    .font('SourceSans')
    .fontSize(6.8)
    .fillColor(COLORS.muted)
    .text('Source provenance is not retained per measurement. HDL, LDL, triglycerides, and glucose are not linked to this score record; any model fill cannot be verified here.', MARGIN, tableEndY + 3, {
      width: CONTENT_WIDTH,
      height: 19,
      lineGap: 1,
    });

  const scenarioStartY = 390;
  const pageTwoScenarios = scenarios.slice(0, 6);
  if (pageTwoScenarios.length) {
    drawSectionHeading(doc, 'What-if scenarios', scenarioStartY);
    pageTwoScenarios.forEach((scenario, index) => {
      drawScenarioRow(doc, scenario, index, MARGIN, scenarioStartY + 21 + index * 22, CONTENT_WIDTH);
    });
    const caveatY = scenarioStartY + 21 + pageTwoScenarios.length * 22;
    doc
      .font('SourceSans')
      .fontSize(7)
      .fillColor(COLORS.muted)
      .text('Scenario output shows how the model output changes, not the effect of a treatment.', MARGIN, caveatY + 2, {
        width: CONTENT_WIDTH,
        lineBreak: false,
        ellipsis: true,
      });
  }

  const decisionY = scenarios.length > 4 ? 558 : scenarios.length ? 540 : 390;
  drawSectionHeading(doc, 'Clinician decision', decisionY);
  doc
    .font('SourceSans')
    .fontSize(7.8)
    .fillColor(COLORS.text)
    .text('Acceptance or override: Not recorded  |  Reason / notes: Not recorded  |  Follow-up date: Not recorded', MARGIN, decisionY + 22, {
      width: CONTENT_WIDTH,
      lineBreak: false,
      ellipsis: true,
    });

  const signatureY = decisionY + 42;
  drawSectionHeading(doc, 'Signature and verification', signatureY);
  doc
    .font('SourceSans')
    .fontSize(8.5)
    .fillColor(COLORS.text)
    .text(`Prepared by ${clinicianDisplay}  |  Finalized date/time: Not recorded  |  Electronic finalization: Not available in this prototype`, MARGIN, signatureY + 20, {
      width: CONTENT_WIDTH,
      lineBreak: false,
      ellipsis: true,
    });
  doc
    .font('SourceSans-Bold')
    .fontSize(8)
    .fillColor(COLORS.charcoal)
    .text(`Verification code: ${verificationCode}`, MARGIN, signatureY + 33, { lineBreak: false });

  const aboutY = signatureY + 51;
  drawSectionHeading(doc, 'About this report', aboutY);
  const metricsText = validationMetrics
    ? Object.entries(validationMetrics).map(([name, value]) => `${name} ${formatMetric(name, value)}`).join('  |  ')
    : 'Not supplied';
  const aboutLines = [
    `Model ${row.model_name ?? row.model_type} ${row.model_version}  |  Family ${row.model_type}  |  Status ${row.model_status ?? 'not recorded'}`,
    `Artifact SHA-256 ${(row.artifact_hash ?? 'not recorded').slice(0, 16)}  |  Schema ${row.schema_version ?? 'not recorded'}  |  Training size not supplied`,
    `Internal-validation metrics: ${metricsText}. Confidence intervals: not supplied. Ethics reference: not configured.`,
    'Limitation: research prototype; output is not a calibrated clinical probability, and missing-input provenance is not stored per assessment.',
  ];
  doc
    .font('SourceSans')
    .fontSize(7.5)
    .fillColor(COLORS.text)
    .text(aboutLines.join('\n'), MARGIN, aboutY + 20, {
      width: CONTENT_WIDTH,
      height: 47,
      lineGap: 1,
      ellipsis: true,
    });
  drawDisclaimer(doc, Math.max(620, aboutY + 68));

  let remaining = scenarios.slice(6);
  while (remaining.length) {
    doc.addPage();
    doc.outline.addItem('Scenario continuation');
    drawPageHeader(doc, row, report, 'SCENARIO CONTINUATION', clinicianDisplay);
    drawSectionHeading(doc, 'Saved what-if scenarios', 139);
    doc
      .font('SourceSans')
      .fontSize(7.5)
      .fillColor(COLORS.muted)
      .text('Model output changes only; these scenarios do not estimate treatment effects.', MARGIN, 161, {
        width: CONTENT_WIDTH,
      });
    const batch = remaining.slice(0, 21);
    batch.forEach((scenario, index) => {
      drawScenarioRow(doc, scenario, index, MARGIN, 182 + index * 27, CONTENT_WIDTH);
      if (scenario.description) {
        doc
          .font('SourceSans')
          .fontSize(6.5)
          .fillColor(COLORS.muted)
          .text(scenario.description, MARGIN + 5, 182 + index * 27 + 17, {
            width: CONTENT_WIDTH - 10,
            lineBreak: false,
            ellipsis: true,
          });
      }
    });
    remaining = remaining.slice(batch.length);
  }

  const pages = doc.bufferedPageRange();
  for (let index = pages.start; index < pages.start + pages.count; index += 1) {
    doc.switchToPage(index);
    drawFooter(doc, report, verificationCode, index - pages.start + 1, pages.count);
  }

  doc.end();
  return true;
}
