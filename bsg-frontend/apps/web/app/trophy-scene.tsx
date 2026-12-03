"use client";

import { useEffect, useRef, useState } from "react";
import { LiquidMetal } from "@paper-design/shaders-react";

const silhouette = "M15 3H65.5C65.5 5.5 65.3 8 65 10.5H77.5Q80 10.5 80 13C79.9 30.5 74.2 37.5 56 39C52.6 43.4 48.6 45.8 44 46.4V58H55Q58 58 58 61V62Q58 65 55 65H26Q23 65 23 62V61Q23 58 26 58H37V46.3C32.4 45.8 28.2 43.3 24.5 39C6.2 37.5 .6 30.5 .5 13Q.5 10.5 3 10.5H15.6C15.2 8 15 5.5 15 3ZM64.4 15.5H74.9C74.4 26.6 70.9 31.5 60 33.3C62.6 27 63.9 20.5 64.4 15.5ZM16.4 15.5H5.6C6.1 26.6 9.7 31.5 20.5 33.3C18.2 27 16.9 20.5 16.4 15.5Z";
const code = "M29.5 14L36.8326 21L29.5 28M42 28H52";
const image = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="900" viewBox="-10 -10 101 90"><path d="${silhouette}" fill="black" fill-rule="evenodd"/></svg>`)}`;
const shaderContext = { preserveDrawingBuffer: true };

export default function TrophyScene({ paused }: { paused: boolean }) {
  const trophy = useRef<HTMLDivElement>(null);
  const volumeHost = useRef<HTMLDivElement>(null);
  const [volume, setVolume] = useState(false);
  const [webgl, setWebgl] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update(); preference.addEventListener("change", update);
    const visibility = () => setHidden(document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2");
    setWebgl(Boolean(context));
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return () => {
      preference.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (!webgl) return;
    let cancelled = false, dispose: (() => void) | undefined, attempts = 0;
    const probe = document.createElement("canvas");
    probe.width = probe.height = 1;
    const probeContext = probe.getContext("2d", { willReadFrequently: true })!;
    const timer = window.setInterval(async () => {
      if (++attempts > 100) { window.clearInterval(timer); return; }
      const source = trophy.current?.querySelector<HTMLCanvasElement>(".paper-metal canvas");
      if (!source || !volumeHost.current || !source.width || !source.height) return;
      // Wait for the actual liquid image, including when reduced motion freezes its first frame.
      probeContext.clearRect(0, 0, 1, 1);
      probeContext.drawImage(source, source.width / 2, source.height / 2, 1, 1, 0, 0, 1, 1);
      if (probeContext.getImageData(0, 0, 1, 1).data[3] === 0) return;
      window.clearInterval(timer);
      try {
        const { mountTrophy } = await import("./trophy-renderer");
        if (cancelled || !volumeHost.current) return;
        dispose = mountTrophy({
          host: volumeHost.current, source, silhouette,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          paused,
          onContextLost: () => { dispose?.(); setVolume(false); },
        });
        if (cancelled) dispose();
        else setVolume(true);
      } catch (error) {
        // Keep the original live Paper trophy if 3D rendering is unavailable.
        if (!cancelled) {
          if (volumeHost.current) volumeHost.current.dataset.renderError = error instanceof Error ? error.message : String(error);
          setVolume(false);
        }
      }
    }, 100);
    return () => { cancelled = true; window.clearInterval(timer); dispose?.(); };
  }, [webgl, paused]);
  useEffect(() => {
    const element = trophy.current;
    if (!element || volume || reducedMotion || paused || hidden || !window.matchMedia("(pointer: fine)").matches) return;
    let targetX = 0, targetY = 0, currentX = 0, currentY = 0, frame = 0, last = 0;
    function render(now: number) {
      const delta = Math.min((now - last) / 1000, 0.05); last = now;
      const blend = 1 - Math.exp(-6 * delta);
      currentX += (targetX - currentX) * blend;
      currentY += (targetY - currentY) * blend;
      element.style.setProperty("--tilt-x", `${currentX.toFixed(3)}deg`);
      element.style.setProperty("--tilt-y", `${currentY.toFixed(3)}deg`);
      element.style.setProperty("--drift-x", `${(-currentY * .7).toFixed(3)}px`);
      element.style.setProperty("--drift-y", `${(currentX * .6).toFixed(3)}px`);
      if (Math.abs(targetX - currentX) + Math.abs(targetY - currentY) > 0.005) frame = requestAnimationFrame(render);
      else frame = 0;
    }
    function schedule() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(render); } }
    function move(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      targetX = Math.max(-1, Math.min(1, event.clientY / window.innerHeight * 2 - 1)) * 4;
      targetY = Math.max(-1, Math.min(1, event.clientX / window.innerWidth * 2 - 1)) * -8;
      schedule();
    }
    function reset() { targetX = 0; targetY = 0; schedule(); }
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", reset);
    window.addEventListener("blur", reset);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", reset);
      window.removeEventListener("blur", reset);
      element.style.removeProperty("--tilt-x"); element.style.removeProperty("--tilt-y");
      element.style.removeProperty("--drift-x"); element.style.removeProperty("--drift-y");
    };
  }, [reducedMotion, paused, hidden, volume]);
  return <div ref={trophy} className={`liquid-trophy${volume ? " has-volume" : ""}`} role="img" aria-label="Liquid-gold BSG trophy with a black code prompt">
    <div className="trophy-fallback">
    <svg className="trophy-base-art" viewBox="-10 -10 101 90" fill="none" aria-hidden="true"><defs><linearGradient id="trophy-gold" x1="0" x2="81" y1="0" y2="65" gradientUnits="userSpaceOnUse"><stop stopColor="#9b661e"/><stop offset=".25" stopColor="#f3d079"/><stop offset=".5" stopColor="#d7a13b"/><stop offset=".75" stopColor="#ffe394"/><stop offset="1" stopColor="#b87b20"/></linearGradient></defs><path d={silhouette} fill="url(#trophy-gold)" fillRule="evenodd"/></svg>
    {webgl && <LiquidMetal className="paper-metal" image={image} colorBack="#00000000" colorTint="#eab94f" speed={paused || reducedMotion || hidden ? 0 : 0.065} frame={120} fit="contain" scale={1} repetition={1.2} softness={0.3} distortion={0.035} contour={0.22} shiftRed={0} shiftBlue={0} angle={65} maxPixelCount={1200000} minPixelRatio={1} webGlContextAttributes={shaderContext}/>}
    <svg className="trophy-code" viewBox="-10 -10 101 90" fill="none" aria-hidden="true"><path d={code} stroke="#080a07" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </div>
    <div ref={volumeHost} className="trophy-volume" aria-hidden="true" />
  </div>;
}
