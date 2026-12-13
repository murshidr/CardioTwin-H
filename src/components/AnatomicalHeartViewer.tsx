import { useEffect, useRef, useState } from 'react';

type ViewerStatus = 'loading' | 'ready' | 'error';

export function AnatomicalHeartViewer({ heartRate }: { heartRate?: number }) {
  const viewerHostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<ViewerStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let viewer: HTMLElement | null = null;
    let handleLoad: (() => void) | null = null;
    let handleError: (() => void) | null = null;

    setStatus('loading');

    import('@google/model-viewer')
      .then(() => customElements.whenDefined('model-viewer'))
      .then(() => {
        if (cancelled || !viewerHostRef.current) return;

        viewer = document.createElement('model-viewer');
        viewer.setAttribute('src', '/assets/realistic_human_heart.glb');
        viewer.setAttribute('poster', '/assets/realistic-heart-preview.jpeg');
        viewer.setAttribute('alt', 'Interactive 3D model of a human heart');
        viewer.setAttribute('camera-controls', '');
        viewer.setAttribute('touch-action', 'pan-y');
        viewer.setAttribute('loading', 'eager');
        viewer.setAttribute('shadow-intensity', '0.65');
        viewer.setAttribute('exposure', '1.1');
        viewer.setAttribute('environment-image', 'neutral');
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          viewer.setAttribute('auto-rotate', '');
          viewer.setAttribute('rotation-per-second', '6deg');
        }
        viewer.style.width = '100%';
        viewer.style.height = '100%';
        viewer.style.background = 'transparent';

        handleLoad = () => {
          if (!cancelled) setStatus('ready');
        };
        handleError = () => {
          if (!cancelled) setStatus('error');
        };
        viewer.addEventListener('load', handleLoad, { once: true });
        viewer.addEventListener('error', handleError, { once: true });
        viewerHostRef.current.replaceChildren(viewer);
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });

    return () => {
      cancelled = true;
      if (viewer && handleLoad && handleError) {
        viewer.removeEventListener('load', handleLoad);
        viewer.removeEventListener('error', handleError);
        viewer.remove();
      }
    };
  }, [attempt]);

  return (
    <section
      aria-labelledby="anatomy-heading"
      className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-gutter-lg flex flex-col gap-gutter-md"
    >
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-label text-label-sm uppercase tracking-[0.12em] text-light-primary dark:text-dark-primary">
            Illustrative anatomy
          </span>
          <h2
            id="anatomy-heading"
            className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface"
          >
            Human heart reference
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-3xl">
            Explore a generic 3D heart model for visual context. It is not derived from patient
            imaging and does not change the risk simulation.
          </p>
        </div>
        <a
          href="https://sketchfab.com/3d-models/realistic-human-heart-3f8072336ce94d18b3d0d055a1ece089"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 shrink-0 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary"
        >
          Model source · CC BY 4.0
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            open_in_new
          </span>
        </a>
      </header>

      <div
        aria-busy={status === 'loading'}
        className="relative min-h-[280px] h-[min(52vw,420px)] overflow-hidden rounded-md border border-light-outline-variant/30 dark:border-dark-outline-variant/30 bg-[radial-gradient(ellipse_at_50%_46%,rgba(198,232,39,0.12),transparent_58%),linear-gradient(145deg,#191d1b,#101210)]"
      >
        <div ref={viewerHostRef} className="absolute inset-0" />
        {status === 'loading' && (
          <div
            aria-live="polite"
            className="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 font-label text-label-sm text-white"
          >
            <span className="material-symbols-outlined animate-spin text-[16px]" aria-hidden="true">
              progress_activity
            </span>
            Loading 3D model
          </div>
        )}
        {status === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 p-6 text-center">
            <svg viewBox="0 0 180 170" role="img" aria-label="2D heart fallback" className="h-32 w-32 text-dark-primary">
              <path d="M90 150C55 120 22 92 22 54c0-25 20-44 44-44 13 0 24 6 31 16 7-10 18-16 31-16 24 0 44 19 44 44 0 38-33 66-82 96z" fill="currentColor" opacity="0.9" />
              <path d="M90 150V44M44 62l46 25 46-25" fill="none" stroke="#1A1C1A" strokeWidth="7" strokeLinecap="round" />
            </svg>
            <p className="font-body text-body-md text-white">
              The 3D heart could not be loaded. Check your browser’s WebGL support and try again.
            </p>
            <button
              type="button"
              onClick={() => setAttempt((current) => current + 1)}
              className="rounded-full bg-dark-primary px-4 py-2 font-label text-label-sm text-dark-on-primary hover:opacity-90"
            >
              Try again
            </button>
          </div>
        )}
        {status === 'ready' && (
          <span className="absolute bottom-3 left-3 rounded-full bg-black/70 px-3 py-1.5 font-label text-label-sm text-white">
            Drag to rotate · scroll to zoom
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Research visualization only — not patient-specific and not for diagnosis.
        </p>
        <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          “Realistic Human Heart” by neshallads, hosted on Sketchfab and licensed under{' '}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-light-primary dark:hover:text-dark-primary"
          >
            Creative Commons Attribution 4.0
          </a>
          .
        </p>
      </div>
    </section>
  );
}
