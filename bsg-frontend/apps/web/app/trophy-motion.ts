import { animate, createAnimatable, spring } from "animejs";

type Pose = { x: number; y: number; lift: number; roll: number };

/** Shared Anime.js movement for both the dimensional trophy and its SVG fallback. */
export function mountTrophyMotion(apply: (pose: Pose) => void, paused: boolean) {
  const pose: Pose = { x: 0, y: 0, lift: 0, roll: 0 };
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = window.matchMedia("(pointer: fine)");
  let enabled = false;
  const follow = createAnimatable(pose, {
    x: 900,
    y: 900,
    ease: spring({ stiffness: 85, damping: 18 }),
    onUpdate: () => apply(pose),
  });
  const float = animate(pose, {
    lift: [-.45, .45],
    roll: [-.006, .006],
    duration: 4600,
    ease: "inOutSine",
    alternate: true,
    loop: true,
    autoplay: false,
    onUpdate: () => apply(pose),
  });
  function reset() { if (enabled) { follow.x(0); follow.y(0); } }
  function move(event: PointerEvent) {
    if (!enabled || !pointer.matches || event.pointerType !== "mouse") return;
    follow.x(Math.max(-1, Math.min(1, event.clientX / window.innerWidth * 2 - 1)));
    follow.y(Math.max(-1, Math.min(1, event.clientY / window.innerHeight * 2 - 1)));
  }
  function sync() {
    enabled = !paused && !preference.matches && !document.hidden;
    if (enabled) float.resume();
    else {
      float.pause();
      Object.values(follow.animations).forEach(animation => animation.pause());
      pose.x = pose.y = pose.lift = pose.roll = 0;
      apply(pose);
    }
  }
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("blur", reset);
  document.documentElement.addEventListener("pointerleave", reset);
  document.addEventListener("visibilitychange", sync);
  preference.addEventListener("change", sync);
  sync();
  return () => {
    float.cancel();
    follow.revert();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("blur", reset);
    document.documentElement.removeEventListener("pointerleave", reset);
    document.removeEventListener("visibilitychange", sync);
    preference.removeEventListener("change", sync);
  };
}
