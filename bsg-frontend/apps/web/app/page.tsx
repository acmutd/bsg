import TrophyScene from "./trophy-scene";
import BrandMark from "./brand-mark";
import HeroWordmark from "./hero-wordmark";
import CursorTrail from "./cursor-trail";
import "./landing.css";

export default function Page() {
  return (
    <main className="bsg-landing">
      <header className="landing-nav">
        <BrandMark />
        <button className="play-button" type="button" disabled>Play</button>
      </header>
      <div className="hero-stage">
        <h1 className="hero-type"><span className="sr-only">BSG</span><HeroWordmark /></h1>
        <div className="hero-ground" aria-hidden="true" />
        <div className="hero-object"><TrophyScene paused={false}/></div>
      </div>
      <CursorTrail />
    </main>
  );
}
