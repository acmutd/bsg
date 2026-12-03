"use client";

import { useEffect, useRef } from "react";

type Drop = { x: number; y: number; born: number; radius: number; vx: number; vy: number };

export default function CursorTrail() {
  const trail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = trail.current;
    if (!element || !CSS.supports("backdrop-filter", "invert(1)")) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = window.matchMedia("(pointer: fine)");
    let drops: Drop[] = [], frame = 0;
    let previous: { x: number; y: number; time: number } | null = null;
    const lifetime = 1250;
    const number = (value: number) => value.toFixed(1);
    function clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      drops = [];
      previous = null;
      element!.style.clipPath = 'path("M0 0")';
    }
    function render(now: number) {
      frame = 0;
      drops = drops.filter(drop => now - drop.born < lifetime);
      if (!drops.length) { clear(); return; }
      const points = drops.map(drop => {
        const age = Math.max(0, (now - drop.born) / lifetime);
        const shrink = Math.pow(1 - age, .8);
        const curl = Math.sin(age * Math.PI) * 7;
        return {
          x: drop.x + drop.vx * age * 10 - drop.vy * curl,
          y: drop.y + drop.vy * age * 10 + drop.vx * curl,
          radius: Math.max(.1, drop.radius * shrink * (1 + Math.sin(age * 8) * .06)),
        };
      });
      const paths: string[] = [];
      for (let i = 0; i < points.length; i++) {
        const p = points[i], r = p.radius;
        paths.push(`M${number(p.x + r)} ${number(p.y)}a${number(r)} ${number(r)} 0 1 1 ${number(-2*r)} 0a${number(r)} ${number(r)} 0 1 1 ${number(2*r)} 0Z`);
        if (!i) continue;
        const a = points[i-1], dx = p.x-a.x, dy = p.y-a.y;
        const length = Math.hypot(dx,dy);
        if (length < .1) continue;
        const nx = -dy/length, ny = dx/length;
        paths.push(`M${number(a.x+nx*a.radius)} ${number(a.y+ny*a.radius)}L${number(a.x-nx*a.radius)} ${number(a.y-ny*a.radius)}L${number(p.x-nx*r)} ${number(p.y-ny*r)}L${number(p.x+nx*r)} ${number(p.y+ny*r)}Z`);
      }
      element!.style.clipPath = `path("${paths.join("")}")`;
      frame = requestAnimationFrame(render);
    }
    function move(event: PointerEvent) {
      if (preference.matches || !pointer.matches || document.hidden || event.pointerType !== "mouse") return;
      const now = performance.now(), x = event.clientX, y = event.clientY;
      const dx = previous ? x-previous.x : 0, dy = previous ? y-previous.y : 0;
      const distance = Math.hypot(dx,dy);
      if (previous && distance < 3) return;
      const speed = previous ? Math.min(distance / Math.max(now-previous.time, 8), 3) : 0;
      const radius = 23 + speed*9;
      const steps = previous ? Math.min(20, Math.max(1, Math.ceil(distance/10))) : 1;
      for (let i = 1; i <= steps; i++) {
        const t = i/steps;
        drops.push({
          x: previous ? previous.x+dx*t : x,
          y: previous ? previous.y+dy*t : y,
          born: now,
          radius,
          vx: distance ? dx/distance : 0,
          vy: distance ? dy/distance : 0,
        });
      }
      if (drops.length > 120) drops.splice(0, drops.length-120);
      previous = { x, y, time: now };
      if (!frame) frame = requestAnimationFrame(render);
    }
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("resize", clear);
    window.addEventListener("blur", clear);
    document.documentElement.addEventListener("pointerleave", clear);
    document.addEventListener("visibilitychange", clear);
    preference.addEventListener("change", clear);
    pointer.addEventListener("change", clear);
    return () => {
      clear();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", clear);
      window.removeEventListener("blur", clear);
      document.documentElement.removeEventListener("pointerleave", clear);
      document.removeEventListener("visibilitychange", clear);
      preference.removeEventListener("change", clear);
      pointer.removeEventListener("change", clear);
    };
  }, []);
  return <div ref={trail} className="cursor-liquid-trail" aria-hidden="true"
    style={{ backdropFilter: "grayscale(1) invert(1) contrast(2.4)", WebkitBackdropFilter: "grayscale(1) invert(1) contrast(2.4)" }} />;
}
