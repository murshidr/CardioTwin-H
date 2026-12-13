import { useEffect, useState } from 'react';
import {
  downloadReportPdfApi,
  isMlBridgeUnavailableError,
  simulateScenarioApi,
} from '../lib/api';
import type { RiskAssessment, RiskCategory, SimulationResult } from '../types/cardiotwin';
import { AnatomicalHeartViewer } from './AnatomicalHeartViewer';

interface SimulationViewProps {
  patient: {
    patientId: string;
    code: string;
    name: string;
  } | null;
  latestAssessment: RiskAssessment | null;
  simulations: SimulationResult[];
  loading: boolean;
  onSimulationCreated: () => void;
  onToast: (msg: string) => void;
}

export function SimulationView({
  patient,
  latestAssessment,
  simulations,
  loading,
  onSimulationCreated,
  onToast,
}: SimulationViewProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [generatingPresets, setGeneratingPresets] = useState(false);
  const [mlError, setMlError] = useState<string | null>(null);

  useEffect(() => {
    if (simulations.length > 0) {
      const explainableIndices = simulations
        .map((simulation, index) => (simulation.shapShifts.length > 0 ? index : -1))
        .filter((index) => index >= 0);
      const candidateIndices =
        explainableIndices.length > 0
          ? explainableIndices
          : simulations.map((_, index) => index);

      let bestIdx = candidateIndices[0];
      for (const i of candidateIndices.slice(1)) {
        if (simulations[i].simulatedScore < simulations[bestIdx].simulatedScore) {
          bestIdx = i;
        }
      }
      setSelectedIdx(bestIdx);
    }
  }, [simulations]);

  if (!patient || !latestAssessment) {
    return (
      <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-xl text-center">
        <p className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
          Select a patient with a baseline assessment to compare intervention scenarios.
        </p>
      </div>
    );
  }

  const activeSim = simulations[selectedIdx] ?? simulations[0];

  function tierBadge(category: RiskCategory): string {
    if (category === 'High') {
      return 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container';
    }
    if (category === 'Medium') return 'bg-warning-container text-on-warning-container';
    return 'bg-success-container text-on-success-container';
  }

  async function handleGenerateRecommendedPresets() {
    if (!patient || !latestAssessment) return;
    setGeneratingPresets(true);
    try {
      const baseSbp = latestAssessment.systolicBp;
      const baseChol = latestAssessment.cholesterol;
      const baseBmi = latestAssessment.bmi;

      await simulateScenarioApi({
        assessmentId: latestAssessment.assessmentId,
        patientId: patient.patientId,
        systolicBp: Math.max(118, baseSbp - 22),
        cholesterol: baseChol,
        bmi: baseBmi,
        smokingStatus: latestAssessment.smokingStatus,
        physicalActivity: latestAssessment.physicalActivity,
        label: 'Plan A: Antihypertensive',
        description: `Reduces systolic BP from ${baseSbp} to ${Math.max(118, baseSbp - 22)} mmHg; lifestyle unchanged.`,
        persist: true,
      });

      await simulateScenarioApi({
        assessmentId: latestAssessment.assessmentId,
        patientId: patient.patientId,
        systolicBp: baseSbp,
        cholesterol: baseChol,
        bmi: Number(Math.max(22.5, baseBmi - 3.2).toFixed(1)),
        smokingStatus: 'never',
        physicalActivity: 'moderate',
        label: 'Plan B: Lifestyle + Diet',
        description: `Smoking cessation plus BMI reduction from ${baseBmi.toFixed(1)} to ${Math.max(22.5, baseBmi - 3.2).toFixed(1)} kg/m².`,
        persist: true,
      });

      await simulateScenarioApi({
        assessmentId: latestAssessment.assessmentId,
        patientId: patient.patientId,
        systolicBp: Math.max(118, baseSbp - 28),
        cholesterol: Math.max(165, baseChol - 55),
        bmi: Number(Math.max(22.0, baseBmi - 3.8).toFixed(1)),
        smokingStatus: 'never',
        physicalActivity: 'moderate',
        label: 'Plan C: Combined Care',
        description: `Target BP ${Math.max(118, baseSbp - 28)} mmHg, cholesterol ${Math.max(165, baseChol - 55)} mg/dL, and lifestyle care.`,
        persist: true,
      });

      onSimulationCreated();
      setMlError(null);
      onToast(`Generated 3 comparative intervention plans for ${patient.name}.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate scenario plans.';
      setMlError(isMlBridgeUnavailableError(err) ? err.message : null);
      onToast(message);
    } finally {
      setGeneratingPresets(false);
    }
  }

  async function handleExportComparison() {
    if (!patient || !latestAssessment) return;
    try {
      await downloadReportPdfApi(
        latestAssessment.assessmentId,
        `${patient.code.replaceAll('#', '')}-Simulation-Comparison.pdf`
      );
      onToast(`Exported clinical report with ${simulations.length} simulated pathways.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.');
    }
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      {mlError && (
        <div
          role="alert"
          className="rounded-lg border border-light-error/30 dark:border-dark-error/30 bg-light-error-container dark:bg-dark-error-container px-5 py-4 text-light-on-error-container dark:text-dark-on-error-container"
        >
          <p className="font-label text-label-lg">ML service unavailable</p>
          <p className="font-body text-body-md">{mlError}</p>
          <p className="mt-1 font-body text-body-sm">
            Scenario scores require the configured .joblib model; no fallback score was used.
          </p>
        </div>
      )}
      <header className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-primary dark:text-dark-primary text-balance">
            Scenario Simulation Studio
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Comparing intervention pathways for {patient.name} ({patient.code}) • Baseline:{' '}
            {latestAssessment.modelScore}% {latestAssessment.riskCategory} Risk
          </p>
          <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Model: {latestAssessment.modelName ?? latestAssessment.modelType} {latestAssessment.modelVersion}
            {' • SHA-256: '}{latestAssessment.artifactHash?.slice(0, 16) ?? 'not available'}
            {' • Source: '}{latestAssessment.inferenceSource}
            {latestAssessment.isDemo && ' • Demo data'}
          </p>
          <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Validation metrics:{' '}
            {latestAssessment.validationMetrics
              ? Object.entries(latestAssessment.validationMetrics)
                  .map(([name, value]) => `${name}: ${value}`)
                  .join(' • ')
              : 'not available'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {simulations.length > 0 && activeSim?.shapShifts.length === 0 && (
            <button
              type="button"
              onClick={handleGenerateRecommendedPresets}
              disabled={generatingPresets}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-lg hover:opacity-90 cursor-pointer"
            >
              <span>{generatingPresets ? 'Generating...' : 'Generate Model-Based SHAP Plans'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportComparison}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-colors duration-state-change whitespace-nowrap cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              save
            </span>
            <span>Export Comparison</span>
          </button>
        </div>
      </header>

      <AnatomicalHeartViewer />

      {loading ? (
        <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-xl text-center font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Loading saved simulation pathways...
        </div>
      ) : simulations.length === 0 ? (
        <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-xl text-center flex flex-col items-center gap-3">
          <p className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
            No Saved Intervention Scenarios Yet
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-lg">
            Save scenarios from the Consultation view sliders or generate standard Plan A / B / C care pathways for {patient.name}.
          </p>
          <button
            type="button"
            onClick={handleGenerateRecommendedPresets}
            disabled={generatingPresets}
            className="px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 cursor-pointer"
          >
            {generatingPresets ? 'Generating Plans...' : 'Generate Plan A, B & C'}
          </button>
        </div>
      ) : (
        <>
          {/* Side-by-Side Scenario Cards */}
          <section
            aria-label="Saved intervention scenarios"
            className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg items-stretch"
          >
            {simulations.map((sim, idx) => {
              const isSelected = idx === selectedIdx;
              const isBest = sim.simulatedCategory === 'Low' || sim.delta <= -25;
              const smokeText =
                sim.modifiedParams.smokingStatus === 'never'
                  ? 'Non-Smoker'
                  : sim.modifiedParams.smokingStatus === 'former'
                    ? 'Former Smoker'
                    : 'Smoker';
              return (
                <article
                  key={sim.simId ?? `${sim.label}-${idx}`}
                  onClick={() => setSelectedIdx(idx)}
                  className={`h-full rounded-lg p-gutter-lg flex flex-col justify-between gap-4 cursor-pointer transition-colors duration-state-change border ${
                    isSelected
                      ? 'bg-light-primary-container/30 dark:bg-dark-primary-container/60 border-light-primary/40 dark:border-dark-primary/50'
                      : isBest
                        ? 'bg-light-primary-container/20 dark:bg-dark-primary-container/35 border-transparent hover:border-light-outline-variant dark:hover:border-dark-outline-variant'
                        : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-transparent hover:border-light-outline-variant dark:hover:border-dark-outline-variant'
                  }`}
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-title text-title-md ${
                          isSelected || isBest
                            ? 'text-light-on-surface dark:text-dark-on-primary-container'
                            : 'text-light-on-surface dark:text-dark-on-surface'
                        }`}
                      >
                        {sim.label}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-full font-label text-label-sm whitespace-nowrap ${tierBadge(
                          sim.simulatedCategory
                        )}`}
                      >
                        {sim.simulatedCategory} Risk
                      </span>
                    </div>
                    {sim.isDemo && (
                      <span className="w-fit rounded-full bg-warning-container px-2.5 py-1 font-label text-label-sm text-on-warning-container">
                        Demo data
                      </span>
                    )}
                    <div className="flex items-baseline gap-2">
                      <span className="font-display text-display-lg text-light-primary dark:text-dark-primary tabular-nums">
                        {sim.simulatedScore}%
                      </span>
                      <span
                        className={`font-mono text-mono-sm tabular-nums ${
                          sim.delta <= 0
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-error dark:text-dark-error'
                        }`}
                      >
                        {sim.delta > 0 ? `+${sim.delta}%` : `${sim.delta}%`} vs baseline
                      </span>
                    </div>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {sim.description}
                    </p>
                  </div>
                  <div
                    className={`rounded-md p-3 font-mono text-mono-sm tabular-nums ${
                      isSelected
                        ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-primary dark:text-dark-primary'
                        : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface'
                    }`}
                  >
                    SBP {sim.modifiedParams.systolicBp} • Chol {sim.modifiedParams.cholesterol} • BMI{' '}
                    {sim.modifiedParams.bmi.toFixed(1)} • {smokeText}
                  </div>
                </article>
              );
            })}
          </section>

          {/* Interactive SHAP Delta Breakdown */}
          {activeSim && (
            <section
              aria-labelledby="shap-delta-heading"
              className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="shap-delta-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                  SHAP Attribution Shift (Baseline vs. {activeSim.label})
                </h2>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  {activeSim.originalScore}% → {activeSim.simulatedScore}% ({activeSim.delta}%)
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
                {activeSim.shapShifts.length === 0 ? (
                  <p className="col-span-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-4 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    This preloaded demo plan has an example score but no model-computed SHAP data.
                    Generate model-based plans above to view attribution shifts.
                  </p>
                ) : (
                  activeSim.shapShifts.map((shift) => (
                    <div
                      key={shift.feature}
                      className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                          {shift.label}
                        </span>
                        <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums whitespace-nowrap">
                          {shift.beforeShap >= 0 ? '+' : ''}
                          {shift.beforeShap.toFixed(2)} → {shift.afterShap >= 0 ? '+' : ''}
                          {shift.afterShap.toFixed(2)}
                        </span>
                      </div>
                      <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {shift.summary}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
