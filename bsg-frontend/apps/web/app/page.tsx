"use client";

import { useCallback, useState } from "react";
import TrophyScene from "./trophy-scene";
import BrandMark from "./brand-mark";
import HeroWordmark from "./hero-wordmark";
import CursorTrail from "./cursor-trail";
import LandingLoader from "./landing-loader";
import "./landing.css";

export default function Page() {
  const [ready, setReady] = useState<"volume" | "fallback" | null>(null);
  const onReady = useCallback((mode: "volume" | "fallback") => setReady(mode), []);
  return (
    <main className={`bsg-landing${ready ? " is-ready" : " is-loading"}`} aria-busy={!ready} data-trophy={ready ?? "loading"}>
      <header className="landing-nav">
        <BrandMark />
        <a className="play-button" href="https://chromewebstore.google.com/detail/bsg/mnllpknljobnjmbaognpclblmpfcllmc" target="_blank" rel="noopener noreferrer">
          Add to Chrome
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5 15 15 5M5 5h10v10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </a>
      </header>
      <div className="hero-stage">
        <h1 className="hero-type"><span className="sr-only">BSG</span><HeroWordmark /></h1>
        <div className="hero-ground" aria-hidden="true" />
        <div className="hero-object"><TrophyScene paused={false} onReady={onReady}/></div>
      </div>
      <CursorTrail enabled={!!ready} />
      <footer className="landing-footer">
        <div className="landing-introduction">
          <h2>LeetCode, <span>together.</span></h2>
          <p>A browser extension for friendly competition.</p>
        </div>
        <a className="landing-source" href="https://github.com/acmutd/bsg" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.1c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.65-1.25-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 .1.76 2.08 3.28 1.49.1-.73.4-1.23.71-1.51-2.5-.29-5.13-1.25-5.13-5.56 0-1.23.44-2.23 1.16-3.01-.12-.29-.5-1.43.11-2.98 0 0 .95-.3 3.1 1.15a10.8 10.8 0 0 1 5.64 0c2.15-1.46 3.1-1.15 3.1-1.15.61 1.55.23 2.69.11 2.98.72.78 1.16 1.78 1.16 3.01 0 4.32-2.63 5.27-5.14 5.55.4.35.76 1.04.76 2.1v3.11c0 .3.2.65.78.54A11.25 11.25 0 0 0 12 .75Z" /></svg>
          <span>Open source</span>
        </a>
      </footer>
      <LandingLoader />
    </main>
  );
}
