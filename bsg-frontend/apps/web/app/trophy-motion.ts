type Pose = { x: number; y: number; lift: number; roll: number };

/** One display-synchronized clock for the float and a critically damped pointer response. */
export function mountTrophyMotion(apply: (pose: Pose) => void, paused: boolean) {
  const pose: Pose = { x: 0, y: 0, lift: -.45, roll: -.006 };
  const target = { x: 0, y: 0 }, velocity = { x: 0, y: 0 };
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = window.matchMedia("(pointer: fine)");
  let enabled = false, frame = 0, lastTime = 0, floatTime = 0;
  function render(now: number) {
    frame = 0;
    if (!enabled) return;
    const dt = lastTime ? Math.min((now - lastTime) / 1000, .05) : 1 / 60;
    lastTime = now;
    floatTime += dt;
    // Exact critically damped spring: continuous velocity, no bounce, independent of refresh rate.
    const omega = 20, decay = Math.exp(-omega * dt);
    for (const axis of ["x", "y"] as const) {
      const error = pose[axis] - target[axis];
      const change = velocity[axis] + omega * error;
      pose[axis] = target[axis] + (error + change * dt) * decay;
      velocity[axis] = (velocity[axis] - omega * change * dt) * decay;
    }
    const float = -Math.cos(floatTime * Math.PI * 2 / 9.2);
    pose.lift = float * .45;
    pose.roll = float * .006;
    apply(pose);
    frame = requestAnimationFrame(render);
  }
  function reset() { target.x = target.y = 0; }
  function move(event: PointerEvent) {
    if (!enabled || !pointer.matches || event.pointerType !== "mouse") return;
    target.x = Math.max(-1, Math.min(1, event.clientX / innerWidth * 2 - 1));
    target.y = Math.max(-1, Math.min(1, event.clientY / innerHeight * 2 - 1));
  }
  function sync() {
    cancelAnimationFrame(frame);
    frame = lastTime = 0;
    enabled = !paused && !preference.matches && !document.hidden;
    if (enabled) frame = requestAnimationFrame(render);
    else {
      reset(); velocity.x = velocity.y = 0;
      pose.x = pose.y = pose.lift = pose.roll = 0;
      apply(pose);
    }
  }
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("blur", reset);
  document.documentElement.addEventListener("pointerleave", reset);
  document.addEventListener("visibilitychange", sync);
  preference.addEventListener("change", sync);
  pointer.addEventListener("change", reset);
  sync();
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("blur", reset);
    document.documentElement.removeEventListener("pointerleave", reset);
    document.removeEventListener("visibilitychange", sync);
    preference.removeEventListener("change", sync);
    pointer.removeEventListener("change", reset);
  };
}
