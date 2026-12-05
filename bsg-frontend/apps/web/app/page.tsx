"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import TrophyScene from "./trophy-scene";
import BrandMark from "./brand-mark";
import HeroWordmark from "./hero-wordmark";
import CursorTrail from "./cursor-trail";
import LandingLoader from "./landing-loader";
import "./landing.css";

export default function Page() {
  const [ready, setReady] = useState<"volume" | "fallback" | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [prepareArtwork, setPrepareArtwork] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [copyNotice, setCopyNotice] = useState("");
  const onReady = useCallback((mode: "volume" | "fallback") => setReady(mode), []);
  const onReveal = useCallback(() => setRevealed(true), []);
  const onLoaderDrawn = useCallback(() => setPrepareArtwork(true), []);
  useEffect(() => {
    setCanShare(typeof navigator.share === "function");
    setMobile(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  }, []);
  async function sendDesktopLink() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "BSG: LeetCode, together.", text: "Race your friends in private LeetCode rooms.", url: window.location.href });
        setCopyNotice("Link shared. Open it in desktop Chrome.");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyNotice("Link copied. Open it in Chrome on your computer.");
    } catch {
      setCopyNotice("Open binarysearchgang.com in desktop Chrome.");
    }
  }
  return (
    <main className={`bsg-landing${revealed ? " is-ready" : " is-loading"}`} data-trophy={ready ?? "loading"}>
      <noscript><style>{`
        .bsg-landing .landing-loader { display: none; }
        .bsg-landing .hero-stage { visibility: visible; }
        .bsg-landing .landing-nav, .bsg-landing .landing-introduction { visibility: visible; animation: none; }
        .bsg-landing .hero-type, .bsg-landing .hero-object { animation: none; }
        .bsg-landing .trophy-fallback { width: 100%; height: 100%; }
      `}</style></noscript>
      <header className="landing-nav">
        <BrandMark />
        <nav className="landing-nav-links" aria-label="Main navigation">
        <Link className="landing-source" href="/privacy">Privacy</Link>
        <a className="landing-source" href="https://github.com/acmutd/bsg" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" /></svg>
          <span>Open source</span>
        </a>
        </nav>
      </header>
      <div className="hero-stage" aria-hidden="true">
        <div className="hero-type"><HeroWordmark /></div>
        <div className="hero-ground" />
        <div className="hero-object"><TrophyScene prepare={prepareArtwork} paused={false} onReady={onReady}/></div>
      </div>
      <CursorTrail enabled={revealed} />
      <section className="landing-introduction" aria-labelledby="landing-title">
        <h1 id="landing-title">LeetCode, <span>together.</span></h1>
        <p className="landing-description">Be the first of your friends to finish!</p>
        <div className="landing-actions">
        {mobile ? <button className="play-button" type="button" onClick={sendDesktopLink}>
          {canShare ? "Share desktop link" : "Copy desktop link"}
          {canShare ? <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 12V2M6 6l4-4 4 4M4 10v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg> : <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="7" y="7" width="9" height="10" rx="2" stroke="currentColor" strokeWidth="1.5"/><path d="M12 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" stroke="currentColor" strokeWidth="1.5"/></svg>}
        </button> : <a className="play-button" href="https://chromewebstore.google.com/detail/bsg/mnllpknljobnjmbaognpclblmpfcllmc" target="_blank" rel="noopener noreferrer">
          Add to Chrome
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5 15 15 5M5 5h10v10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </a>}
        </div>
      </section>
      <LandingLoader ready={!!ready} onDrawn={onLoaderDrawn} onComplete={onReveal} />
    </main>
  );
}
