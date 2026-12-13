import { useEffect } from 'react';

interface IntroAnimationProps {
  onComplete: () => void;
}

export function IntroAnimation({ onComplete }: IntroAnimationProps) {
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timeoutId = window.setTimeout(onComplete, reducedMotion ? 900 : 6000);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onComplete();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onComplete]);

  return (
    <main className="brand-intro" role="status" aria-live="polite">
      <section className="brand-intro__scene brand-intro__bft-scene" aria-label="Built for Tomorrow">
        <div className="brand-intro__bft">
          <svg
            className="brand-intro__bft-mark"
            viewBox="20 20 570 475"
            role="img"
            aria-label="BFT symbol"
          >
            <path
              className="brand-intro__mark-piece brand-intro__mark-piece--one"
              d="M78 384.2 72 383.5l-7-1-5-2.2-29-28.7-3.1-3.6-2.4-5-1-5 .4-6 .8-3 1.9-4 3.4-4L321 36l4-3.4 2-1 3-1.1 5-.9 5 .3 3 .8 6 3.2L378.5 63l3.9 6 1 3 .7 5-.7 6-1 3-3.3 5L92 378.3l-6 4.1-3 1-5 .8Z"
            />
            <path
              className="brand-intro__mark-piece brand-intro__mark-piece--two"
              d="M178 483.2 175 483.2l-5-.9-6-3-31.3-31.3-3.1-6-1.1-6 .3-4 1.1-3 2.2-5 140.2-140.6 3-2.6 5-2.2 3-.8 4-.3 6 1.1 6 3.1 2.6 2.3 126 126 2.7 3 2.1 4 1 3 .4 4-.4 6-.9 3-2.1 4-3.4 4-25 25-4 3.3-4 2.1-3 1-4 .4-6-.4-3-1-4-2.1-3-2.7-77-76.8-3-2-4-1-5 .8-4 2.9-87 87-6 3.9Z"
            />
            <path
              className="brand-intro__mark-piece brand-intro__mark-piece--three"
              d="M540 423.3 534 423.9l-5-.5-5-2-4-2.9L341.7 240l-3.1-5-1.1-4-.3-4 .4-5 2-5 3.4-4.6 30-29.7 4-2.1 3-1 6-.4 4 .4 3 1 5 2.9L578.4 364l1.1 2 .7 21-2.9 4-27.3 27.3-4 2.9Z"
            />
          </svg>

          <div className="brand-intro__words" aria-hidden="true">
            <span className="brand-intro__word brand-intro__word--built">
              <b className="brand-intro__initial">B</b>
              <i className="brand-intro__rest brand-intro__rest--built">
                uilt
              </i>
            </span>
            <span className="brand-intro__word brand-intro__word--for">
              <b className="brand-intro__initial">F</b>
              <i className="brand-intro__rest brand-intro__rest--for">
                or
              </i>
            </span>
            <span className="brand-intro__word brand-intro__word--tomorrow">
              <b className="brand-intro__initial">T</b>
              <i className="brand-intro__rest brand-intro__rest--tomorrow">
                omorrow
              </i>
            </span>
          </div>
        </div>
      </section>

      <svg className="brand-intro__sweep" viewBox="0 0 1000 120" aria-hidden="true">
        <path pathLength="1" d="M0 60H400L425 60 445 14 475 106 498 38 516 60H1000" />
      </svg>

      <section className="brand-intro__scene brand-intro__product-scene" aria-label="CardioTwin-H">
        <div className="brand-intro__cardiotwin">
          <svg className="brand-intro__heart-mark" viewBox="-3 -5 128 110" aria-hidden="true">
            <g className="brand-intro__twin-heart">
              <path
                className="brand-intro__heart-echo"
                d="M72 83.12C47.52 67.28 36 52.88 36 38.48c0-12.96 8.64-21.6 18.72-21.6 8.64 0 15.12 4.32 17.28 10.8 2.16-6.48 8.64-10.8 17.28-10.8C99.36 16.88 108 25.52 108 38.48c0 14.4-11.52 28.8-36 44.64Z"
              />
            </g>
            <path
              className="brand-intro__heart-outline"
              pathLength="1"
              d="M50 77.12C25.52 61.28 14 46.88 14 32.48c0-12.96 8.64-21.6 18.72-21.6 8.64 0 15.12 4.32 17.28 10.8 2.16-6.48 8.64-10.8 17.28-10.8C77.36 10.88 86 19.52 86 32.48c0 14.4-11.52 28.8-36 44.64Z"
            />
            <path
              className="brand-intro__heart-pulse"
              pathLength="1"
              d="M2 42h26l10 0 8-20 8 42 8-32 7 10h49"
            />
          </svg>

          <div className="brand-intro__wordmark">
            <div className="brand-intro__product-name" aria-label="CardioTwin-H">
              <span className="brand-intro__product-main">CardioTwin</span>
              <span className="brand-intro__product-suffix">-H</span>
            </div>
            <p className="brand-intro__descriptor">AI-powered cardiovascular digital twin</p>
          </div>
        </div>
      </section>

      <button
        type="button"
        className="brand-intro__skip"
        onClick={onComplete}
        aria-label="Skip intro"
      >
        Skip intro <span aria-hidden="true">→</span>
      </button>
    </main>
  );
}
