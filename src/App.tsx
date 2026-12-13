import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminUsersModal } from './components/AdminUsersModal';
import { ConsultationView } from './components/ConsultationView';
import { IntroAnimation } from './components/IntroAnimation';
import { LoginView } from './components/LoginView';
import { NavRail } from './components/NavRail';
import { PatientDirectoryView } from './components/PatientDirectoryView';
import { PatientProfileView } from './components/PatientProfileView';
import { ReportsView } from './components/ReportsView';
import { SimulationView } from './components/SimulationView';
import { markIntroSeen, shouldShowIntro } from './lib/introSession';
import {
  getPatientDetailApi,
  getPatientsApi,
  getReportsApi,
  getSimulationsApi,
  setAuthToken,
} from './lib/api';
import type {
  AppView,
  AuthUser,
  ClinicMetrics,
  ClinicalParameters,
  ClinicalReportRecord,
  PatientSummary,
  RiskAssessment,
  SimulationResult,
} from './types/cardiotwin';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeView, setActiveView] = useState<AppView>('consultation');
  const [showIntro, setShowIntro] = useState(shouldShowIntro);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return true;
  });

  const handleToggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next);
      }
      return next;
    });
  }, []);

  // Clinic Roster State
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [metrics, setMetrics] = useState<ClinicMetrics>({
    totalPatients: 0,
    highRiskDue: 0,
    assessmentsThisMonth: 0,
    avgSimulatedDrop: 19,
    simulationPlanCount: 3,
  });
  const [patientsLoading, setPatientsLoading] = useState(false);

  // Active Patient Twin State
  const [selectedPatientId, setSelectedPatientId] = useState<string>('pat-1042');
  const [patientDetail, setPatientDetail] = useState<{
    patientId: string;
    code: string;
    name: string;
    age: number;
    gender: 'Male' | 'Female' | 'Other';
    contact: string;
    history: string;
    enrolledAt: string;
    isDemo: boolean;
  } | null>(null);
  const [latestParams, setLatestParams] = useState<ClinicalParameters | null>(null);
  const [assessments, setAssessments] = useState<RiskAssessment[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Simulations & Reports State
  const [simulations, setSimulations] = useState<SimulationResult[]>([]);
  const [simsLoading, setSimsLoading] = useState(false);
  const [reports, setReports] = useState<ClinicalReportRecord[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);

  // Admin modal & feedback toast
  const [showUserMgmt, setShowUserMgmt] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!showIntro) return;
    markIntroSeen();
  }, [showIntro]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 3200);
  }, []);

  const loadDirectory = useCallback(async () => {
    setPatientsLoading(true);
    try {
      const data = await getPatientsApi();
      setPatients(data.patients);
      setMetrics(data.metrics);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load patients.');
    } finally {
      setPatientsLoading(false);
    }
  }, [showToast]);

  const loadPatientDetail = useCallback(
    async (patientId: string) => {
      setDetailLoading(true);
      try {
        const detail = await getPatientDetailApi(patientId);
        setPatientDetail(detail.patient);
        setLatestParams(detail.latestParams);
        setAssessments(detail.assessments);
        const latest = detail.assessments[detail.assessments.length - 1];
        if (latest) {
          setSimsLoading(true);
          try {
            const simList = await getSimulationsApi(latest.assessmentId);
            setSimulations(simList);
          } finally {
            setSimsLoading(false);
          }
        } else {
          setSimulations([]);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load patient details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [showToast]
  );

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    try {
      const list = await getReportsApi();
      setReports(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load reports.');
    } finally {
      setReportsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!user) return;
    loadDirectory();
    loadPatientDetail(selectedPatientId);
    loadReports();
  }, [user, loadDirectory, loadPatientDetail, loadReports, selectedPatientId]);

  function handleAuthenticated(authedUser: AuthUser) {
    setUser(authedUser);
    setActiveView('consultation');
    showToast(`Signed in as ${authedUser.fullName}.`);
  }

  const handleIntroComplete = useCallback(() => {
    setShowIntro(false);
  }, []);

  function handleSignOut() {
    setAuthToken(null);
    setUser(null);
    setPatients([]);
    setReports([]);
    window.location.assign('/');
  }

  function handleSelectPatientAndGo(patientId: string, view: AppView) {
    setSelectedPatientId(patientId);
    setActiveView(view);
  }

  function handlePatientCreated(created: PatientSummary) {
    setSelectedPatientId(created.patientId);
    loadDirectory();
    loadPatientDetail(created.patientId);
    loadReports();
  }

  function handleAssessmentSaved(newAssessment: RiskAssessment) {
    setAssessments((prev) => [...prev, newAssessment]);
    loadDirectory();
    loadPatientDetail(selectedPatientId);
    loadReports();
  }

  async function handleSimulationSaved() {
    const latest = assessments[assessments.length - 1];
    if (latest) {
      const simList = await getSimulationsApi(latest.assessmentId);
      setSimulations(simList);
    }
    loadDirectory();
    loadReports();
  }

  if (!user) {
    if (showIntro) {
      return <IntroAnimation onComplete={handleIntroComplete} />;
    }

    return (
      <>
        <LoginView
          onAuthenticated={handleAuthenticated}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
        />
        {toastMsg && (
          <div
            role="status"
            className="fixed bottom-6 right-6 z-50 rounded-full bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface px-5 py-3 flex items-center gap-2.5 shadow-lg"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              check_circle
            </span>
            <span className="font-body text-body-md">{toastMsg}</span>
          </div>
        )}
      </>
    );
  }

  const latestAssessment =
    assessments.length > 0 ? assessments[assessments.length - 1] : null;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased transition-colors duration-state-change">
      <NavRail
        activeView={activeView}
        onNavigate={setActiveView}
        user={user}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        onSignOut={handleSignOut}
        onOpenUserMgmt={user.role === 'admin' ? () => setShowUserMgmt(true) : undefined}
      />

      <main className="flex-1 min-w-0 p-gutter-lg lg:p-gutter-xl pb-24">
        {activeView === 'directory' && (
          <PatientDirectoryView
            patients={patients}
            metrics={metrics}
            loading={patientsLoading}
            onSelectConsultation={(id) => handleSelectPatientAndGo(id, 'consultation')}
            onSelectProfile={(id) => handleSelectPatientAndGo(id, 'profile')}
            onPatientCreated={handlePatientCreated}
            onToast={showToast}
          />
        )}

        {activeView === 'profile' && (
          <PatientProfileView
            patient={patientDetail}
            latestParams={latestParams}
            assessments={assessments}
            loading={detailLoading}
            onStartConsultation={() => setActiveView('consultation')}
            onToast={showToast}
          />
        )}

        {activeView === 'consultation' && (
          <ConsultationView
            patient={patientDetail}
            latestParams={latestParams}
            latestAssessment={latestAssessment}
            onAssessmentSaved={handleAssessmentSaved}
            onSimulationSaved={handleSimulationSaved}
            onToast={showToast}
          />
        )}

        {activeView === 'simulation' && (
          <SimulationView
            patient={patientDetail}
            latestAssessment={latestAssessment}
            simulations={simulations}
            loading={simsLoading}
            onSimulationCreated={handleSimulationSaved}
            onToast={showToast}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            reports={reports}
            loading={reportsLoading}
            user={user}
            onToast={showToast}
          />
        )}
      </main>

      {showUserMgmt && user.role === 'admin' && (
        <AdminUsersModal onClose={() => setShowUserMgmt(false)} onToast={showToast} />
      )}

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 rounded-full bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface px-5 py-3 flex items-center gap-2.5 shadow-lg"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            check_circle
          </span>
          <span className="font-body text-body-md">{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
