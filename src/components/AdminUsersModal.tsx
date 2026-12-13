import { useEffect, useState, type FormEvent } from 'react';
import { getClinicUsersApi, registerClinicUserApi } from '../lib/api';
import type { ClinicUserRecord, UserRole } from '../types/cardiotwin';

interface AdminUsersModalProps {
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function AdminUsersModal({ onClose, onToast }: AdminUsersModalProps) {
  const [users, setUsers] = useState<ClinicUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('Medical Officer');
  const [role, setRole] = useState<UserRole>('doctor');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getClinicUsersApi()
      .then(setUsers)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load users.'))
      .finally(() => setLoading(false));
  }, []);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await registerClinicUserApi({
        fullName,
        email,
        title,
        password,
        role,
      });
      setUsers((prev) => [...prev, created]);
      setFullName('');
      setEmail('');
      onToast(`Added ${created.fullName} (${created.role}) to PHC Maduravoyal.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-light-scrim/40 dark:bg-dark-scrim/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-users-title"
    >
      <div className="w-full max-w-2xl rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md shadow-xl max-h-[92vh] overflow-y-auto border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="admin-users-title" className="font-headline text-headline-md text-light-primary dark:text-dark-primary">
              Clinic User Management (Admin)
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Manage authenticated clinicians and administrators for PHC Maduravoyal.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* User Roster */}
        <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 overflow-x-auto">
          {loading ? (
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant p-2">
              Loading clinic staff...
            </p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <th className="py-2 px-2 font-label text-label-sm">Name</th>
                  <th className="py-2 px-2 font-label text-label-sm">Email</th>
                  <th className="py-2 px-2 font-label text-label-sm">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/50 dark:divide-dark-outline-variant/50">
                {users.map((u) => (
                  <tr key={u.userId}>
                    <td className="py-2 px-2 font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                      {u.fullName}{' '}
                      <span className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        • {u.title}
                      </span>
                    </td>
                    <td className="py-2 px-2 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {u.email}
                    </td>
                    <td className="py-2 px-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm capitalize">
                        {u.role}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Add Clinic User Form */}
        <form
          className="flex flex-col gap-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant"
          onSubmit={handleCreateUser}
        >
          <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
            Add Clinic Staff Account
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Full Name
              </span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Dr. Vikram Sundar"
                className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Email
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vikram@phcmaduravoyal.in"
                className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Title
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Role
              </span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
              >
                <option value="doctor">Doctor</option>
                <option value="admin">Clinic Admin</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Initial Password
              </span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </label>
          </div>

          {error && (
            <div className="rounded-md bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container p-2.5 font-body text-body-md">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm hover:opacity-90 cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
