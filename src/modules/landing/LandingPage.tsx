import { ArrowRight, ArrowUp, ArrowUpRight, Plus, Wifi, WifiOff } from "lucide-react";
import { FOOT, GUIDES, PARTS, QUESTIONS, ROOMS, SECTIONS, SIGN_IN, START } from "./content";
import { DotSphere } from "./DotSphere";
import { Reply } from "./Reply";
import "./landing.css";

/** A picture of the app as it runs, at two sizes. Plain <img>: Next's resizer is on the server, which offline there is none of. */
function Shot({ name, alt, width, height, sizes, eager = false }: { name: string; alt: string; width: number; height: number; sizes: string; eager?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/landing/${name}.webp`}
      srcSet={`/landing/${name}-small.webp ${Math.round(width / 2)}w, /landing/${name}.webp ${width}w`}
      sizes={sizes}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      decoding="async"
    />
  );
}

/** The sky the page moves over: four patches of colour, each adrift at its own pace (landing.css). */
function Sky() {
  return (
    <div className="lp-sky" aria-hidden>
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}

function Mark() {
  return (
    <span className="lp-mark">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-dark.png" alt="" width={26} height={26} />
      Arcanus
    </span>
  );
}

/** The front page, for whoever isn't signed in: for someone who is, "/" is their Arcanus (app/Door.tsx). */
export function LandingPage() {
  return (
    <div className="landing">
      <Sky />
      <a className="lp-skip" href="#main">
        Skip to the page
      </a>
      <header className="lp-top">
        <a href="#main" aria-label="Arcanus, top of the page">
          <Mark />
        </a>
        <nav aria-label="Sections">
          {SECTIONS.map(({ href, label }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <div className="lp-enter">
          <a className="btn" href={SIGN_IN}>
            Sign in
          </a>
          <a className="btn btn-primary" href={START}>
            Get started
          </a>
        </div>
      </header>

      <main id="main">
        <section className="lp-hero" aria-labelledby="hero">
          <h1 id="hero">
            An AI of your own, <span>online or offline</span>
          </h1>
          <p className="lp-lead">Arcanus thinks, speaks and listens in your browser. It needs no API key, what you type stays on this device, and it keeps working when the internet doesn&apos;t.</p>
          <p className="lp-actions">
            <a className="btn btn-primary" href={START}>
              Get started
              <ArrowRight size={18} aria-hidden />
            </a>
          </p>
          <div className="lp-parts">
            <h2>On your device</h2>
            <a className="btn" href="#a-reply">
              How it answers
              <ArrowRight size={16} aria-hidden />
            </a>
            <ul>
              {PARTS.map(({ icon: Icon, does, name, href }) => (
                <li key={name}>
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    <Icon size={22} strokeWidth={1.75} aria-hidden />
                    <span>
                      <strong>{does}</strong>
                      {name}
                    </span>
                    <ArrowUpRight size={16} aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div className="lp-window">
            <DotSphere className="lp-rise" />
            <Shot name="workbench" alt="Arcanus open: its sphere in the middle, a conversation beside it, and its files on the right" width={2240} height={1400} sizes="(min-width: 1200px) 1120px, 94vw" eager />
          </div>
        </section>

        <section id="explore" className="lp-section" aria-labelledby="explore-title">
          <h2 id="explore-title">What&apos;s on the workbench</h2>
          <ul className="lp-rooms">
            {ROOMS.map(({ title, body, picture, alt, span }) => (
              <li key={title} data-span={span}>
                <div className="lp-room-view">
                  <Shot name={picture} alt={alt} width={span === 8 ? 1600 : 1200} height={span === 8 ? 840 : span === 6 ? 760 : 1010} sizes={span === 8 ? "(min-width: 900px) 62vw, 92vw" : span === 6 ? "(min-width: 900px) 46vw, 92vw" : "(min-width: 900px) 30vw, 92vw"} />
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="a-reply" className="lp-section" aria-labelledby="reply-title">
          <Reply picture={<Shot name="sphere" alt="" width={1200} height={1010} sizes="(min-width: 900px) 46vw, 92vw" />} />
        </section>

        <section id="offline" className="lp-section" aria-labelledby="offline-title">
          <h2 id="offline-title">One visit online. Then it&apos;s yours to keep.</h2>
          <div className="lp-guides">
            {GUIDES.map(({ title, online, steps }) => (
              <section key={title} aria-label={title}>
                {online ? <Wifi size={36} strokeWidth={1.6} aria-hidden /> : <WifiOff size={36} strokeWidth={1.6} aria-hidden />}
                <h3>{title}</h3>
                <ol>
                  {steps.map((step) => (
                    <li key={step.title}>
                      <h4>{step.title}</h4>
                      <p>{step.body}</p>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </section>

        <section id="faq" className="lp-section lp-faq" aria-labelledby="faq-title">
          <h2 id="faq-title">Questions people ask first</h2>
          <div>
            {QUESTIONS.map(({ question, answer }) => (
              <details key={question} name="faq">
                <summary>
                  {question}
                  <Plus size={20} aria-hidden />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

      </main>

      <footer className="lp-foot">
        <nav aria-label="Arcanus">
          {FOOT.map(({ title, links }) => (
            <section key={title} aria-label={title}>
              <h2>{title}</h2>
              <ul>
                {links.map(({ href, label }) => (
                  <li key={href}>
                    <a href={href} {...(href.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
        <p className="lp-word">Arcanus</p>
        <div className="lp-legal">
          <p>Created by Gianne Bacay</p>
          <a className="lp-up" href="#top" aria-label="Back to top" title="Back to top">
            <ArrowUp size={20} aria-hidden />
          </a>
          <p>
            Map pictures ©{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              OpenStreetMap
            </a>{" "}
            contributors
          </p>
        </div>
      </footer>
    </div>
  );
}
