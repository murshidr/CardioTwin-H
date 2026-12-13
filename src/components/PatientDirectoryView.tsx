import { useState, type FormEvent } from 'react';
import { createPatientApi } from '../lib/api';
import type {
  ActivityLevel,
  ClinicMetrics,
  PatientSummary,
  RiskCategory,
  SmokingStatus,
} from '../types/cardiotwin';

interface PatientDirectoryViewProps {
  patients: PatientSummary[];
  metrics: ClinicMetrics;
  loading: boolean;
  onSelectConsultation: (patientId: string) => void;
  onSelectProfile: (patientId: string) => void;
  onPatientCreated: (patient: PatientSummary) => void;
  onToast: (msg: string) => void;
}

export function PatientDirectoryView({
  patients,
  metrics,
  loading,
  onSelectConsultation,
  onSelectProfile,
  onPatientCreated,
  onToast,
}: PatientDirectoryViewProps) {
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | RiskCategory>('all');
  const [showRegisterModal, setShowRegisterModal] = useState(false);

  // Register modal state
  const [name, setName] = useState('');
  const [age, setAge] = useState('48');
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [contact, setContact] = useState('+91 98400 ');
  const [history, setHistory] = useState('');
  const [sbp, setSbp] = useState('132');
  const [dbp, setDbp] = useState('84');
  const [chol, setChol] = useState('210');
  const [bmi, setBmi] = useState('26.4');
  const [smokingStatus, setSmokingStatus] = useState<SmokingStatus>('never');
  const [physicalActivity, setPhysicalActivity] = useState<ActivityLevel>('moderate');
  const [familyHistory, setFamilyHistory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredPatients = patients.filter((p) => {
    const matchesRisk = riskFilter === 'all' || p.latestRiskCategory === riskFilter;
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.code.toLowerCase().includes(q) ||
      p.history.toLowerCase().includes(q);
    return matchesRisk && matchesQuery;
  });

  function badgeClasses(category: RiskCategory): string {
    if (category === 'High') {
      return 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container';
    }
    if (category === 'Medium') {
      return 'bg-warning-container text-on-warning-container';
    }
    return 'bg-success-container text-on-success-container';
  }

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const created = await createPatientApi({
        name,
        age: Number(age),
        gender,
        contact,
        history: history || 'Primary care baseline enrollment',
        systolicBp: Number(sbp),
        diastolicBp: Number(dbp),
        cholesterol: Number(chol),
        bmi: Number(bmi),
        smokingStatus,
        physicalActivity,
        familyHistory,
      });
      onPatientCreated(created);
      setShowRegisterModal(false);
      setName('');
      setHistory('');
      onToast(`Registered ${created.name} (${created.code}) with baseline assessment.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to register patient.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Page Header */}
      <header className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-primary dark:text-dark-primary text-balance">
            Patient Directory
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            PHC Maduravoyal Registry • {metrics.totalPatients} Enrolled Patients
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowRegisterModal(true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary transition-colors duration-state-change shrink-0 whitespace-nowrap cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            person_add
          </span>
          <span>Register Patient</span>
        </button>
      </header>

      {/* Clinic Summary Metrics */}
      <section aria-label="Clinic summary" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
        <div className="h-full rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col justify-between gap-2">
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            High-Risk Follow-ups Due
          </span>
          <span className="font-display text-display-lg text-light-error dark:text-dark-error tabular-nums">
            {metrics.highRiskDue}
          </span>
          <span className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Prioritized for clinical review
          </span>
        </div>

        <div className="h-full rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col justify-between gap-2">
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Recorded Assessments
          </span>
          <span className="font-display text-display-lg text-light-primary dark:text-dark-primary tabular-nums">
            {metrics.assessmentsThisMonth}
          </span>
          <span className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            With live MAX30102 + AD8232 ECG
          </span>
        </div>

        <div className="h-full rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col justify-between gap-2">
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Avg. Simulated Risk Drop
          </span>
          <span className="font-display text-display-lg text-light-primary dark:text-dark-primary tabular-nums">
            -{metrics.avgSimulatedDrop}%
          </span>
          <span className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Across {metrics.simulationPlanCount} intervention plans
          </span>
        </div>
      </section>

      {/* Search, Filter & Patient Table */}
      <section aria-label="Patient roster" className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
          <label className="relative flex items-center w-full md:w-80">
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3.5 pointer-events-none"
            >
              search
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or Patient ID..."
              className="w-full rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant pl-10 pr-4 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by risk category">
            {(['all', 'High', 'Medium', 'Low'] as const).map((tier) => {
              const active = riskFilter === tier;
              const label =
                tier === 'all' ? `All (${patients.length})` : `${tier} Risk`;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setRiskFilter(tier)}
                  className={`px-3.5 py-1.5 rounded-full font-label text-label-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Loading clinic patient roster...
          </div>
        ) : filteredPatients.length === 0 ? (
          <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-8 text-center flex flex-col items-center gap-3">
            <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
              No patients match your current filter
            </p>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Adjust your search query or register a new patient into PHC Maduravoyal.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setRiskFilter('all');
              }}
              className="px-4 py-2 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm cursor-pointer hover:opacity-90"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <th className="py-3 px-3 font-label text-label-sm">Patient</th>
                  <th className="py-3 px-3 font-label text-label-sm">Patient ID</th>
                  <th className="py-3 px-3 font-label text-label-sm">Latest BP / HR</th>
                  <th className="py-3 px-3 font-label text-label-sm">Risk Score</th>
                  <th className="py-3 px-3 font-label text-label-sm">Category</th>
                  <th className="py-3 px-3 font-label text-label-sm">Last Visit</th>
                  <th className="py-3 px-3 font-label text-label-sm text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/50 dark:divide-dark-outline-variant/50">
                {filteredPatients.map((p) => (
                  <tr
                    key={p.patientId}
                    className="hover:bg-light-surface-container-low/60 dark:hover:bg-dark-surface-container/60 transition-colors duration-state-change"
                  >
                    <td className="py-3.5 px-3 font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                      <button
                        type="button"
                        onClick={() => onSelectProfile(p.patientId)}
                        className="text-left hover:underline cursor-pointer"
                      >
                        {p.name}
                      </button>{' '}
                      <span className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        • {p.age}
                        {p.gender[0]}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      {p.code}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {p.latestBp} mmHg • {p.latestHr} bpm
                    </td>
                    <td className="py-3.5 px-3 font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
                      {p.latestModelScore === null ? 'No assessment yet' : `${p.latestModelScore}%`}
                    </td>
                    <td className="py-3.5 px-3">
                      {p.latestRiskCategory ? (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-label text-label-sm whitespace-nowrap ${badgeClasses(
                            p.latestRiskCategory
                          )}`}
                        >
                          {p.latestRiskCategory} Risk
                        </span>
                      ) : (
                        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          Not assessed
                        </span>
                      )}
                      {p.isDemo && (
                        <span className="ml-2 inline-flex rounded-full bg-warning-container px-2.5 py-1 font-label text-label-sm text-on-warning-container">
                          Demo data
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      {formatDate(p.lastVisitDate)}
                    </td>
                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectProfile(p.patientId)}
                          className="px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high cursor-pointer"
                        >
                          Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectConsultation(p.patientId)}
                          className="px-3.5 py-1.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm hover:opacity-90 cursor-pointer"
                        >
                          Start Visit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Register Patient Modal */}
      {showRegisterModal && (
        <div
          className="fixed inset-0 z-50 bg-light-scrim/40 dark:bg-dark-scrim/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-patient-title"
        >
          <div className="w-full max-w-lg rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md shadow-xl max-h-[92vh] overflow-y-auto border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 id="register-patient-title" className="font-headline text-headline-md text-light-primary dark:text-dark-primary">
                  Register New Patient
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Enrolls patient into PHC Maduravoyal and runs the CT-Core Priority Index.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                aria-label="Close modal"
                className="w-9 h-9 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form className="flex flex-col gap-3.5" onSubmit={handleRegister}>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Full Name
                </span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Karthikeyan Natarajan"
                  className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Age (yrs)
                  </span>
                  <input
                    type="number"
                    min="18"
                    max="110"
                    required
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Gender
                  </span>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as 'Male' | 'Female' | 'Other')}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Contact
                  </span>
                  <input
                    type="text"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Systolic BP
                  </span>
                  <input
                    type="number"
                    min="80"
                    max="240"
                    value={sbp}
                    onChange={(e) => setSbp(e.target.value)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Diastolic BP
                  </span>
                  <input
                    type="number"
                    min="50"
                    max="150"
                    value={dbp}
                    onChange={(e) => setDbp(e.target.value)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Cholesterol
                  </span>
                  <input
                    type="number"
                    min="100"
                    max="450"
                    value={chol}
                    onChange={(e) => setChol(e.target.value)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    BMI
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    min="15"
                    max="50"
                    value={bmi}
                    onChange={(e) => setBmi(e.target.value)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Smoking Status
                  </span>
                  <select
                    value={smokingStatus}
                    onChange={(e) => setSmokingStatus(e.target.value as SmokingStatus)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    <option value="never">Non-Smoker</option>
                    <option value="former">Former Smoker</option>
                    <option value="current">Current Smoker</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Physical Activity
                  </span>
                  <select
                    value={physicalActivity}
                    onChange={(e) => setPhysicalActivity(e.target.value as ActivityLevel)}
                    className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    <option value="sedentary">Sedentary</option>
                    <option value="moderate">Moderate</option>
                    <option value="active">Active</option>
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Clinical History Summary
                </span>
                <input
                  type="text"
                  value={history}
                  onChange={(e) => setHistory(e.target.value)}
                  placeholder="e.g. Borderline hypertension, family CAD history"
                  className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant"
                />
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={familyHistory}
                  onChange={(e) => setFamilyHistory(e.target.checked)}
                  className="w-4 h-4 rounded text-light-primary dark:text-dark-primary focus:ring-light-primary dark:focus:ring-dark-primary"
                />
                <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  Positive premature family history of CAD
                </span>
              </label>

              {formError && (
                <div className="rounded-md bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container p-3 font-body text-body-md">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  className="px-4 py-2 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-lg hover:opacity-90 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Registering...' : 'Save & Run Baseline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
