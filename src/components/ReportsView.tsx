import { useEffect, useState } from 'react';
import { downloadReportPdfApi } from '../lib/api';
import type { AuthUser, ClinicalReportRecord, RiskCategory } from '../types/cardiotwin';

interface ReportsViewProps {
  reports: ClinicalReportRecord[];
  loading: boolean;
  user: AuthUser;
  onToast: (msg: string) => void;
}

export function ReportsView({ reports, loading, user, onToast }: ReportsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    if (reports.length > 0 && !reports.some((r) => r.reportId === selectedId)) {
      setSelectedId(reports[0].reportId);
    }
  }, [reports, selectedId]);

  const activeReport = reports.find((r) => r.reportId === selectedId) ?? reports[0];

  function scoreColor(category: RiskCategory): string {
    if (category === 'High') return 'text-light-error dark:text-dark-error';
    if (category === 'Medium') return 'text-warning dark:text-warning-container';
    return 'text-light-primary dark:text-dark-primary';
  }

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  async function handleDownload(report: ClinicalReportRecord) {
    setDownloadingId(report.reportId);
    try {
      const cleanCode = report.reportCode.replaceAll('#', '');
      await downloadReportPdfApi(report.assessmentId, `${cleanCode}-${report.patientName.replaceAll(' ', '_')}.pdf`);
      onToast(`Downloaded ${report.reportCode}.pdf`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-primary dark:text-dark-primary text-balance">
            Clinical PDF Reports
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Generated consultation summaries with SHAP explanations &amp; simulation deltas
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-lg items-start">
        {/* Left (7 cols): Reports Archive Table */}
        <section
          aria-labelledby="archive-heading"
          className="xl:col-span-7 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
        >
          <h2 id="archive-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
            Generated Reports Archive
          </h2>

          {loading ? (
            <div className="py-10 text-center font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Loading clinical report archive...
            </div>
          ) : reports.length === 0 ? (
            <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-8 text-center font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Run an assessment in Consultation to generate a clinical report.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <th className="py-3 px-3 font-label text-label-sm">Report ID</th>
                    <th className="py-3 px-3 font-label text-label-sm">Patient</th>
                    <th className="py-3 px-3 font-label text-label-sm">Risk</th>
                    <th className="py-3 px-3 font-label text-label-sm">Date</th>
                    <th className="py-3 px-3 font-label text-label-sm text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/50 dark:divide-dark-outline-variant/50">
                  {reports.map((rep) => {
                    const isSelected = activeReport?.reportId === rep.reportId;
                    return (
                      <tr
                        key={rep.reportId}
                        onClick={() => setSelectedId(rep.reportId)}
                        className={`cursor-pointer transition-colors duration-state-change ${
                          isSelected
                            ? 'bg-light-surface-container-low/90 dark:bg-dark-surface-container/80'
                            : 'hover:bg-light-surface-container-low/50 dark:hover:bg-dark-surface-container/50'
                        }`}
                      >
                        <td className="py-3.5 px-3 font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums">
                          {rep.reportCode}
                        </td>
                        <td className="py-3.5 px-3 font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                          {rep.patientName}
                        </td>
                        <td
                          className={`py-3.5 px-3 font-mono text-mono-sm tabular-nums ${scoreColor(
                            rep.riskCategory
                          )}`}
                        >
                          {rep.modelScore}% {rep.riskCategory}
                          {rep.isDemo && <span className="ml-2 rounded-full bg-warning-container px-2 py-0.5 text-on-warning-container">Demo data</span>}
                        </td>
                        <td className="py-3.5 px-3 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          {formatDate(rep.generatedAt)}
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownload(rep);
                            }}
                            disabled={downloadingId === rep.reportId}
                            className={`px-3.5 py-1.5 rounded-full font-label text-label-sm hover:opacity-90 cursor-pointer ${
                              isSelected
                                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                                : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                            }`}
                          >
                            {downloadingId === rep.reportId ? 'Preparing...' : 'Download'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right (5 cols): A4 Clinical Sheet Preview */}
        {activeReport && (
          <aside
            aria-labelledby="preview-heading"
            className="xl:col-span-5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="preview-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Report Preview ({activeReport.reportCode})
              </h2>
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                A4 Clinical Sheet
              </span>
            </div>

            <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-5 flex flex-col gap-4 border border-light-outline-variant/60 dark:border-dark-outline-variant/60">
              <div className="flex items-start justify-between border-b border-light-outline-variant dark:border-dark-outline-variant pb-3">
                <div>
                  <p className="font-title text-title-md text-light-primary dark:text-dark-primary">
                    BFT × CardioTwin-H Clinical Summary
                  </p>
                  <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {user.clinicName} • {user.fullName}
                  </p>
                </div>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  {formatDate(activeReport.generatedAt)}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Patient
                </span>
                <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  {activeReport.patientName} ({activeReport.patientCode}) •{' '}
                  {activeReport.vitalsSummary}
                </span>
              </div>

              <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high p-3 flex items-center justify-between">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Priority Index
                </span>
                <span
                  className={`font-mono text-mono-md tabular-nums ${scoreColor(
                    activeReport.riskCategory
                  )}`}
                >
                  {activeReport.modelScore} ({activeReport.riskCategory === 'Low' ? 'Not flagged' : 'Flagged for further assessment'})
                </span>
              </div>
              <div className="flex flex-col gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span>Model: {activeReport.modelName ?? activeReport.modelType} {activeReport.modelVersion}</span>
                <span>Artifact SHA-256: {activeReport.artifactHash?.slice(0, 16) ?? 'not available'}</span>
                <span>Schema: {activeReport.schemaVersion ?? 'not available'} · Scored: {activeReport.scoredAt ?? 'not available'}</span>
                <span>Inference source: {activeReport.inferenceSource}</span>
                <span>
                  Validation metrics:{' '}
                  {activeReport.validationMetrics
                    ? Object.entries(activeReport.validationMetrics)
                        .map(([name, value]) => `${name}: ${value}`)
                        .join(' • ')
                    : 'not available'}
                </span>
                {activeReport.isDemo && <span className="font-label text-label-sm text-on-warning-container">Demo data</span>}
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  SHAP Clinical Narrative
                </span>
                <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  {activeReport.topShapSummary}
                </p>
              </div>

              {activeReport.simulationSummary && (
                <div className="rounded-md bg-success-container/60 p-3 flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm text-on-success-container">
                    Simulated Intervention
                  </span>
                  <span className="font-mono text-mono-sm text-on-success-container tabular-nums text-right">
                    {activeReport.simulationSummary}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleDownload(activeReport)}
              disabled={downloadingId === activeReport.reportId}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-colors duration-state-change cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                picture_as_pdf
              </span>
              <span>
                {downloadingId === activeReport.reportId
                  ? 'Generating PDF...'
                  : 'Download PDF Report'}
              </span>
            </button>
          </aside>
        )}
      </div>
    </div>
  );
}
