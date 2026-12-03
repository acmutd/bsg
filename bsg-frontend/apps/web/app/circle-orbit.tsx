"use client";

import { useEffect, useRef } from "react";
import { animate } from "animejs";

export default function CircleOrbit({ ready }: { ready: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const first = useRef<SVGCircleElement>(null);
  const second = useRef<SVGCircleElement>(null);

  useEffect(() => {
    if (!ready) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pose = { angle: 0 };
    function paint(time: number) {
      const x = 32 + 11 * Math.sin(pose.angle), y = 24 - 11 * Math.cos(pose.angle);
      for (const [circle, px, py] of [[first.current, x, y], [second.current, 64 - x, 48 - y]] as const) {
        circle?.setAttribute("transform", `translate(${px} ${py})`);
      }
      svg.current?.setAttribute("data-phase", (time / 5000).toFixed(3));
      svg.current?.setAttribute("data-angle", pose.angle.toFixed(5));
    }
    const animation = animate(pose, {
      angle: [
        // Pull back, make the turn, then settle with decreasing pendulum swings.
        { to: -.24, duration: 350, ease: "inOutSine" },
        { to: Math.PI * 2 + .3, duration: 2650, ease: "inOutCubic" },
        { to: Math.PI * 2 - .11, duration: 420, ease: "inOutSine" },
        { to: Math.PI * 2 + .035, duration: 320, ease: "inOutSine" },
        { to: Math.PI * 2, duration: 260, ease: "inOutSine" },
        { to: Math.PI * 2, duration: 1000, ease: "linear" },
      ],
      loop: true,
      autoplay: false,
      onUpdate: self => paint(self.iterationCurrentTime),
    });
    function sync() {
      if (preference.matches) {
        animation.pause();
        animation.reset();
        pose.angle = 0;
        paint(0);
      } else if (document.hidden) animation.pause();
      else animation.resume();
    }
    preference.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      animation.cancel();
      preference.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ready]);

  return <svg ref={svg} className="repository-orbit" data-motion="animejs" viewBox="0 0 64 48" aria-hidden="true">
    <circle ref={first} r="4" transform="translate(32 13)" />
    <circle ref={second} r="4" transform="translate(32 35)" />
  </svg>;
}
