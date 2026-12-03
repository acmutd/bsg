import * as THREE from "three";

type TrophyOptions = {
  host: HTMLDivElement;
  source: HTMLCanvasElement;
  silhouette: string;
  reducedMotion: boolean;
  paused: boolean;
  onContextLost: () => void;
};

/** A hollow, turned cup. The profile returns down the inside of the bowl. */
const cupProfile = [
  [0.01, -12.5], [4, -12.3], [9, -10.5], [14, -6.5],
  [18, -.5], [21, 7], [23, 15], [24.2, 23], [25, 29.5],
  [25, 30.4], [24.7, 31], [24.1, 31.2], [23.5, 30.8],
  [23.3, 29.6], [22.5, 23], [21.3, 15], [19.3, 7],
  [16.4, -.5], [12.5, -6], [7, -9.7], [.01, -10.5],
];

function lathe(profile: number[][], material: THREE.Material | THREE.Material[]) {
  const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const points = curve.getPoints(profile.length * 5).map(p => new THREE.Vector2(Math.max(.001, p.x), p.y));
  return new THREE.Mesh(new THREE.LatheGeometry(points, 128), material);
}

function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color("#33352f");
  const panels: THREE.Mesh[] = [];
  const panel = (width: number, height: number, position: number[], strength: number, color: string) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }),
    );
    mesh.position.fromArray(position);
    mesh.lookAt(0, 0, 0);
    studio.add(mesh);
    panels.push(mesh);
  };
  panel(60, 150, [-85, 45, 95], 5, "#fff8e9");
  panel(24, 130, [95, 15, 45], 3.5, "#ffffff");
  panel(110, 50, [0, 100, -45], 5, "#fff9ee");
  panel(80, 24, [-10, -65, 80], 1.3, "#e6e9dc");
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(studio, .04, .1, 500);
  pmrem.dispose();
  panels.forEach(mesh => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); });
  return target;
}

function liquidGold(texture: THREE.CanvasTexture) {
  const material = new THREE.MeshStandardMaterial({
    color: "#e8ba62", metalness: 1, roughness: .22, envMapIntensity: 1.1,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.trophyLiquid = { value: texture };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTrophyPosition;\nvarying vec3 vTrophyNormal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTrophyPosition = position;\nvTrophyNormal = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D trophyLiquid;
        varying vec3 vTrophyPosition;
        varying vec3 vTrophyNormal;
        float segmentDistance(vec2 p, vec2 a, vec2 b) {
          vec2 pa = p - a, ba = b - a;
          return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.));
        }
      `)
      .replace("#include <opaque_fragment>", `
        // Preserve the original Paper surface on the front independently of camera angle.
        vec2 liquidUV = vec2(.5 + vTrophyPosition.x / 101., .5 + (vTrophyPosition.y + 1.) / 101.);
        vec3 liquidDisplay = texture2D(trophyLiquid, liquidUV).rgb;
        vec3 liquid = pow(liquidDisplay, vec3(2.2));
        float front = smoothstep(.15, .7, normalize(vTrophyNormal).z);
        outgoingLight = mix(outgoingLight, liquid, front);
        vec2 glyphPosition = (vTrophyPosition.xy - vec2(2., 4.)) / .9;
        float glyph = min(
          min(segmentDistance(glyphPosition, vec2(-11.,20.), vec2(-3.67,13.)),
              segmentDistance(glyphPosition, vec2(-3.67,13.), vec2(-11.,6.))),
          segmentDistance(glyphPosition, vec2(1.5,6.), vec2(11.5,6.))
        );
        float edge = max(fwidth(glyph), .03);
        float ink = (1. - smoothstep(1.85 - edge, 1.85 + edge, glyph)) * step(.12, vTrophyNormal.z);
        outgoingLight = mix(outgoingLight, vec3(.0024, .003, .0019), ink);
        #include <opaque_fragment>
      `)
      .replace("#include <colorspace_fragment>", `#include <colorspace_fragment>
        // Paper already produces display colors. Preserve those instead of tone-mapping them again.
        gl_FragColor.rgb = mix(gl_FragColor.rgb, liquidDisplay, front);
        float engravingEdge = (1. - smoothstep(2.02 - edge, 2.02 + edge, glyph)) * step(.12, vTrophyNormal.z);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.91, .71, .36), max(engravingEdge - ink, 0.) * .45);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.0314, .0392, .0275), ink);
      `);
  };
  return material;
}

export function mountTrophy({ host, source, silhouette, reducedMotion, paused, onContextLost }: TrophyOptions) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const environment = studioEnvironment(renderer);
  scene.environment = environment.texture;
  const camera = new THREE.PerspectiveCamera(37, 1, .1, 1000);
  camera.position.set(0, 0, 150);
  camera.lookAt(0, 0, 0);

  // Composite the same SVG base and the same Paper effect used by the flat version.
  const surface = document.createElement("canvas");
  surface.width = surface.height = 512;
  const context = surface.getContext("2d")!;
  const outline = new Path2D(silhouette);
  const texture = new THREE.CanvasTexture(surface);
  // This custom shader samples raw display colors and manages its own conversion.
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  function updateSurface() {
    context.clearRect(0, 0, 512, 512);
    context.save();
    const scale = 512 / 101;
    context.setTransform(scale, 0, 0, scale, 10 * scale, 10 * scale + (512 - 90 * scale) / 2);
    const gradient = context.createLinearGradient(0, 0, 81, 65);
    [[0, "#9b661e"], [.25, "#f3d079"], [.5, "#d7a13b"], [.75, "#ffe394"], [1, "#b87b20"]].forEach(([stop, color]) => gradient.addColorStop(Number(stop), String(color)));
    context.fillStyle = gradient;
    context.fill(outline, "evenodd");
    context.restore();
    context.globalAlpha = .54;
    context.drawImage(source, 0, 0, 512, 512);
    context.globalAlpha = 1;
    texture.needsUpdate = true;
  }
  updateSurface();

  const gold = liquidGold(texture);
  const polishedGold = new THREE.MeshStandardMaterial({ color: "#e9bf73", metalness: 1, roughness: .19, envMapIntensity: 1.1 });
  const innerGold = new THREE.MeshStandardMaterial({ color: "#b88a39", metalness: 1, roughness: .29, envMapIntensity: .85 });
  const trophy = new THREE.Group();
  const cup = lathe(cupProfile, [gold, innerGold]);
  // The return profile is the inside of the vessel; keep it separate from the liquid face.
  const cupGeometry = cup.geometry as THREE.LatheGeometry;
  const profileSegments = cupProfile.length * 5;
  const outerIndices: number[] = [], innerIndices: number[] = [];
  const originalIndices = cupGeometry.index!;
  for (let i = 0; i < 128; i++) {
    const rowStart = i * profileSegments * 6;
    const outside = Math.round(profileSegments * 11 / (cupProfile.length - 1)) * 6;
    for (let j = 0; j < profileSegments * 6; j++) {
      (j < outside ? outerIndices : innerIndices).push(originalIndices.getX(rowStart + j));
    }
  }
  cupGeometry.setIndex([...outerIndices, ...innerIndices]);
  cupGeometry.clearGroups();
  cupGeometry.addGroup(0, outerIndices.length, 0);
  cupGeometry.addGroup(outerIndices.length, innerIndices.length, 1);
  trophy.add(cup);

  const stem = lathe([[.01,-28], [7,-28], [5,-25], [3.1,-22], [3.1,-16], [4.6,-13], [7,-12], [.01,-11.8]], polishedGold);
  const base = lathe([[.01,-32], [13,-32], [15,-31.5], [15.8,-30.3], [15.8,-28.7], [14.7,-27.5], [7,-27], [.01,-27]], polishedGold);
  trophy.add(stem, base);
  for (const side of [-1, 1]) {
    const points = [[24,22], [31,22], [36,20], [35.5,12], [32,4], [25,-2.5], [18,-6.5], [11,-7.5]];
    const curve = new THREE.CatmullRomCurve3(points.map(([x,y]) => new THREE.Vector3(side*x,y,-1)));
    const handle = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 2.5, 14, false), polishedGold);
    trophy.add(handle);
  }
  trophy.rotation.set(.4, -.16, -.075);
  trophy.position.set(0, -1, 0);
  scene.add(trophy);

  let frame = 0, disposed = false, last = 0, lastSurface = 0, lastDraw = 0;
  let targetX = 0, targetY = 0, currentX = 0, currentY = 0;
  let motionAllowed = !reducedMotion && !paused;
  let visible = !document.hidden;
  const finePointer = window.matchMedia("(pointer: fine)");
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  function schedule() { if (!disposed && visible && !frame) frame = requestAnimationFrame(render); }
  function render(now: number) {
    frame = 0;
    if (disposed || !visible) return;
    if (motionAllowed && now-lastDraw < 1000/30) { schedule(); return; }
    lastDraw = now;
    const delta = last ? Math.min((now-last)/1000, .05) : .016;
    last = now;
    const blend = 1-Math.exp(-6*delta);
    currentX += (targetX-currentX)*blend;
    currentY += (targetY-currentY)*blend;
    trophy.rotation.set(.4 + currentY*.06, -.16 + currentX*.12, -.075);
    // Match the original Paper surface's cadence while limiting GPU texture uploads.
    if (!lastSurface || (motionAllowed && now-lastSurface > 1000/30)) { updateSurface(); lastSurface = now; }
    renderer.render(scene, camera);
    if (motionAllowed || Math.abs(targetX-currentX)+Math.abs(targetY-currentY)>.001) schedule();
  }
  function resize() {
    const size = Math.max(host.clientWidth, 1);
    renderer.setSize(size, size, false);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    schedule();
  }
  function move(event: PointerEvent) {
    if (!motionAllowed || !finePointer.matches || event.pointerType !== "mouse") return;
    targetX = THREE.MathUtils.clamp(event.clientX/window.innerWidth*2-1,-1,1);
    targetY = THREE.MathUtils.clamp(event.clientY/window.innerHeight*2-1,-1,1);
    schedule();
  }
  function reset() { targetX = targetY = 0; schedule(); }
  function visibility() { visible = !document.hidden; last = 0; if (visible) schedule(); else { cancelAnimationFrame(frame); frame = 0; } }
  function motion() { motionAllowed = !preference.matches && !paused; reset(); }
  function contextLost(event: Event) { event.preventDefault(); cancelAnimationFrame(frame); frame = 0; onContextLost(); }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("blur", reset);
  document.documentElement.addEventListener("pointerleave", reset);
  document.addEventListener("visibilitychange", visibility);
  preference.addEventListener("change", motion);
  renderer.domElement.addEventListener("webglcontextlost", contextLost);
  resize();
  // One immediate render lets the component switch from its always-available fallback.
  renderer.render(scene, camera);

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("blur", reset);
    document.documentElement.removeEventListener("pointerleave", reset);
    document.removeEventListener("visibilitychange", visibility);
    preference.removeEventListener("change", motion);
    renderer.domElement.removeEventListener("webglcontextlost", contextLost);
    trophy.traverse(object => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
    [gold, polishedGold, innerGold].forEach(material => material.dispose());
    texture.dispose();
    environment.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
