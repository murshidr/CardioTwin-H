const INTRO_SESSION_KEY = 'cardiotwin-h-intro-seen';

export function shouldShowIntro() {
  if (typeof window === 'undefined') return false;

  try {
    const navigation = window.performance.getEntriesByType('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (navigation?.type === 'reload') return true;

    return window.sessionStorage.getItem(INTRO_SESSION_KEY) !== 'true';
  } catch (error) {
    console.warn('Unable to read intro animation session state; showing it for this page load.', error);
    return true;
  }
}

export function markIntroSeen() {
  try {
    window.sessionStorage.setItem(INTRO_SESSION_KEY, 'true');
  } catch (error) {
    console.warn('Unable to save intro animation session state.', error);
  }
}
