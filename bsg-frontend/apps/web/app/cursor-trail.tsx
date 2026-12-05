"use client";

import { useEffect, useId, useRef } from "react";

type Drop = { x: number; y: number; born: number; radius: number; vx: number; vy: number };
type Fluid = NonNullable<ReturnType<typeof import("./fluid-trail").createFluidTrail>>;

export default function CursorTrail({ enabled = true }: { enabled?: boolean }) {
  const trail = useRef<HTMLDivElement>(null);
  const charcoalFilter = `trail-charcoal-${useId().replace(/:/g, "")}`;
  useEffect(() => {
    const element = trail.current;
    if (!enabled || !element || !CSS.supports("backdrop-filter", "invert(1)")) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = window.matchMedia("(pointer: fine)");
    let drops: Drop[] = [], frame = 0;
    let fluid: Fluid | null = null, fluidActive = false, generation = 0, cancelled = false;
    let lastInput = 0, lastFrame = 0;
    let previous: { x: number; y: number; time: number } | null = null;
    const lifetime = 1250;
    const number = (value: number) => value.toFixed(1);
    function clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      drops = [];
      previous = null;
      fluidActive = false;
      lastInput = lastFrame = 0;
      fluid?.clear();
      element!.style.clipPath = 'path("M0 0")';
    }
    function setupFluid() {
      const version = ++generation;
      fluid?.dispose(); fluid = null; fluidActive = false;
      if (preference.matches || !pointer.matches) return;
      import("./fluid-trail").then(({ createFluidTrail }) => {
        if (cancelled || version !== generation) return;
        fluid = createFluidTrail(innerWidth, innerHeight);
        element!.dataset.renderer = fluid ? "webgl-fluid" : "ribbon";
      }).catch(() => { element!.dataset.renderer = "ribbon"; });
    }
    function render(now: number) {
      frame = 0;
      if (now-lastInput >= lifetime) { clear(); return; }
      if (lastFrame && now-lastFrame < 1000/30) { frame=requestAnimationFrame(render); return; }
      const delta = lastFrame ? (now-lastFrame)/1000 : 1/30;
      lastFrame = now;
      if (fluid && fluidActive) {
        try {
          const fade = Math.min(1, (lifetime-(now-lastInput))/300);
          const path = fluid.step(delta, fade);
          element!.style.clipPath = path ? `path(evenodd, "${path}")` : 'path("M0 0")';
          frame=requestAnimationFrame(render);
          return;
        } catch {
          fluid.dispose(); fluid=null; fluidActive=false;
          element!.dataset.renderer="ribbon";
        }
      }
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
      const path = paths.join("");
      element!.style.clipPath = `path("${path}")`;
      frame = requestAnimationFrame(render);
    }
    function move(event: PointerEvent) {
      if (preference.matches || !pointer.matches || document.hidden || event.pointerType !== "mouse") return;
      const now = performance.now(), x = event.clientX, y = event.clientY;
      if (x<0 || y<0 || x>=innerWidth || y>=innerHeight) { detach(); return; }
      const dx = previous ? x-previous.x : 0, dy = previous ? y-previous.y : 0;
      const distance = Math.hypot(dx,dy);
      if (previous && distance < 3) return;
      const speed = previous ? Math.min(distance / Math.max(now-previous.time, 8), 3) : 0;
      const radius = 11 + speed*4;
      const elapsed = previous ? Math.max(now-previous.time, 8)/1000 : .016;
      lastInput = now;
      element!.dataset.pointer = "inside";
      const steps = previous ? Math.min(20, Math.max(1, Math.ceil(distance/10))) : 1;
      for (let i = 1; i <= steps; i++) {
        const t = i/steps;
        const px = previous ? previous.x+dx*t : x, py = previous ? previous.y+dy*t : y;
        drops.push({
          x: px,
          y: py,
          born: now,
          radius,
          vx: distance ? dx/distance : 0,
          vy: distance ? dy/distance : 0,
        });
        if (fluid) {
          fluid.splat(px,py,dx/elapsed,dy/elapsed,radius*.72);
          fluidActive=true;
        }
      }
      if (drops.length > 120) drops.splice(0, drops.length-120);
      previous = { x, y, time: now };
      if (!frame) frame = requestAnimationFrame(render);
    }
    function detach() {
      previous=null;
      element!.dataset.pointer="outside";
      // Keep the existing field alive; crossing onto another monitor is not a reset.
    }
    function out(event: MouseEvent | PointerEvent) { if (!event.relatedTarget) detach(); }
    function resize() { clear(); setupFluid(); }
    function visibility() { if (document.hidden) clear(); }
    function preferenceChanged() { clear(); setupFluid(); }
    setupFluid();
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("resize", resize);
    window.addEventListener("blur", detach);
    window.addEventListener("mouseleave", detach);
    document.documentElement.addEventListener("pointerleave", detach);
    document.addEventListener("pointerout", out);
    document.addEventListener("mouseout", out);
    document.addEventListener("visibilitychange", visibility);
    preference.addEventListener("change", preferenceChanged);
    pointer.addEventListener("change", preferenceChanged);
    return () => {
      cancelled=true; generation++;
      clear();
      fluid?.dispose();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", resize);
      window.removeEventListener("blur", detach);
      window.removeEventListener("mouseleave", detach);
      document.documentElement.removeEventListener("pointerleave", detach);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("mouseout", out);
      document.removeEventListener("visibilitychange", visibility);
      preference.removeEventListener("change", preferenceChanged);
      pointer.removeEventListener("change", preferenceChanged);
    };
  }, [enabled]);
  const filter = `url(#${charcoalFilter})`;
  const invertedChannel = (charcoal: number, ivory: number) =>
    [ivory, ivory, charcoal, charcoal, charcoal].map(value => (value + .5) / 255).join(" ");
  return <>
    <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
      <defs>
        <filter id={charcoalFilter} colorInterpolationFilters="sRGB">
          {/* Use the original inverted wordmark's lighter charcoal for all text. */}
          <feColorMatrix type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncR type="table" tableValues={invertedChannel(86, 236)} />
            <feFuncG type="table" tableValues={invertedChannel(89, 238)} />
            <feFuncB type="table" tableValues={invertedChannel(83, 225)} />
          </feComponentTransfer>
        </filter>
      </defs>
    </svg>
    <div ref={trail} className="cursor-liquid-trail" aria-hidden="true"
      style={{ backdropFilter: filter, WebkitBackdropFilter: filter }} />
  </>;
}
