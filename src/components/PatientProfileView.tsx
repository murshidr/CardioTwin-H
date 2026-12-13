import { useState } from 'react';
import { downloadReportPdfApi } from '../lib/api';
import type { ClinicalParameters, RiskAssessment, RiskCategory } from '../types/cardiotwin';

interface PatientProfileViewProps {
  patient: {
    patientId: string;
    code: string;
    name: string;
    age: number;
    gender: 'Male' | 'Female' | 'Other';
    contact: string;
    history: string;
    enrolledAt: string;
    isDemo: boolean;
  } | null;
  latestParams: ClinicalParameters | null;
  assessments: RiskAssessment[];
  loading: boolean;
  onStartConsultation: () => void;
  onToast: (msg: string) => void;
}

export function PatientProfileView({
  patient,
  latestParams,
  assessments,
  loading,
  onStartConsultation,
  onToast,
}: PatientProfileViewProps) {
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-xl text-center font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Loading patient longitudinal profile...
      </div>
    );
  }

  if (!patient) {
    return (
      <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-3">
        <p className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
          No Patient Selected
        </p>
        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Select a patient from the Patient Directory to inspect their longitudinal cardiovascular twin.
        </p>
      </div>
    );
  }

  const latest = assessments[assessments.length - 1];
  const first = assessments[0];
  const activePoint =
    assessments.find((a) => a.assessmentId === selectedAssessmentId) ?? latest;

  const deltaSinceFirst = latest && first ? latest.modelScore - first.modelScore : 0;

  function badgeStyle(cat: RiskCategory): string {
    if (cat === 'High') {
      return 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container';
    }
    if (cat === 'Medium') return 'bg-warning-container text-on-warning-container';
    return 'bg-success-container text-on-success-container';
  }

  function smokingText(s?: string): string {
    if (s === 'current') return 'Current Smoker';
    if (s === 'former') return 'Former Smoker';
    return 'Non-Smoker';
  }

  async function handleDownload(assessmentId: string) {
    try {
      await downloadReportPdfApi(assessmentId, `${patient!.code.replaceAll('#', '')}-Summary.pdf`);
      onToast(`Downloaded clinical PDF report for ${patient!.name}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF download failed.');
    }
  }

  // SVG chart coordinate mapping (width 600, height 190)
  const chartPoints = assessments.map((a, idx) => {
    const x =
      assessments.length === 1
        ? 300
        : 70 + (idx / Math.max(1, assessments.length - 1)) * 480;
    const y = Math.round(150 - (a.modelScore / 100) * 130);
    return { ...a, x, y };
  });

  const polylineStr = chartPoints.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Patient Identity Header */}
      <header className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-headline text-headline-lg text-light-primary dark:text-dark-primary text-balance">
              {patient.name}
            </h1>
            <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant bg-light-surface-container-low dark:bg-dark-surface-container px-2.5 py-1 rounded-full tabular-nums">
              ID {patient.code}
            </span>
            {patient.isDemo && (
              <span className="rounded-full bg-warning-container px-2.5 py-1 font-label text-label-sm text-on-warning-container">
                Demo data
              </span>
            )}
            {latest && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-label text-label-sm ${badgeStyle(
                  latest.riskCategory
                )}`}
              >
                Priority Index {latest.modelScore} ({latest.riskCategory === 'Low' ? 'Not flagged' : 'Flagged for further assessment'})
              </span>
            )}
          </div>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {patient.age} yrs, {patient.gender} • Enrolled{' '}
            {new Date(patient.enrolledAt).toLocaleDateString('en-IN', {
              month: 'short',
              year: 'numeric',
            })}{' '}
            • {patient.history} • {smokingText(latestParams?.smokingStatus)}
          </p>
        </div>

        <button
          type="button"
          onClick={onStartConsultation}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-colors duration-state-change shrink-0 whitespace-nowrap cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            ecg_heart
          </span>
          <span>New Consultation</span>
        </button>
      </header>

      {/* Longitudinal Risk History Chart (FR-12) + Latest Clinical Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-lg items-start">
        {/* Longitudinal Risk History (8 cols) */}
        <section
          aria-labelledby="history-chart-heading"
          className="xl:col-span-8 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
        >
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="history-chart-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Longitudinal Cardiovascular Risk History
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Model score trajectory across {assessments.length} recorded consultation
                {assessments.length === 1 ? '' : 's'} (FR-12)
              </p>
            </div>
            {assessments.length > 1 && (
              <span
                className={`font-mono text-mono-sm px-3 py-1 rounded-full tabular-nums ${
                  deltaSinceFirst > 0
                    ? 'text-light-error dark:text-dark-error bg-light-error-container/60 dark:bg-dark-error-container/70 dark:text-dark-on-error-container'
                    : 'text-success bg-success-container/70 text-on-success-container'
                }`}
              >
                {deltaSinceFirst > 0 ? `+${deltaSinceFirst}%` : `${deltaSinceFirst}%`} since{' '}
                {new Date(first.createdAt).toLocaleDateString('en-IN', { month: 'short' })}
              </span>
            )}
          </header>

          {/* Clean SVG Longitudinal Trend Chart */}
          <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-2">
            <svg
              viewBox="0 0 600 190"
              className="w-full h-48 text-light-primary dark:text-dark-primary"
              role="img"
              aria-label={`Longitudinal risk trend for ${patient.name}`}
            >
              {/* Threshold bands: 60% => y=72, 35% => y=105 */}
              <g className="text-light-error dark:text-dark-error">
                <line
                  x1="48"
                  y1="72"
                  x2="572"
                  y2="72"
                  stroke="currentColor"
                  strokeOpacity="0.32"
                  strokeDasharray="4 4"
                />
                <text x="8" y="76" fill="currentColor" fontSize="11" fontFamily="var(--font-mono)">
                  60%
                </text>
              </g>

              <g className="text-warning dark:text-warning-container">
                <line
                  x1="48"
                  y1="105"
                  x2="572"
                  y2="105"
                  stroke="currentColor"
                  strokeOpacity="0.32"
                  strokeDasharray="4 4"
                />
                <text x="8" y="109" fill="currentColor" fontSize="11" fontFamily="var(--font-mono)">
                  35%
                </text>
              </g>

              {chartPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylineStr}
                />
              )}

              {chartPoints.map((pt) => {
                const isHigh = pt.riskCategory === 'High';
                const isMedium = pt.riskCategory === 'Medium';
                const isSelected = activePoint?.assessmentId === pt.assessmentId;
                const pointColorClass = isHigh
                  ? 'text-light-error dark:text-dark-error'
                  : isMedium
                    ? 'text-warning dark:text-warning-container'
                    : 'text-light-primary dark:text-dark-primary';
                const monthLabel = new Date(pt.createdAt).toLocaleDateString('en-IN', {
                  month: 'short',
                });
                return (
                  <g
                    key={pt.assessmentId}
                    className="cursor-pointer"
                    onClick={() => setSelectedAssessmentId(pt.assessmentId)}
                  >
                    <g className={pointColorClass}>
                      {isSelected && (
                        <circle cx={pt.x} cy={pt.y} r="10" fill="currentColor" fillOpacity="0.18" />
                      )}
                      <circle cx={pt.x} cy={pt.y} r={isSelected ? '6' : '5'} fill="currentColor" />
                      <text
                        x={pt.x}
                        y={pt.y - 12}
                        textAnchor="middle"
                        fill="currentColor"
                        fontSize="11"
                        fontWeight="600"
                        fontFamily="var(--font-mono)"
                      >
                        {pt.modelScore}%
                      </text>
                    </g>
                    <text
                      x={pt.x}
                      y="175"
                      textAnchor="middle"
                      fill="currentColor"
                      className="text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      fontSize="11"
                      fontFamily="var(--font-body)"
                    >
                      {monthLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* Latest Clinical Snapshot (4 cols) */}
        <section
          aria-labelledby="snapshot-heading"
          className="xl:col-span-4 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
        >
          <div className="flex items-center justify-between">
            <h2 id="snapshot-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
              Clinical Snapshot
            </h2>
            {activePoint && (
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {new Date(activePoint.createdAt).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            )}
          </div>

          {activePoint && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Blood Pressure
                  </span>
                  <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {activePoint.systolicBp}/{activePoint.diastolicBp} mmHg
                  </span>
                </div>
                <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Cholesterol
                  </span>
                  <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {activePoint.cholesterol} mg/dL
                  </span>
                </div>
                <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    BMI
                  </span>
                  <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {activePoint.bmi.toFixed(1)} kg/m²
                  </span>
                </div>
                <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Resting HR / SpO₂
                  </span>
                  <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {activePoint.heartRate} bpm • {activePoint.spo2}%
                  </span>
                </div>
              </div>
              <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Primary SHAP Driver
                </span>
                <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  {activePoint.primaryNarrative}
                </p>
              </div>
              <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Model provenance
                </span>
                <p className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">
                  {activePoint.modelName ?? activePoint.modelType} {activePoint.modelVersion}
                  {' • SHA-256: '}{activePoint.artifactHash?.slice(0, 16) ?? 'not available'}
                  {' • '}{activePoint.inferenceSource}
                  {activePoint.isDemo && ' • Demo data'}
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Validation metrics:{' '}
                  {activePoint.validationMetrics
                    ? Object.entries(activePoint.validationMetrics)
                        .map(([name, value]) => `${name}: ${value}`)
                        .join(' • ')
                    : 'not available'}
                </p>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Past Consultation Log */}
      <section
        aria-labelledby="consult-log-heading"
        className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
      >
        <h2 id="consult-log-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
          Consultation History
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <th className="py-3 px-3 font-label text-label-sm">Date</th>
                <th className="py-3 px-3 font-label text-label-sm">BP / HR / SpO₂</th>
                <th className="py-3 px-3 font-label text-label-sm">Risk Score</th>
                <th className="py-3 px-3 font-label text-label-sm">Top SHAP Factor</th>
                <th className="py-3 px-3 font-label text-label-sm text-right">PDF Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/50 dark:divide-dark-outline-variant/50">
              {[...assessments].reverse().map((a) => {
                const topFactor = a.shapFactors[0];
                const scoreColor =
                  a.riskCategory === 'High'
                    ? 'text-light-error dark:text-dark-error'
                    : a.riskCategory === 'Medium'
                      ? 'text-warning dark:text-warning-container'
                      : 'text-light-primary dark:text-dark-primary';
                return (
                  <tr
                    key={a.assessmentId}
                    className="hover:bg-light-surface-container-low/60 dark:hover:bg-dark-surface-container/60 transition-colors duration-state-change"
                  >
                    <td className="py-3 px-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {new Date(a.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3 px-3 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {a.systolicBp}/{a.diastolicBp} • {a.heartRate} bpm • {a.spo2}%
                    </td>
                    <td className={`py-3 px-3 font-mono text-mono-sm tabular-nums ${scoreColor}`}>
                      {a.modelScore}% ({a.riskCategory})
                      {a.isDemo && <span className="ml-2 rounded-full bg-warning-container px-2 py-0.5 text-on-warning-container">Demo data</span>}
                    </td>
                    <td className="py-3 px-3 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {topFactor
                        ? `${topFactor.label} (${topFactor.shapValue >= 0 ? '+' : ''}${topFactor.shapValue.toFixed(2)})`
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDownload(a.assessmentId)}
                        className="px-3 py-1 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm hover:opacity-90 cursor-pointer"
                      >
                        Download PDF
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
