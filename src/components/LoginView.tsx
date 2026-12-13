import { useState, type FormEvent } from 'react';
import { loginApi } from '../lib/api';
import type { AuthUser, UserRole } from '../types/cardiotwin';

interface LoginViewProps {
  onAuthenticated: (user: AuthUser) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function LoginView({ onAuthenticated, isDark, onToggleTheme }: LoginViewProps) {
  const [role, setRole] = useState<UserRole>('doctor');
  const [email, setEmail] = useState('demo.doctor@example.invalid');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleSelectRole(nextRole: UserRole) {
    setRole(nextRole);
    setError(null);
    if (nextRole === 'doctor') {
      setEmail('demo.doctor@example.invalid');
    } else {
      setEmail('demo.admin@example.invalid');
    }
    setPassword('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await loginApi(email, password);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-light-surface dark:bg-dark-surface flex items-center justify-center p-gutter-lg pb-24 relative transition-colors duration-state-change">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label="Toggle light or dark theme"
        className="fixed top-6 right-6 inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors duration-state-change cursor-pointer"
      >
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          contrast
        </span>
        <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
      </button>

      <div className="w-full max-w-md rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-xl flex flex-col gap-gutter-lg border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
        {/* Brand Identity — BFT × CardioTwin-H */}
        <header className="flex flex-col items-center text-center gap-3">
          <img
            src="/assets/cardiotwin-wordmark-light.svg"
            alt="CardioTwin-H"
            className="h-12 w-auto object-contain block dark:hidden"
          />
          <img
            src="/assets/cardiotwin-wordmark-dark.svg"
            alt="CardioTwin-H"
            className="h-12 w-auto object-contain hidden dark:block"
          />
          <div className="flex flex-col gap-1">
            <h1 className="font-headline text-headline-md text-light-primary dark:text-dark-primary">
              CardioTwin-H by BFT
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
              Primary-Care Cardiovascular Digital Twin &amp; Risk Platform
            </p>
          </div>
        </header>

        {/* Role Selector (Doctor / Clinic Admin) */}
        <div
          className="grid grid-cols-2 gap-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container p-1"
          role="tablist"
          aria-label="User role"
        >
          <button
            type="button"
            onClick={() => handleSelectRole('doctor')}
            role="tab"
            aria-selected={role === 'doctor'}
            className={`px-4 py-2 rounded-full font-label text-label-sm transition-colors duration-state-change cursor-pointer ${
              role === 'doctor'
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'bg-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            Doctor
          </button>
          <button
            type="button"
            onClick={() => handleSelectRole('admin')}
            role="tab"
            aria-selected={role === 'admin'}
            className={`px-4 py-2 rounded-full font-label text-label-sm transition-colors duration-state-change cursor-pointer ${
              role === 'admin'
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'bg-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            Clinic Admin
          </button>
        </div>

        {/* JWT Login Form */}
        <form className="flex flex-col gap-gutter-md" onSubmit={handleSubmit}>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
              Clinician Email
            </span>
            <div className="relative flex items-center">
              <span
                aria-hidden="true"
                className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3.5 pointer-events-none"
              >
                mail
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="doctor@clinic.in"
                required
                className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant pl-10 pr-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
              Password
            </span>
            <div className="relative flex items-center">
              <span
                aria-hidden="true"
                className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3.5 pointer-events-none"
              >
                lock
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                className="w-full rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant pl-10 pr-12 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container-high focus:border-light-primary dark:focus:border-dark-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label="Toggle password visibility"
                className="absolute right-3 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary rounded cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </label>

          <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="material-symbols-outlined text-[18px] text-light-secondary dark:text-dark-secondary"
                aria-hidden="true"
              >
                sensors
              </span>
              <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                PHC Maduravoyal • Pi-4 Unit #02
              </span>
            </div>
            <span className="font-label text-label-sm text-light-primary dark:text-dark-primary">
              Online
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container px-3.5 py-2.5 font-body text-body-md flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                error
              </span>
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary transition-colors duration-state-change disabled:opacity-60 cursor-pointer"
          >
            <span>{loading ? 'Authenticating...' : 'Sign In to Clinic Workspace'}</span>
          </button>
        </form>

        <footer className="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant text-center">
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            JWT Bearer Authentication • ISO 14971 Aligned Prototype
          </span>
        </footer>
      </div>
    </main>
  );
}
