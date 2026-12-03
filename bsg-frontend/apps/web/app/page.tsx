"use client";

import { useCallback, useState } from "react";
import TrophyScene from "./trophy-scene";
import BrandMark from "./brand-mark";
import HeroWordmark from "./hero-wordmark";
import CursorTrail from "./cursor-trail";
import LandingLoader from "./landing-loader";
import RepositoryFooter from "./repository-footer";
import "./landing.css";

export default function Page() {
  const [ready, setReady] = useState<"volume" | "fallback" | null>(null);
  const onReady = useCallback((mode: "volume" | "fallback") => setReady(mode), []);
  return (
    <main className={`bsg-landing${ready ? " is-ready" : " is-loading"}`} aria-busy={!ready} data-trophy={ready ?? "loading"}>
      <header className="landing-nav">
        <BrandMark />
        <button className="play-button" type="button" disabled>Play</button>
      </header>
      <div className="hero-stage">
        <h1 className="hero-type"><span className="sr-only">BSG</span><HeroWordmark /></h1>
        <div className="hero-ground" aria-hidden="true" />
        <div className="hero-object"><TrophyScene paused={false} onReady={onReady}/></div>
      </div>
      <CursorTrail enabled={!!ready} />
      <RepositoryFooter ready={!!ready} />
      <LandingLoader />
    </main>
  );
}
