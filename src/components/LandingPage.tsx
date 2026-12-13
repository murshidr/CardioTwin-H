import { useEffect, useRef, useState, type FormEvent } from 'react';
import { IntroAnimation } from './IntroAnimation';
import { markIntroSeen, shouldShowIntro } from '../lib/introSession';
import './landing.css';

const globalCvdSource = 'https://www.who.int/news-room/fact-sheets/detail/cardiovascular-diseases-(cvds)';
const indiaCvdSource = 'https://www.who.int/india/health-topics/cardiovascular-diseases';
const demoVideo = '/assets/cardiotwin-dashboard-preview.webm';

function ScrollTwin() {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    let frame = 0;
    const updateProgress = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const bounds = section.getBoundingClientRect();
        const total = window.innerHeight + bounds.height;
        const progress = Math.max(0, Math.min(1, (window.innerHeight - bounds.top) / total));
        section.style.setProperty('--twin-progress', progress.toFixed(3));
        section.style.setProperty('--twin-solid-offset', `${(-18 * progress).toFixed(1)}px`);
        section.style.setProperty('--twin-echo-offset', `${(18 * progress).toFixed(1)}px`);
      });
    };

    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
    };
  }, []);

  return (
    <section className="landing-twin section-pad" ref={sectionRef} aria-labelledby="twin-title">
      <div className="landing-shell landing-twin__layout">
        <div className="landing-twin__copy">
          <p className="eyebrow">A twin, not a diagnosis</p>
          <h2 id="twin-title">Signals in. Context out.</h2>
          <p>
            The solid heart represents observed signals. Its dashed counterpart represents a modelled
            view—useful context for a clinician, never a substitute for clinical judgement.
          </p>
          <span className="landing-note">Scroll to bring the two views into focus.</span>
        </div>
        <div className="landing-twin__visual" aria-hidden="true">
          <svg viewBox="0 0 480 300" role="presentation">
            <defs>
              <linearGradient id="twin-ecg-gradient" x1="0" x2="1">
                <stop offset="0" stopColor="#c6e827" stopOpacity=".15" />
                <stop offset=".5" stopColor="#c6e827" />
                <stop offset="1" stopColor="#9acdec" />
              </linearGradient>
            </defs>
            <path
              className="twin-heart twin-heart--solid"
              pathLength="1"
              d="M225 245C111 172 70 121 70 77 70 37 97 14 132 14c40 0 72 26 93 66 21-40 53-66 93-66 35 0 62 23 62 63 0 44-41 95-155 168Z"
            />
            <path
              className="twin-heart twin-heart--echo"
              pathLength="1"
              d="M255 245C141 172 100 121 100 77c0-40 27-63 62-63 40 0 72 26 93 66 21-40 53-66 93-66 35 0 62 23 62 63 0 44-41 95-155 168Z"
            />
            <path
              className="twin-ecg"
              pathLength="1"
              d="M15 140h125l24-1 20-40 26 82 26-61 20 20h210"
            />
          </svg>
          <div className="landing-twin__legend">
            <span><i className="legend-solid" />Observed signal</span>
            <span><i className="legend-dashed" />Modelled view</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function ValidationLadder() {
  const stages = ['Prototype', 'Internal validation', 'External validation', 'Clinical study', 'Regulatory'];

  return (
    <div className="validation">
      <div className="validation__heading">
        <div>
          <p className="eyebrow">Validation ladder</p>
          <h3>One step at a time.</h3>
        </div>
        <span className="validation__step">Stage 2 of 5</span>
      </div>
      <div className="validation__track" aria-label="Validation progress: step 2 of 5, internal validation">
        <span className="validation__fill" />
        {stages.map((stage, index) => (
          <span
            className={`validation__node ${index < 2 ? 'is-done' : ''} ${index === 1 ? 'is-current' : ''}`}
            key={stage}
          />
        ))}
      </div>
      <div className="validation__labels">
        {stages.map((stage, index) => (
          <span className={index === 1 ? 'is-current' : ''} key={stage}>{stage}</span>
        ))}
      </div>
      <p className="validation__note">
        Internal validation only. External validation, clinical studies and regulatory review remain ahead.
      </p>
    </div>
  );
}

export function LandingPage() {
  const [showIntro, setShowIntro] = useState(shouldShowIntro);
  const [contactStatus, setContactStatus] = useState('');
  const partnerEmail = import.meta.env.VITE_PARTNER_CONTACT_EMAIL?.trim();

  useEffect(() => {
    if (showIntro) markIntroSeen();
  }, [showIntro]);

  function handleContactSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!partnerEmail) {
      setContactStatus('Partner contact is not configured for this preview yet.');
      return;
    }

    const formData = new FormData(event.currentTarget);
    const subject = encodeURIComponent(`CardioTwin-H partnership: ${String(formData.get('interest'))}`);
    const body = encodeURIComponent(
      [
        `Name: ${formData.get('name')}`,
        `Organization: ${formData.get('organization')}`,
        `Email: ${formData.get('email')}`,
        '',
        String(formData.get('message')),
      ].join('\n')
    );
    window.location.href = `mailto:${partnerEmail}?subject=${subject}&body=${body}`;
    setContactStatus('Your email app should open with the inquiry ready to send. Nothing is sent or stored on this page.');
  }

  if (showIntro) {
    return <IntroAnimation onComplete={() => setShowIntro(false)} />;
  }

  return (
    <div className="landing-page">
      <header className="landing-header">
        <div className="landing-shell landing-header__inner">
          <a className="landing-brand" href="#top" aria-label="CardioTwin-H home">
            <img src="/assets/cardiotwin-wordmark-dark.svg" alt="CardioTwin-H" />
          </a>
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#approach">Approach</a>
            <a href="#evidence">Evidence</a>
            <a href="#partners">Partners</a>
            <a href="#roadmap">Roadmap</a>
          </nav>
          <a className="button button--small button--outline" href="/clinic">Sign in <span aria-hidden="true">↗</span></a>
        </div>
      </header>

      <main id="top">
        <section className="landing-hero">
          <div className="landing-shell landing-hero__grid">
            <div className="landing-hero__copy">
              <p className="eyebrow"><span className="status-dot" /> BFT × CardioTwin-H <span className="eyebrow-divider">/</span> Research prototype</p>
              <h1>A digital twin of the heart for clinics with limited equipment.</h1>
              <p className="landing-hero__lede">
                Low-cost vital-sign sensing, explainable risk modelling and scenario exploration—brought
                together for primary-care research.
              </p>
              <div className="landing-hero__actions">
                <a className="button button--primary" href="#demo">Watch the demo <span aria-hidden="true">↓</span></a>
                <a className="button button--text" href="#contact">Partner with us <span aria-hidden="true">↗</span></a>
              </div>
              <p className="landing-hero__disclaimer">Research prototype only. Not for diagnosis or treatment decisions.</p>
              <div className="hero-proof" aria-label="Project status">
                <span><i className="status-dot" /> Two approved hospital partners</span>
                <span>Internal validation only</span>
              </div>
            </div>
            <div className="landing-hero__art" aria-hidden="true">
              <div className="hero-orbit hero-orbit--outer" />
              <div className="hero-orbit hero-orbit--inner" />
              <svg viewBox="0 0 520 420">
                <path className="hero-heart hero-heart--back" d="M260 345C151 272 109 220 109 171c0-45 30-73 69-73 39 0 69 25 82 66 13-41 43-66 82-66 39 0 69 28 69 73 0 49-42 101-151 174Z" />
                <path className="hero-heart hero-heart--front" d="M260 327C174 268 141 227 141 187c0-37 25-60 56-60 31 0 54 20 63 54 9-34 32-54 63-54 31 0 56 23 56 60 0 40-33 81-119 140Z" />
                <path className="hero-pulse" d="M38 211h142l27-1 20-57 31 116 31-87 25 29h168" />
              </svg>
              <span className="hero-art-label hero-art-label--one">OBSERVE</span>
              <span className="hero-art-label hero-art-label--two">EXPLAIN</span>
              <span className="hero-art-caption">Signals · Models · Clinical context</span>
            </div>
          </div>
          <div className="landing-shell landing-hero__foot">
            <span>Built for tomorrow</span>
            <span className="scroll-cue">Scroll to explore <span aria-hidden="true">↓</span></span>
          </div>
        </section>

        <section className="landing-impact section-pad" id="problem" aria-labelledby="impact-title">
          <div className="landing-shell">
            <div className="section-intro">
              <p className="eyebrow">Why this matters</p>
              <h2 id="impact-title">Cardiovascular care needs better reach—and honest evidence.</h2>
            </div>
            <div className="impact-grid">
              <article className="impact-card">
                <span className="impact-card__value">19.8<span>M</span></span>
                <h3>CVD deaths worldwide</h3>
                <p>Estimated in 2022—about 32% of all global deaths.</p>
                <a href={globalCvdSource} target="_blank" rel="noreferrer">WHO · 2025 fact sheet <span aria-hidden="true">↗</span></a>
              </article>
              <article className="impact-card">
                <span className="impact-card__value">27<span>%</span></span>
                <h3>of India’s NCD deaths</h3>
                <p>Were attributed to cardiovascular diseases in WHO India’s 2016 figures.</p>
                <a href={indiaCvdSource} target="_blank" rel="noreferrer">WHO India · source <span aria-hidden="true">↗</span></a>
              </article>
              <p className="impact-caveat">
                Global and India figures use different reporting years and denominators. They describe population
                burden—not the performance or impact of CardioTwin-H.
              </p>
            </div>
          </div>
        </section>

        <section className="landing-approach section-pad" id="approach" aria-labelledby="approach-title">
          <div className="landing-shell">
            <div className="section-intro section-intro--split">
              <div>
                <p className="eyebrow">How it works</p>
                <h2 id="approach-title">Four steps. One clinician-facing workflow.</h2>
              </div>
              <p>Designed to make measurements easier to interpret—not to replace clinical assessment.</p>
            </div>
            <div className="workflow-grid">
              {[
                ['01', 'Sense', 'Capture vital signs and a single-lead ECG alongside clinical inputs.'],
                ['02', 'Score', 'Combine available inputs into a modelled cardiovascular risk estimate.'],
                ['03', 'Explain', 'Surface the factors that influenced the estimate for clinician review.'],
                ['04', 'Simulate', 'Explore hypothetical changes in a private clinical workflow—not a public calculator.'],
              ].map(([number, title, copy]) => (
                <article className="workflow-card" key={number}>
                  <span className="workflow-card__number">{number}</span>
                  <span className="workflow-card__icon" aria-hidden="true">
                    {number === '01' ? '⌁' : number === '02' ? '◉' : number === '03' ? '⌖' : '⤳'}
                  </span>
                  <h3>{title}</h3>
                  <p>{copy}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <ScrollTwin />

        <section className="landing-device section-pad" id="prototype" aria-labelledby="device-title">
          <div className="landing-shell landing-device__grid">
            <div className="landing-device__copy">
              <p className="eyebrow">The device</p>
              <h2 id="device-title">A practical prototype, not a price promise.</h2>
              <p>
                The current concept pairs a compact vital-sign monitor with optional ECG leads.
                Cost figures are project estimates and may change with sourcing, assembly and validation.
              </p>
              <div className="device-costs">
                <div><span>Prototype build</span><strong>&lt; ₹6,000</strong><small>Current prototype estimate</small></div>
                <div><span>Extended design</span><strong>~ ₹28,000</strong><small>Indicative component estimate</small></div>
              </div>
            </div>
            <figure className="device-render">
              <img src="/1.png" alt="CardioTwin-H multi-parameter vital-sign monitor concept with front, back and side views" loading="lazy" />
              <figcaption>Concept rendering · hardware specifications remain under development</figcaption>
            </figure>
          </div>
        </section>

        <section className="landing-evidence section-pad" id="evidence" aria-labelledby="evidence-title">
          <div className="landing-shell landing-evidence__grid">
            <div className="landing-evidence__copy">
              <p className="eyebrow">What we have measured</p>
              <h2 id="evidence-title">Early results. Clear limits.</h2>
              <p>
                The current model has only been evaluated internally. These figures are a starting point for
                further validation—not proof of clinical effectiveness.
              </p>
            </div>
            <div className="evidence-metrics">
              <article><strong>300</strong><span>hospital patients in the evaluation cohort</span></article>
              <article><strong>0.64</strong><span>ROC-AUC in internal validation</span></article>
              <p className="evidence-caveat">
                No external validation yet. Not for diagnosis, triage or treatment decisions.
              </p>
            </div>
          </div>
          <div className="landing-shell"><ValidationLadder /></div>
        </section>

        <section className="landing-demo section-pad" id="demo" aria-labelledby="demo-title">
          <div className="landing-shell">
            <div className="section-intro section-intro--split">
              <div>
                <p className="eyebrow">Inside the workspace</p>
                <h2 id="demo-title">A short look at the clinician workflow.</h2>
              </div>
              <p>Recorded from the research prototype using synthetic demo data. No patient information is included.</p>
            </div>
            <div className="demo-frame">
              <video controls playsInline preload="metadata" aria-label="Recorded preview of the CardioTwin-H clinical dashboard">
                <source src={demoVideo} type="video/webm" />
                Your browser does not support embedded video.
              </video>
              <span className="demo-frame__label"><span className="status-dot" /> Recorded prototype preview</span>
            </div>
          </div>
        </section>

        <section className="landing-roadmap section-pad" id="roadmap" aria-labelledby="roadmap-title">
          <div className="landing-shell landing-roadmap__grid">
            <div className="section-intro">
              <p className="eyebrow">What comes next</p>
              <h2 id="roadmap-title">Validation before scale.</h2>
              <p>The prototype is at internal validation. Each next step needs appropriate partners, data and oversight.</p>
            </div>
            <div className="roadmap-list">
              <article><span className="roadmap-status roadmap-status--done">Done</span><div><h3>Prototype build</h3><p>Hardware concept and clinician-facing software.</p></div></article>
              <article><span className="roadmap-status roadmap-status--done">Done</span><div><h3>Internal validation</h3><p>Early model evaluation; not externally validated.</p></div></article>
              <article><span className="roadmap-status roadmap-status--done">Done</span><div><h3>Two-hospital approvals</h3><p>Approved collaborations with ACS Medical College &amp; Hospital and Sri Lalithambigai Medical College and Hospital.</p></div></article>
              <article><span className="roadmap-status roadmap-status--progress">In progress</span><div><h3>Multi-site clinical evaluation</h3><p>Planning prospective evaluation across both approved hospital partners.</p></div></article>
              <article><span className="roadmap-status roadmap-status--planned">Planned</span><div><h3>Regulatory pathway</h3><p>Determine requirements before any intended clinical deployment.</p></div></article>
            </div>
          </div>
        </section>

        <section className="landing-team section-pad" id="partners" aria-labelledby="partners-title">
          <div className="landing-shell">
            <div className="landing-team__intro">
              <p className="eyebrow">Clinical partners</p>
              <h2 id="partners-title">Grounded in hospital collaboration.</h2>
              <p>Approved clinical collaborations with two medical colleges and hospitals.</p>
            </div>
            <div className="landing-team__cards">
              <article className="partner-card">
                <div className="partner-card__logo">
                  <img src="/assets/acs-hospital-logo.jpg" alt="ACS Medical College and Hospital logo" loading="lazy" />
                </div>
                <div className="partner-card__content">
                  <span className="partner-card__status"><i className="status-dot" /> Approved clinical partner</span>
                  <h3>ACS Medical College &amp; Hospital</h3>
                </div>
              </article>
              <article className="partner-card">
                <div className="partner-card__logo">
                  <img src="/assets/slmch-logo.png" alt="Sri Lalithambigai Medical College and Hospital logo" loading="lazy" />
                </div>
                <div className="partner-card__content">
                  <span className="partner-card__status"><i className="status-dot" /> Approved clinical partner</span>
                  <h3>Sri Lalithambigai Medical College and Hospital</h3>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-contact section-pad" id="contact" aria-labelledby="contact-title">
          <div className="landing-shell landing-contact__grid">
            <div>
              <p className="eyebrow">Let’s build responsibly</p>
              <h2 id="contact-title">Clinical partner, pilot or mentor? Talk to us.</h2>
              <p>Tell us what kind of collaboration you have in mind. We’ll keep this at the research stage until the evidence is ready.</p>
              <a className="button button--primary" href="/clinic">Explore the clinic workspace <span aria-hidden="true">↗</span></a>
            </div>
            <form className="contact-form" onSubmit={handleContactSubmit}>
              {!partnerEmail && <p className="contact-form__notice">Contact delivery is not configured yet. Add a team email before publishing this form.</p>}
              <fieldset className="contact-form__fields" disabled={!partnerEmail}>
                <label>Name<input name="name" autoComplete="name" required /></label>
                <label>Work email<input name="email" type="email" autoComplete="email" required /></label>
                <label>Organization<input name="organization" autoComplete="organization" required /></label>
                <label>I'm interested in
                  <select name="interest" defaultValue="Clinical partnership">
                    <option>Clinical partnership</option>
                    <option>Pilot evaluation</option>
                    <option>Mentorship</option>
                    <option>Research collaboration</option>
                  </select>
                </label>
                <label className="contact-form__wide">A short note<textarea name="message" rows={3} required /></label>
                <button className="button button--primary contact-form__wide" type="submit">
                  Send partnership inquiry <span aria-hidden="true">↗</span>
                </button>
              </fieldset>
              <p className="contact-form__privacy">Submissions open an email draft in your mail app; this page does not store or send your information.</p>
              {contactStatus && <p className="contact-form__status" role="status">{contactStatus}</p>}
            </form>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-shell landing-footer__top">
          <a className="landing-brand" href="#top" aria-label="CardioTwin-H, back to top">
            <img src="/assets/cardiotwin-wordmark-dark.svg" alt="" />
          </a>
          <p>Research prototype—not for diagnosis.</p>
          <a href="/clinic">Sign in <span aria-hidden="true">↗</span></a>
        </div>
        <div className="landing-shell landing-footer__bottom">
          <span>© {new Date().getFullYear()} CardioTwin-H research team</span>
          <span>Evidence first. Clinical validation still ahead.</span>
        </div>
      </footer>
    </div>
  );
}
