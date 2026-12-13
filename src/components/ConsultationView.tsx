import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  downloadReportPdfApi,
  getLatestSensorApi,
  getMlStatusApi,
  isMlBridgeUnavailableError,
  predictRiskApi,
  pushHardwareSensorApi,
  simulateScenarioApi,
} from '../lib/api';
import type {
  ActivityLevel,
  ClinicalParameters,
  MlBridgeStatus,
  RiskAssessment,
  RiskCategory,
  SensorReading,
  SimulationResult,
  SmokingStatus,
} from '../types/cardiotwin';

interface ConsultationViewProps {
  patient: {
    patientId: string;
    code: string;
    name: string;
    age: number;
    gender: 'Male' | 'Female' | 'Other';
    history: string;
    isDemo: boolean;
  } | null;
  latestParams: ClinicalParameters | null;
  latestAssessment: RiskAssessment | null;
  onAssessmentSaved: (assessment: RiskAssessment) => void;
  onSimulationSaved: () => void;
  onToast: (msg: string) => void;
}

export function ConsultationView({
  patient,
  latestParams,
  latestAssessment,
  onAssessmentSaved,
  onSimulationSaved,
  onToast,
}: ConsultationViewProps) {
  // Clinical Form State
  const [sbp, setSbp] = useState(latestParams?.systolicBp ?? 154);
  const [dbp, setDbp] = useState(latestParams?.diastolicBp ?? 94);
  const [chol, setChol] = useState(latestParams?.cholesterol ?? 248);
  const [bmi, setBmi] = useState(latestParams?.bmi ?? 29.4);
  const [smokingStatus, setSmokingStatus] = useState<SmokingStatus>(
    latestParams?.smokingStatus ?? 'current'
  );
  const [physicalActivity, setPhysicalActivity] = useState<ActivityLevel>(
    latestParams?.physicalActivity ?? 'sedentary'
  );
  const [familyHistory, setFamilyHistory] = useState<boolean>(latestParams?.familyHistory ?? true);
  const [diabetes, setDiabetes] = useState<boolean>(latestParams?.diabetes ?? false);
  const [copd, setCopd] = useState<boolean>(latestParams?.copd ?? false);
  const [thyroidIssue, setThyroidIssue] = useState<boolean>(latestParams?.thyroidIssue ?? false);
  const [kidneyIssue, setKidneyIssue] = useState<boolean>(latestParams?.kidneyIssue ?? false);
  const [hdl, setHdl] = useState<string>(latestParams?.hdl != null ? String(latestParams.hdl) : '');
  const [ldl, setLdl] = useState<string>(latestParams?.ldl != null ? String(latestParams.ldl) : '');
  const [triglycerides, setTriglycerides] = useState<string>(
    latestParams?.triglycerides != null ? String(latestParams.triglycerides) : ''
  );
  const [glucose, setGlucose] = useState<string>(
    latestParams?.glucose != null ? String(latestParams.glucose) : ''
  );
  const [showComorbidities, setShowComorbidities] = useState(false);
  const [showLipidPanel, setShowLipidPanel] = useState(false);

  // Hardware & Live Telemetry State
  const [sensorMode, setSensorMode] = useState<'simulator' | 'raspberry-pi-4'>('simulator');
  const [simulateLowPi, setSimulateLowPi] = useState(false);
  const [manualHrOverride, setManualHrOverride] = useState<string>('');
  const [sensor, setSensor] = useState<SensorReading>({
    patientId: patient?.patientId ?? 'pat-1042',
    heartRate: latestAssessment?.heartRate ?? 78,
    spo2: latestAssessment?.spo2 ?? 97,
    temperature: latestAssessment?.temperature ?? 36.8,
    perfusionIndex: 0.14,
    ecgWaveform: [],
    rhythmStatus: 'Normal Sinus Rhythm',
    source: 'simulator',
    timestamp: new Date().toISOString(),
  });

  // Assessment & Simulation State
  const [activeAssessment, setActiveAssessment] = useState<RiskAssessment | null>(latestAssessment);
  const [scoringLoading, setScoringLoading] = useState(false);
  const [mlStatus, setMlStatus] = useState<MlBridgeStatus | null>(null);
  const [mlError, setMlError] = useState<string | null>(null);

  // Simulation Sliders
  const [simSbp, setSimSbp] = useState(128);
  const [simChol, setSimChol] = useState(195);
  const [simBmi, setSimBmi] = useState(25.5);
  const [quitSmoking, setQuitSmoking] = useState(true);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [savingSim, setSavingSim] = useState(false);

  // Sync form & assessment when patient changes
  useEffect(() => {
    setSbp(latestParams?.systolicBp ?? 154);
    setDbp(latestParams?.diastolicBp ?? 94);
    setChol(latestParams?.cholesterol ?? 248);
    setBmi(latestParams?.bmi ?? 29.4);
    setSmokingStatus(latestParams?.smokingStatus ?? 'current');
    setPhysicalActivity(latestParams?.physicalActivity ?? 'sedentary');
    setFamilyHistory(latestParams?.familyHistory ?? true);
    setDiabetes(latestParams?.diabetes ?? false);
    setCopd(latestParams?.copd ?? false);
    setThyroidIssue(latestParams?.thyroidIssue ?? false);
    setKidneyIssue(latestParams?.kidneyIssue ?? false);
    setHdl(latestParams?.hdl != null ? String(latestParams.hdl) : '');
    setLdl(latestParams?.ldl != null ? String(latestParams.ldl) : '');
    setTriglycerides(latestParams?.triglycerides != null ? String(latestParams.triglycerides) : '');
    setGlucose(latestParams?.glucose != null ? String(latestParams.glucose) : '');
    setActiveAssessment(latestAssessment);

    // Initialize simulation sliders to a helpful preventive target
    const baseSbp = latestParams?.systolicBp ?? 154;
    const baseChol = latestParams?.cholesterol ?? 248;
    const baseBmi = latestParams?.bmi ?? 29.4;
    setSimSbp(Math.max(115, baseSbp - 26));
    setSimChol(Math.max(165, baseChol - 53));
    setSimBmi(Number(Math.max(22.0, baseBmi - 3.9).toFixed(1)));
    setQuitSmoking(latestParams?.smokingStatus === 'current');
  }, [patient?.patientId, latestParams, latestAssessment]);

  // 1-second physiological telemetry polling (supports both Built-in Simulator and Raspberry Pi 4 REST stream)
  useEffect(() => {
    if (!patient) return;
    let active = true;

    async function pollSensor() {
      try {
        const frame = await getLatestSensorApi(patient!.patientId, sensorMode, simulateLowPi);
        if (active) setSensor(frame);
      } catch {
        // Keep last frame cleanly on transient poll errors
      }
    }

    pollSensor();
    const timer = setInterval(pollSensor, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [patient?.patientId, sensorMode, simulateLowPi]);

  useEffect(() => {
    let mounted = true;
    getMlStatusApi()
      .then((status) => {
        if (mounted) {
          setMlStatus(status);
          setMlError(status.activeEngine === 'unavailable' ? status.error ?? 'ML service unavailable.' : null);
        }
      })
      .catch((error: unknown) => {
        if (mounted) {
          setMlError(error instanceof Error ? error.message : 'Unable to check ML service status.');
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Live simulation recomputation against backend ensemble engine
  useEffect(() => {
    if (!patient || !activeAssessment) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const simSmoking: SmokingStatus = quitSmoking ? 'never' : smokingStatus;
        const result = await simulateScenarioApi({
          assessmentId: activeAssessment.assessmentId,
          patientId: patient.patientId,
          systolicBp: simSbp,
          cholesterol: simChol,
          bmi: simBmi,
          smokingStatus: simSmoking,
          physicalActivity,
          persist: false,
        });
        if (!cancelled) setSimResult(result);
      } catch (error) {
        if (!cancelled && isMlBridgeUnavailableError(error)) {
          setMlError(error.message);
        }
      }
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    patient?.patientId,
    activeAssessment?.assessmentId,
    simSbp,
    simChol,
    simBmi,
    quitSmoking,
    smokingStatus,
    physicalActivity,
  ]);

  // Build SVG path from live ECG samples
  const ecgPath = useMemo(() => {
    const samples = sensor.ecgWaveform;
    if (!samples || samples.length < 4) {
      return 'M0,42 L28,42 L34,37 L40,42 L50,42 L54,46 L59,12 L64,54 L69,42 L82,42 L90,34 L98,42 L138,42 L144,37 L150,42 L160,42 L164,46 L169,12 L174,54 L179,42 L192,42 L200,34 L208,42 L248,42 L254,37 L260,42 L270,42 L274,46 L279,12 L284,54 L289,42 L302,42 L310,34 L318,42 L358,42 L364,37 L370,42 L380,42 L384,46 L389,12 L394,54 L399,42 L412,42 L420,34 L428,42 L460,42';
    }
    return samples
      .map((val, idx) => {
        const x = ((idx / (samples.length - 1)) * 460).toFixed(1);
        const y = (42 - val * 30).toFixed(1);
        return `${idx === 0 ? 'M' : 'L'}${x},${y}`;
      })
      .join(' ');
  }, [sensor.ecgWaveform]);

  if (!patient) {
    return (
      <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-xl text-center">
        <p className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
          Select a patient from the directory to begin consultation.
        </p>
      </div>
    );
  }

  const effectiveHr =
    manualHrOverride.trim() !== '' && !Number.isNaN(Number(manualHrOverride))
      ? Number(manualHrOverride)
      : sensor.heartRate;

  const isLowSignal = sensor.perfusionIndex < 0.05;

  function riskBadgeProps(cat: RiskCategory) {
    if (cat === 'High') {
      return {
        bg: 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container',
        textCls: 'text-light-error dark:text-dark-error',
        icon: 'error',
      };
    }
    if (cat === 'Medium') {
      return {
        bg: 'bg-warning-container text-on-warning-container',
        textCls: 'text-warning dark:text-warning-container',
        icon: 'warning',
      };
    }
    return {
      bg: 'bg-success-container text-on-success-container',
      textCls: 'text-success dark:text-success-container',
      icon: 'check_circle',
    };
  }

  async function handleRunBaselineAssessment(e: FormEvent) {
    e.preventDefault();
    if (!patient) return;
    if (isLowSignal && manualHrOverride.trim() === '') {
      onToast('Low Perfusion Index detected. Re-position sensor or enter manual HR override.');
      return;
    }

    setScoringLoading(true);
    try {
      const parseOptional = (raw: string) =>
        raw.trim() !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : null;

      const updated = await predictRiskApi({
        patientId: patient.patientId,
        systolicBp: Number(sbp),
        diastolicBp: Number(dbp),
        cholesterol: Number(chol),
        bmi: Number(bmi),
        smokingStatus,
        physicalActivity,
        familyHistory,
        diabetes,
        thyroidIssue,
        kidneyIssue,
        copd,
        chronicRespiratory: false,
        hdl: parseOptional(hdl),
        ldl: parseOptional(ldl),
        triglycerides: parseOptional(triglycerides),
        glucose: parseOptional(glucose),
        heartRate: effectiveHr,
        spo2: sensor.spo2,
        temperature: sensor.temperature,
      });
      setActiveAssessment(updated);
      setMlError(null);
      onAssessmentSaved(updated);
      getMlStatusApi()
        .then((status) => {
          setMlStatus(status);
          setMlError(status.activeEngine === 'unavailable' ? status.error ?? 'ML service unavailable.' : null);
        })
        .catch(() => {});
      onToast(`Priority Index (${updated.modelScore}) and CT-Explain attributions saved.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to compute the Priority Index.';
      setMlError(isMlBridgeUnavailableError(err) ? err.message : null);
      onToast(message);
    } finally {
      setScoringLoading(false);
    }
  }

  async function handleApplyManualHrOverride() {
    if (!patient || !manualHrOverride.trim()) return;
    const hrVal = Math.min(220, Math.max(35, Number(manualHrOverride)));
    try {
      const frame = await pushHardwareSensorApi({
        patientId: patient.patientId,
        heartRate: hrVal,
        spo2: sensor.spo2,
        temperature: sensor.temperature,
        perfusionIndex: 0.12,
        source: 'manual-override',
      });
      setSensor(frame);
      setSimulateLowPi(false);
      onToast(`Manual heart rate override (${hrVal} bpm) applied.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Override failed.');
    }
  }

  async function handleSaveScenario() {
    if (!patient || !activeAssessment) return;
    setSavingSim(true);
    try {
      const simSmoking: SmokingStatus = quitSmoking ? 'never' : smokingStatus;
      const saved = await simulateScenarioApi({
        assessmentId: activeAssessment.assessmentId,
        patientId: patient.patientId,
        systolicBp: simSbp,
        cholesterol: simChol,
        bmi: simBmi,
        smokingStatus: simSmoking,
        physicalActivity,
        label: `Consult Plan (SBP ${simSbp}${quitSmoking ? ', Quit' : ''})`,
        persist: true,
      });
      setSimResult(saved);
      setMlError(null);
      onSimulationSaved();
      onToast(`Scenario saved to consultation ${patient.code} audit log.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save scenario.';
      setMlError(isMlBridgeUnavailableError(err) ? err.message : null);
      onToast(message);
    } finally {
      setSavingSim(false);
    }
  }

  function handleResetSimulation() {
    setSimSbp(sbp);
    setSimChol(chol);
    setSimBmi(bmi);
    setQuitSmoking(false);
  }

  async function handleDownloadPdf() {
    if (!activeAssessment) return;
    try {
      await downloadReportPdfApi(
        activeAssessment.assessmentId,
        `${patient!.code.replaceAll('#', '')}-Clinical-Report.pdf`
      );
      onToast(`Clinical report for ${patient!.code} downloaded.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF export failed.');
    }
  }

  const baseScore = activeAssessment?.modelScore ?? null;
  const baseCategory = activeAssessment?.riskCategory;
  const baseBadge = baseCategory ? riskBadgeProps(baseCategory) : null;
  const projectedScore = simResult?.simulatedScore ?? baseScore;
  const projectedCategory = simResult?.simulatedCategory ?? baseCategory;
  const projectedBadge = projectedCategory ? riskBadgeProps(projectedCategory) : null;
  const delta = projectedScore !== null && baseScore !== null ? projectedScore - baseScore : null;

  const formattedTime = new Date(sensor.timestamp).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  return (
    <div className="flex flex-col gap-gutter-lg">
      {(mlError || (mlStatus?.activeEngine === 'unavailable' && mlStatus.error)) && (
        <div
          role="alert"
          className="rounded-lg border border-light-error/30 dark:border-dark-error/30 bg-light-error-container dark:bg-dark-error-container px-5 py-4 text-light-on-error-container dark:text-dark-on-error-container"
        >
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">error</span>
            <div>
              <p className="font-label text-label-lg">ML service unavailable</p>
              <p className="font-body text-body-md">{mlError ?? mlStatus?.error}</p>
              <p className="mt-1 font-body text-body-sm">
                Assessment and simulation require the configured .joblib model; no fallback score was used.
              </p>
            </div>
          </div>
        </div>
      )}
      {/* Top Patient & Hardware Status Header */}
      <header className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col xl:flex-row xl:items-center justify-between gap-gutter-md">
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
            <span className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {patient.age} yrs, {patient.gender} • Live Consultation
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Hardware Telemetry Source Toggle */}
            <button
              type="button"
              onClick={() =>
                setSensorMode((prev) =>
                  prev === 'simulator' ? 'raspberry-pi-4' : 'simulator'
                )
              }
              title="Switch between Built-in 1s Simulator and Raspberry Pi 4 REST stream"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-sm hover:opacity-90 transition-opacity cursor-pointer"
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                sensors
              </span>
              <span>
                {sensorMode === 'simulator'
                  ? 'Simulator • Streaming (1s)'
                  : 'Raspberry Pi 4 • REST Ready'}
              </span>
            </button>

            {/* Perfusion Index Signal-Quality Gate */}
            <button
              type="button"
              onClick={() => setSimulateLowPi((prev) => !prev)}
              title="Click to preview low perfusion index signal gate (PI < 0.05)"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-label text-label-sm transition-colors duration-state-change cursor-pointer ${
                isLowSignal
                  ? 'bg-warning-container text-on-warning-container'
                  : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container hover:opacity-90'
              }`}
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                {isLowSignal ? 'warning' : 'verified'}
              </span>
              <span className="tabular-nums">
                {isLowSignal
                  ? `PI ${sensor.perfusionIndex.toFixed(2)} • Low Signal`
                  : `PI ${sensor.perfusionIndex.toFixed(2)} • Good PPG Signal`}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={!activeAssessment}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary transition-colors duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              picture_as_pdf
            </span>
            <span>Download PDF Report</span>
          </button>
        </div>
      </header>

      {/* Signal Quality Warning Banner (Shown when PI < 0.05) */}
      {isLowSignal && (
        <div
          role="alert"
          className="rounded-lg bg-warning-container text-on-warning-container p-gutter-md flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              warning
            </span>
            <div className="flex flex-col">
              <span className="font-title text-title-md">
                Low Perfusion Index Detected (PI {sensor.perfusionIndex.toFixed(2)} &lt; 0.05)
              </span>
              <span className="font-body text-body-md">
                Motion artefact on MAX30102 finger clip. Re-position sensor or enter a manual heart rate override before scoring.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="number"
              min="40"
              max="200"
              value={manualHrOverride}
              onChange={(e) => setManualHrOverride(e.target.value)}
              placeholder="Manual HR (bpm)"
              aria-label="Manual Heart Rate Override"
              className="w-36 rounded-full bg-light-surface-container-lowest border border-warning/40 px-3 py-1.5 font-mono text-mono-sm text-light-on-surface tabular-nums focus:outline-none"
            />
            {manualHrOverride.trim() !== '' && (
              <button
                type="button"
                onClick={handleApplyManualHrOverride}
                className="px-3.5 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm cursor-pointer"
              >
                Apply HR
              </button>
            )}
            <button
              type="button"
              onClick={() => setSimulateLowPi(false)}
              className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-warning text-on-warning font-label text-label-sm cursor-pointer"
            >
              Re-position Sensor
            </button>
          </div>
        </div>
      )}

      {/* 3-Zone Telemetry-First Consultation Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-lg items-start">
        {/* ZONE 1 (Left, 3 cols): Clinical Parameters & History */}
        <section
          aria-labelledby="clinical-params-heading"
          className="xl:col-span-3 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
        >
          <header>
            <h2 id="clinical-params-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
              Clinical Parameters
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Entered at consultation
            </p>
          </header>

          <form className="flex flex-col gap-gutter-md" onSubmit={handleRunBaselineAssessment}>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Systolic BP (mmHg)
                </span>
                <input
                  type="number"
                  value={sbp}
                  min={80}
                  max={240}
                  onChange={(e) => setSbp(Number(e.target.value))}
                  className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Diastolic BP (mmHg)
                </span>
                <input
                  type="number"
                  value={dbp}
                  min={50}
                  max={150}
                  onChange={(e) => setDbp(Number(e.target.value))}
                  className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Cholesterol (mg/dL)
                </span>
                <input
                  type="number"
                  value={chol}
                  min={100}
                  max={450}
                  onChange={(e) => setChol(Number(e.target.value))}
                  className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  BMI (kg/m²)
                </span>
                <input
                  type="number"
                  step="0.1"
                  value={bmi}
                  min={15}
                  max={50}
                  onChange={(e) => setBmi(Number(e.target.value))}
                  className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Smoking Status
              </span>
              <select
                value={smokingStatus}
                onChange={(e) => setSmokingStatus(e.target.value as SmokingStatus)}
                className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
              >
                <option value="current">Current Smoker</option>
                <option value="former">Former Smoker</option>
                <option value="never">Non-Smoker</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Physical Activity
              </span>
              <select
                value={physicalActivity}
                onChange={(e) => setPhysicalActivity(e.target.value as ActivityLevel)}
                className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
              >
                <option value="sedentary">Sedentary (&lt; 30 min/wk)</option>
                <option value="moderate">Moderate (150 min/wk)</option>
                <option value="active">Active (&gt; 300 min/wk)</option>
              </select>
            </label>

            <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Family History &amp; Comorbidities
                </span>
                <button
                  type="button"
                  onClick={() => setShowComorbidities((v) => !v)}
                  className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
                >
                  {showComorbidities ? 'Done' : 'Edit'}
                </button>
              </div>
              {!showComorbidities ? (
                <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  {patient.history}
                </span>
              ) : (
                <div className="flex flex-col gap-1.5 pt-1 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={familyHistory}
                      onChange={(e) => setFamilyHistory(e.target.checked)}
                      className="text-light-primary dark:text-dark-primary"
                    />
                    <span>Family CAD History</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={diabetes}
                      onChange={(e) => setDiabetes(e.target.checked)}
                      className="text-light-primary dark:text-dark-primary"
                    />
                    <span>Diabetes Mellitus</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={thyroidIssue}
                      onChange={(e) => setThyroidIssue(e.target.checked)}
                      className="text-light-primary dark:text-dark-primary"
                    />
                    <span>Thyroid Disorder</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={kidneyIssue}
                      onChange={(e) => setKidneyIssue(e.target.checked)}
                      className="text-light-primary dark:text-dark-primary"
                    />
                    <span>Renal / Kidney Issue</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={copd}
                      onChange={(e) => setCopd(e.target.checked)}
                      className="text-light-primary dark:text-dark-primary"
                    />
                    <span>COPD / Respiratory</span>
                  </label>
                </div>
              )}
            </div>

            <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Lipid &amp; Glucose Labs
                </span>
                <button
                  type="button"
                  onClick={() => setShowLipidPanel((v) => !v)}
                  className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
                >
                  {showLipidPanel ? 'Done' : 'Edit'}
                </button>
              </div>
              {!showLipidPanel ? (
                <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  {hdl || ldl || triglycerides || glucose
                    ? `HDL ${hdl || 'auto'} • LDL ${ldl || 'auto'} • TG ${triglycerides || 'auto'} • Glu ${glucose || 'auto'}`
                    : 'Auto-estimated from Total Cholesterol (click Edit for lab values)'}
                </span>
              ) : (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      HDL (mg/dL)
                    </span>
                    <input
                      type="number"
                      min={10}
                      max={150}
                      placeholder="40"
                      value={hdl}
                      onChange={(e) => setHdl(e.target.value)}
                      className="w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      LDL (mg/dL)
                    </span>
                    <input
                      type="number"
                      min={15}
                      max={400}
                      placeholder="Auto"
                      value={ldl}
                      onChange={(e) => setLdl(e.target.value)}
                      className="w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Triglycerides
                    </span>
                    <input
                      type="number"
                      min={20}
                      max={1000}
                      placeholder="120"
                      value={triglycerides}
                      onChange={(e) => setTriglycerides(e.target.value)}
                      className="w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Glucose (mg/dL)
                    </span>
                    <input
                      type="number"
                      min={40}
                      max={600}
                      placeholder={diabetes ? '150' : '102'}
                      value={glucose}
                      onChange={(e) => setGlucose(e.target.value)}
                      className="w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                    />
                  </label>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={scoringLoading}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary transition-colors duration-state-change cursor-pointer disabled:opacity-60"
            >
              <span>{scoringLoading ? 'Computing Model + SHAP...' : 'Run Risk Assessment'}</span>
            </button>
          </form>
        </section>

        {/* ZONE 2 (Center, 5 cols): Live Sensor Telemetry + ECG + AI Risk & SHAP Explainability */}
        <div className="xl:col-span-5 flex flex-col gap-gutter-lg">
          {/* Live Hardware Telemetry & Single-Lead ECG */}
          <section
            aria-labelledby="telemetry-heading"
            className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
          >
            <header className="flex items-center justify-between gap-2">
              <div>
                <h2 id="telemetry-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                  Live Physiological Telemetry
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Butterworth 0.5–4.0 Hz filtered stream
                </p>
              </div>
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {formattedTime} IST
              </span>
            </header>

            {/* 3 Vital Sensor Tiles */}
            <div className="grid grid-cols-3 gap-3 items-stretch">
              <div className="h-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Heart Rate
                </span>
                <div className="flex items-baseline gap-1">
                  <span className="font-mono text-mono-lg text-light-primary dark:text-dark-primary tabular-nums">
                    {effectiveHr}
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    bpm
                  </span>
                </div>
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  MAX30102 PPG
                </span>
              </div>

              <div className="h-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  SpO₂
                </span>
                <div className="flex items-baseline gap-1">
                  <span className="font-mono text-mono-lg text-light-primary dark:text-dark-primary tabular-nums">
                    {sensor.spo2}
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    %
                  </span>
                </div>
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Ratio-of-ratios
                </span>
              </div>

              <div className="h-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Body Temp
                </span>
                <div className="flex items-baseline gap-1">
                  <span className="font-mono text-mono-lg text-light-primary dark:text-dark-primary tabular-nums">
                    {sensor.temperature.toFixed(1)}
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    °C
                  </span>
                </div>
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  MLX90614 IR
                </span>
              </div>
            </div>

            {/* Single-Lead ECG Waveform (AD8232) */}
            <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                  Single-Lead ECG Trace (AD8232 • 50 Hz Notch)
                </span>
                <span className="font-label text-label-sm text-light-primary dark:text-dark-primary whitespace-nowrap">
                  {sensor.rhythmStatus}
                </span>
              </div>
              <svg
                viewBox="0 0 460 72"
                className="w-full h-16 text-light-tertiary dark:text-dark-primary"
                role="img"
                aria-label={`Single-lead ECG waveform showing ${sensor.rhythmStatus} at ${effectiveHr} bpm`}
              >
                <line
                  x1="0"
                  y1="36"
                  x2="460"
                  y2="36"
                  stroke="currentColor"
                  strokeOpacity="0.15"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <path
                  d={ecgPath}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </section>

          {/* AI Risk Score & SHAP Explainability Card */}
          <section
            aria-labelledby="risk-shap-heading"
            className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
          >
            <header className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  CardioTwin-H Priority Index
                </span>
                {activeAssessment && baseBadge ? (
                  <>
                    <div className="flex items-baseline gap-3">
                      <span className="font-display text-display-lg text-light-primary dark:text-dark-primary tabular-nums">
                        {baseScore}%
                      </span>
                      <span
                        role="status"
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-label text-label-sm ${baseBadge.bg}`}
                      >
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          {baseBadge.icon}
                        </span>
                        <span>{baseCategory} Risk</span>
                      </span>
                    </div>
                    {activeAssessment.isDemo && (
                      <span className="w-fit rounded-full bg-warning-container px-2.5 py-1 font-label text-label-sm text-on-warning-container">
                        Demo data
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                    No assessment yet
                  </span>
                )}
              </div>
              <div className="flex flex-col items-start sm:items-end gap-1 text-right">
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Inference source: {activeAssessment?.inferenceSource ?? mlStatus?.activeEngine ?? 'unavailable'}
                </span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Model: {activeAssessment?.modelName ?? mlStatus?.modelName ?? 'CardioTwin-H Core'} · Version:{' '}
                  {activeAssessment?.modelVersion ?? mlStatus?.modelVersion ?? 'not available'}
                </span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Artifact SHA-256: {(activeAssessment?.artifactHash ?? mlStatus?.artifactHash)?.slice(0, 16) ?? 'not available'}
                  {' · Schema: '}{activeAssessment?.schemaVersion ?? mlStatus?.schemaVersion ?? 'not available'}
                </span>
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Validation metrics:{' '}
                  {Object.entries(activeAssessment?.validationMetrics ?? mlStatus?.validationMetrics ?? {})
                    .map(([name, value]) => `${name}: ${value}`)
                    .join(' • ') || 'not available'}
                </span>
              </div>
            </header>

            {/* SHAP Ranked Factor Bars & Clinical Narrative */}
            <div className="flex flex-col gap-3 pt-2">
              <h2 id="risk-shap-heading" className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                Top Risk-Driving Factors (SHAP Attribution)
              </h2>

              {(activeAssessment?.shapFactors ?? []).slice(0, 4).map((factor, index) => {
                const isRisk = factor.shapValue >= 0;
                return (
                  <div
                    key={factor.feature}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                        {factor.label}
                      </span>
                      <span
                        className={`font-mono text-mono-sm tabular-nums whitespace-nowrap ${
                          isRisk
                            ? 'text-light-error dark:text-dark-error'
                            : 'text-light-primary dark:text-dark-primary'
                        }`}
                      >
                        {isRisk ? '+' : ''}
                        {factor.shapValue.toFixed(2)} risk
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          isRisk
                            ? 'bg-light-error dark:bg-dark-error'
                            : 'bg-light-primary dark:bg-dark-primary'
                        }`}
                        style={{ width: `${factor.barPct}%` }}
                      />
                    </div>
                    {index < 2 && (
                      <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                        {factor.narrative}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* ZONE 3 (Right, 4 cols): Live What-If Scenario Simulation Drawer */}
        <aside
          aria-labelledby="simulation-heading"
          className="xl:col-span-4 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
        >
          <header>
            <h2 id="simulation-heading" className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
              Scenario Simulation
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              What-if intervention modeling (patient history untouched)
            </p>
          </header>

          {/* Original vs Simulated Comparison Card */}
          <div className="rounded-md bg-light-primary-container/30 dark:bg-dark-primary-container/60 p-4 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3 items-center">
              <div className="flex flex-col">
                <span className="font-label text-label-sm text-light-on-primary-container dark:text-dark-on-primary-container">
                  Current Baseline
                </span>
                {baseScore !== null && baseBadge && baseCategory ? (
                  <>
                    <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {baseScore}%
                    </span>
                    <span className={`font-label text-label-sm ${baseBadge.textCls}`}>
                      {baseCategory} Risk
                    </span>
                  </>
                ) : (
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No assessment yet
                  </span>
                )}
              </div>
              <div className="flex flex-col">
                <span className="font-label text-label-sm text-light-on-primary-container dark:text-dark-on-primary-container">
                  Projected Risk
                </span>
                {projectedScore !== null && projectedBadge && projectedCategory ? (
                  <>
                    <span className="font-headline text-headline-lg text-light-primary dark:text-dark-primary tabular-nums">
                      {projectedScore}%
                    </span>
                    <span className={`font-label text-label-sm ${projectedBadge.textCls}`}>
                      {projectedCategory} Risk
                    </span>
                  </>
                ) : (
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No assessment yet
                  </span>
                )}
              </div>
            </div>
            <div className="pt-2 border-t border-light-outline-variant/50 dark:border-dark-outline-variant/50 flex items-center justify-between">
              <span className="font-label text-label-sm text-light-on-primary-container dark:text-dark-on-primary-container">
                Projected Delta
              </span>
              {delta !== null ? (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono text-mono-sm tabular-nums ${
                    delta <= 0
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                  }`}
                >
                  {delta > 0 ? `+${delta}%` : `${delta}%`} Risk
                </span>
              ) : (
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Not available
                </span>
              )}
            </div>
          </div>

          {/* Interactive Intervention Sliders */}
          <div className="flex flex-col gap-gutter-md">
            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Target Systolic BP
                </span>
                <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
                  {simSbp} mmHg
                </span>
              </div>
              <input
                type="range"
                min={105}
                max={185}
                value={simSbp}
                onChange={(e) => setSimSbp(Number(e.target.value))}
                className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Target Cholesterol
                </span>
                <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
                  {simChol} mg/dL
                </span>
              </div>
              <input
                type="range"
                min={140}
                max={300}
                value={simChol}
                onChange={(e) => setSimChol(Number(e.target.value))}
                className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Target BMI
                </span>
                <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
                  {simBmi.toFixed(1)} kg/m²
                </span>
              </div>
              <input
                type="range"
                min={19}
                max={36}
                step={0.5}
                value={simBmi}
                onChange={(e) => setSimBmi(Number(e.target.value))}
                className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 cursor-pointer">
              <div className="flex flex-col">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Smoking Cessation
                </span>
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Simulate transition to Non-Smoker
                </span>
              </div>
              <input
                type="checkbox"
                checked={quitSmoking}
                onChange={(e) => setQuitSmoking(e.target.checked)}
                className="w-5 h-5 rounded text-light-primary dark:text-dark-primary focus:ring-light-primary dark:focus:ring-dark-primary"
              />
            </label>
          </div>

          {/* Simulation Actions */}
          <footer className="pt-2 flex flex-col sm:flex-row items-center gap-3">
            <button
              type="button"
              onClick={handleResetSimulation}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-lg hover:opacity-90 transition-colors duration-state-change cursor-pointer"
            >
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={handleSaveScenario}
              disabled={savingSim || !activeAssessment}
              className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-colors duration-state-change cursor-pointer disabled:opacity-60"
            >
              <span>{savingSim ? 'Saving...' : 'Save Scenario'}</span>
            </button>
          </footer>
        </aside>
      </div>
    </div>
  );
}
