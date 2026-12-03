"use client";

import { useEffect, useState } from "react";
import CircleOrbit from "./circle-orbit";

export default function RepositoryFooter({ ready }: { ready: boolean }) {
  const [lines, setLines] = useState(50200);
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
      <div className="repository-stat" aria-label="Approximately 50,200 lines of code. 768 commits. Building since 2023.">
        <div className="repository-stat-heading" aria-hidden="true">
          <span className="repository-stat-number">{(lines / 1000).toFixed(1)}<span>K</span></span>
          <span className="repository-stat-label">lines of code</span>
        </div>
        <p aria-hidden="true">768 commits <span>·</span> since 2023</p>
      </div>
      <CircleOrbit ready={ready} />
    </footer>
  );
}
