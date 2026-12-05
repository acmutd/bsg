"use client";

import { useEffect, useRef } from "react";
import { createTimeline } from "animejs";

export default function LandingLoader({ ready, onDrawn, onComplete }: { ready: boolean; onDrawn: () => void; onComplete: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const markReady = useRef<() => void>(() => {});

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const svg = element.querySelector("svg")!;
    const parts = [...element.querySelectorAll<SVGPathElement>(".loader-part")];
    const code = [...element.querySelectorAll<SVGPathElement>(".loader-code")];
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const animations: { cancel: () => unknown }[] = [];
    let drawn = false, assetsReady = false, completing = false, finished = false;

    function reveal() {
      if (finished) return;
      finished = true;
      element!.dataset.phase = "complete";
      onComplete();
    }
    function complete() {
      if (!drawn || !assetsReady || completing || finished) return;
      completing = true;
      element!.dataset.phase = "finishing";
      if (preference.matches) { reveal(); return; }
      const completion = createTimeline({ onComplete: reveal });
      completion
        .add(code[0], { strokeDashoffset: [1, 0], duration: 240, ease: "outCubic" }, 0)
        .add(code[1], { strokeDashoffset: [1, 0], duration: 180, ease: "outCubic" }, 160)
        .add(svg, { translateY: [0, -4], scale: [1, 1.04], duration: 280, ease: "outCubic" }, 40)
        .add(svg, { translateY: 0, scale: 1, duration: 240, ease: "inOutSine" }, 320)
        .add(element, { opacity: [1, 0], duration: 180, ease: "inSine" }, 600);
      animations.push(completion);
    }
    function showStatic() {
      animations.forEach(animation => animation.cancel());
      [...parts, ...code].forEach(path => { path.style.strokeDashoffset = "0"; });
      svg.style.transform = "none";
      drawn = true;
      onDrawn();
      if (assetsReady) reveal();
    }

    element.dataset.phase = "drawing";
    element.style.opacity = "1";
    [...parts, ...code].forEach(path => { path.style.strokeDashoffset = "1"; });
    if (preference.matches) showStatic();
    else {
      const drawing = createTimeline({ onComplete: () => {
        drawn = true;
        element.dataset.phase = "waiting";
        onDrawn();
        complete();
      } });
      parts.forEach((path, index) => drawing.add(path, {
        strokeDashoffset: [1, 0], duration: index === 2 ? 480 : 300, ease: "inOutCubic",
      }, [0, 120, 240, 460, 500][index]));
      animations.push(drawing);
    }
    markReady.current = () => { assetsReady = true; complete(); };
    function changed() { if (preference.matches) showStatic(); }
    preference.addEventListener("change", changed);
    return () => {
      finished = true;
      markReady.current = () => {};
      animations.forEach(animation => animation.cancel());
      preference.removeEventListener("change", changed);
    };
  }, [onDrawn, onComplete]);

  useEffect(() => { if (ready) markReady.current(); }, [ready]);

  return <div ref={host} className="landing-loader" role="status" aria-label="Loading BSG">
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <g transform="translate(7 15)" strokeWidth="3.5">
        <path className="loader-part" pathLength="1" d="M26 61.5H56" />
        <path className="loader-part" pathLength="1" d="M41 61.5V47" />
        <path className="loader-part" pathLength="1" d="M15 3H65.5S65.14 46.68 40.5 46.5C15.94 46.32 15 3 15 3Z" />
        <path className="loader-part" pathLength="1" d="M15.5 13H3C3.12 30.3 8.4 34.63 23 37" />
        <path className="loader-part" pathLength="1" d="M65 13H77.5C77.38 30.3 72.1 34.63 57.5 37" />
        <path className="loader-code" pathLength="1" d="M29.5 13.5 36.83 20.5 29.5 27.5" />
        <path className="loader-code" pathLength="1" d="M40 27.5H51.5" />
      </g>
    </svg>
  </div>;
}
