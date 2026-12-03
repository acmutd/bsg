"use client";

import { useEffect, useId, useRef, useState } from "react";

export default function RepositoryFooter({ ready }: { ready: boolean }) {
  const [lines, setLines] = useState(50200);
  const liquidFilter = `orbit-liquid-${useId().replace(/:/g, "")}`;
  const orbit = useRef<SVGSVGElement>(null);
  const fluidPath = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (!ready) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cancelled = false, frame = 0, lastFrame = 0;
    let previous: { x: number; y: number } | null = null;
    let fluid: ReturnType<typeof import("./fluid-trail").createFluidTrail> = null;
    function render(now: number) {
      frame = 0;
      if (!fluid || document.hidden || preference.matches) return;
      if (lastFrame && now - lastFrame < 1000 / 30) { frame = requestAnimationFrame(render); return; }
      const delta = lastFrame ? (now - lastFrame) / 1000 : 1 / 30;
      lastFrame = now;
      const dots = orbit.current?.querySelector<SVGGElement>(".repository-orbit-dots");
      const time = Number(dots?.getAnimations()[0]?.currentTime ?? 0);
      const phase = (time % 5000) / 5000;
      const matrix = new DOMMatrix(getComputedStyle(dots!).transform);
      const point = { x: 32 + 11 * matrix.c * -1, y: 24 - 11 * matrix.d };
      const vx = previous ? (point.x - previous.x) / delta : 0;
      const vy = previous ? (point.y - previous.y) / delta : 0;
      previous = point;
      try {
        if (phase < .8) {
          fluid.splat(point.x, point.y, vx, vy, 2.8);
          fluid.splat(64 - point.x, 48 - point.y, -vx, -vy, 2.8);
          const fade = 1 - Math.max(0, (phase - .65) / .15);
          fluidPath.current?.setAttribute("d", fluid.step(delta, fade));
          // Let the simulated contour define the moving drops, then blend into the resting colon.
          dots!.style.opacity = String(1 - fade);
        } else {
          fluid.clear();
          fluidPath.current?.setAttribute("d", "");
          dots!.style.opacity = "1";
        }
        frame = requestAnimationFrame(render);
      } catch {
        fluid.dispose(); fluid = null;
        fluidPath.current?.setAttribute("d", "");
        orbit.current?.setAttribute("data-renderer", "fallback");
        dots!.style.opacity = "1";
      }
    }
    function visibility() {
      cancelAnimationFrame(frame);
      lastFrame = 0; previous = null;
      fluid?.clear();
      fluidPath.current?.setAttribute("d", "");
      orbit.current?.querySelector<SVGGElement>(".repository-orbit-dots")?.style.setProperty("opacity", "1");
      if (!document.hidden && !preference.matches && fluid) frame = requestAnimationFrame(render);
    }
    import("./fluid-trail").then(({ createFluidTrail }) => {
      if (cancelled || preference.matches) return;
      fluid = createFluidTrail(64, 48, 96, 24);
      if (fluid) {
        orbit.current?.setAttribute("data-renderer", "fluid");
        visibility();
      }
    }).catch(() => {});
    document.addEventListener("visibilitychange", visibility);
    preference.addEventListener("change", visibility);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      fluid?.dispose();
      document.removeEventListener("visibilitychange", visibility);
      preference.removeEventListener("change", visibility);
    };
  }, [ready]);

  useEffect(() => {
    if (!ready || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now();
    function tick(now: number) {
      const progress = Math.min((now - start) / 3000, 1);
      setLines(Math.round(50200 * (1 - Math.pow(1 - progress, 4))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ready]);

  return (
    <footer className="repository-footer">
      <div className="repository-stat" aria-label="Approximately 50,200 lines of code including CSV data. 768 commits. Building since 2023.">
        <div className="repository-stat-heading" aria-hidden="true">
          <span className="repository-stat-number">{(lines / 1000).toFixed(1)}<span>K</span></span>
          <span className="repository-stat-label">lines of code<br />+ CSV data</span>
        </div>
        <p aria-hidden="true">768 commits <span>·</span> since 2023</p>
      </div>
      <svg ref={orbit} className="repository-orbit" viewBox="0 0 64 48" aria-hidden="true">
        <defs>
          <filter id={liquidFilter} x="-60%" y="-60%" width="220%" height="220%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation=".85" />
            <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7" />
          </filter>
        </defs>
        <path ref={fluidPath} fillRule="evenodd" />
        <g className="repository-orbit-dots">
          <g filter={`url(#${liquidFilter})`}>
            <g transform="translate(32 13)">
              <g className="repository-liquid-drop">
                <circle r="5" />
                <circle className="repository-liquid-tail" cx="-5" cy=".7" r="2.7" />
                <circle className="repository-liquid-tail-tip" cx="-9" cy="1.5" r="1.6" />
              </g>
            </g>
            <g transform="translate(32 35) rotate(180)">
              <g className="repository-liquid-drop">
                <circle r="5" />
                <circle className="repository-liquid-tail" cx="-5" cy=".7" r="2.7" />
                <circle className="repository-liquid-tail-tip" cx="-9" cy="1.5" r="1.6" />
              </g>
            </g>
          </g>
        </g>
      </svg>
    </footer>
  );
}
