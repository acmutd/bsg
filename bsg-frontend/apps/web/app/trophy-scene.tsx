"use client";

import { useEffect, useRef, useState } from "react";
import { LiquidMetal } from "@paper-design/shaders-react";
import { mountTrophyMotion } from "./trophy-motion";

const silhouette = "M15 3H65.5C65.5 5.5 65.3 8 65 10.5H77.5Q80 10.5 80 13C79.9 30.5 74.2 37.5 56 39C52.6 43.4 48.6 45.8 44 46.4V58H55Q58 58 58 61V62Q58 65 55 65H26Q23 65 23 62V61Q23 58 26 58H37V46.3C32.4 45.8 28.2 43.3 24.5 39C6.2 37.5 .6 30.5 .5 13Q.5 10.5 3 10.5H15.6C15.2 8 15 5.5 15 3ZM64.4 15.5H74.9C74.4 26.6 70.9 31.5 60 33.3C62.6 27 63.9 20.5 64.4 15.5ZM16.4 15.5H5.6C6.1 26.6 9.7 31.5 20.5 33.3C18.2 27 16.9 20.5 16.4 15.5Z";
const code = "M29.5 14L36.8326 21L29.5 28M42 28H52";
const image = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="900" viewBox="-10 -10 101 90"><path d="${silhouette}" fill="black" fill-rule="evenodd"/></svg>`)}`;
const shaderContext = { preserveDrawingBuffer: true };

export default function TrophyScene({ paused, onReady }: { paused: boolean; onReady?: (mode: "volume" | "fallback") => void }) {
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
    if (!context) onReady?.("fallback");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return () => {
      preference.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [onReady]);
  useEffect(() => {
    if (!volume) return;
    let second = 0;
    // Let the resized liquid source and the 3D canvas paint before revealing the landing.
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => onReady?.("volume")); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [volume, onReady]);
  useEffect(() => {
    if (!webgl) return;
    const rendererModule = import("./trophy-renderer");
    // Attach a rejection handler immediately while the liquid source is still warming up.
    rendererModule.catch(() => {});
    let cancelled = false, expired = false, mounted = false, dispose: (() => void) | undefined, attempts = 0;
    const deadline = window.setTimeout(() => {
      if (cancelled || mounted) return;
      expired = true;
      window.clearInterval(timer);
      onReady?.("fallback");
    }, 12000);
    const probe = document.createElement("canvas");
    probe.width = probe.height = 1;
    const probeContext = probe.getContext("2d", { willReadFrequently: true })!;
    const timer = window.setInterval(async () => {
      if (++attempts > 100) { window.clearInterval(timer); onReady?.("fallback"); return; }
      const source = trophy.current?.querySelector<HTMLCanvasElement>(".paper-metal canvas");
      if (!source || !volumeHost.current || !source.width || !source.height) return;
      // Wait for the actual liquid image, including when reduced motion freezes its first frame.
      probeContext.clearRect(0, 0, 1, 1);
      probeContext.drawImage(source, source.width / 2, source.height / 2, 1, 1, 0, 0, 1, 1);
      if (probeContext.getImageData(0, 0, 1, 1).data[3] === 0) return;
      window.clearInterval(timer);
      try {
        const { mountTrophy } = await rendererModule;
        if (cancelled || expired || !volumeHost.current) return;
        dispose = mountTrophy({
          host: volumeHost.current, source, silhouette,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          paused,
          onContextLost: () => { dispose?.(); setVolume(false); onReady?.("fallback"); },
        });
        if (cancelled || expired) dispose();
        else { mounted = true; window.clearTimeout(deadline); setVolume(true); }
      } catch (error) {
        // Keep the original live Paper trophy if 3D rendering is unavailable.
        if (!cancelled) {
          window.clearTimeout(deadline);
          if (volumeHost.current) volumeHost.current.dataset.renderError = error instanceof Error ? error.message : String(error);
          setVolume(false);
          onReady?.("fallback");
        }
      }
    }, 100);
    return () => { cancelled = true; window.clearInterval(timer); window.clearTimeout(deadline); dispose?.(); };
  }, [webgl, paused, onReady]);
  useEffect(() => {
    const element = trophy.current;
    if (!element || volume) return;
    const dispose = mountTrophyMotion(pose => {
      element.style.setProperty("--tilt-x", `${(pose.y * 4).toFixed(3)}deg`);
      element.style.setProperty("--tilt-y", `${(-pose.x * 8).toFixed(3)}deg`);
      element.style.setProperty("--drift-x", `${(pose.x * 6).toFixed(3)}px`);
      element.style.setProperty("--drift-y", `${(pose.lift * 7 + pose.y * 2).toFixed(3)}px`);
      element.style.setProperty("--roll", `${(pose.roll * 57.296).toFixed(3)}deg`);
    }, paused);
    return () => {
      dispose();
      element.style.removeProperty("--tilt-x"); element.style.removeProperty("--tilt-y");
      element.style.removeProperty("--drift-x"); element.style.removeProperty("--drift-y");
      element.style.removeProperty("--roll");
    };
  }, [paused, volume]);
  return <div ref={trophy} className={`liquid-trophy${volume ? " has-volume" : ""}`} role="img" aria-label="Liquid-gold BSG trophy with a black code prompt">
    <div className="trophy-fallback">
    <svg className="trophy-base-art" viewBox="-10 -10 101 90" fill="none" aria-hidden="true"><defs><linearGradient id="trophy-gold" x1="0" x2="81" y1="0" y2="65" gradientUnits="userSpaceOnUse"><stop stopColor="#9b661e"/><stop offset=".25" stopColor="#f3d079"/><stop offset=".5" stopColor="#d7a13b"/><stop offset=".75" stopColor="#ffe394"/><stop offset="1" stopColor="#b87b20"/></linearGradient></defs><path d={silhouette} fill="url(#trophy-gold)" fillRule="evenodd"/></svg>
    {webgl && <LiquidMetal className="paper-metal" image={image} colorBack="#00000000" colorTint="#eab94f" speed={paused || reducedMotion || hidden ? 0 : 0.065} frame={120} fit="contain" scale={1} repetition={1.2} softness={0.3} distortion={0.035} contour={0.22} shiftRed={0} shiftBlue={0} angle={65} maxPixelCount={1200000} minPixelRatio={1} webGlContextAttributes={shaderContext}/>}
    <svg className="trophy-code" viewBox="-10 -10 101 90" fill="none" aria-hidden="true"><path d={code} stroke="#080a07" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </div>
    <div ref={volumeHost} className="trophy-volume" aria-hidden="true" />
  </div>;
}
