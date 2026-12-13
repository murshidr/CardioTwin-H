import type { AppView, AuthUser } from '../types/cardiotwin';

interface NavRailProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  user: AuthUser;
  isDark: boolean;
  onToggleTheme: () => void;
  onSignOut: () => void;
  onOpenUserMgmt?: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: string }> = [
  { id: 'directory', label: 'Patient Directory', icon: 'groups' },
  { id: 'profile', label: 'Patient Profile', icon: 'person_search' },
  { id: 'consultation', label: 'Consultation', icon: 'ecg_heart' },
  { id: 'simulation', label: 'Simulation', icon: 'tune' },
  { id: 'reports', label: 'Reports', icon: 'description' },
];

export function NavRail({
  activeView,
  onNavigate,
  user,
  isDark,
  onToggleTheme,
  onSignOut,
  onOpenUserMgmt,
}: NavRailProps) {
  return (
    <aside className="w-full lg:w-56 shrink-0 bg-light-surface-container-low dark:bg-dark-surface-container-low lg:min-h-screen flex flex-col justify-between p-gutter-md lg:p-gutter-lg gap-gutter-lg transition-colors duration-state-change">
      <div className="flex flex-col gap-gutter-xl">
        {/* Brand Mark — BFT × CardioTwin-H */}
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex flex-col gap-1.5 min-w-0">
            <img
              src="/assets/bft-cardiotwin-light.png"
              alt="BFT × CardioTwin-H"
              className="w-full max-w-[184px] h-auto object-contain block dark:hidden"
            />
            <img
              src="/assets/bft-cardiotwin-dark.png"
              alt="BFT × CardioTwin-H"
              className="w-full max-w-[184px] h-auto object-contain hidden dark:block"
            />
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              CardioTwin-H by BFT
            </span>
          </div>

          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex items-center justify-center p-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:opacity-90 transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                contrast
              </span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm hover:opacity-90 transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                logout
              </span>
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary clinical navigation" className="flex flex-row lg:flex-col gap-1.5 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-full whitespace-nowrap shrink-0 transition-colors duration-state-change text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary ${
                  isActive
                    ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                }`}
              >
                <span
                  className="material-symbols-outlined text-[20px]"
                  style={isActive ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
                <span className="font-label text-label-lg">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Clinic & Physician Identity + Theme Switcher */}
      <div className="hidden lg:flex flex-col gap-3 pt-4 border-t border-light-outline-variant dark:border-dark-outline-variant">
        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:opacity-90 transition-colors duration-state-change cursor-pointer"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            contrast
          </span>
          <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
        </button>

        <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container p-3.5 flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {user.clinicName} • {user.unitCode}
          </span>
          <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
            {user.fullName}
          </span>
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {user.title} • JWT Active
          </span>
        </div>

        {user.role === 'admin' && onOpenUserMgmt && (
          <button
            type="button"
            onClick={onOpenUserMgmt}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm hover:opacity-90 transition-colors duration-state-change cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              manage_accounts
            </span>
            <span>Manage Clinic Users</span>
          </button>
        )}

        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm hover:opacity-90 hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change cursor-pointer"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            logout
          </span>
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
}
