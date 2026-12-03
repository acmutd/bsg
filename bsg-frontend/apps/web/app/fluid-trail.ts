/** A small stable-fluids solver: advection, vorticity confinement and pressure projection.
 * The density contour drives the existing DOM color-inversion mask.
 * Method: https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu
 */
type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
type Field = { read: Target; write: Target; swap: () => void };
type Program = { value: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null> };
type Splat = { x: number; y: number; vx: number; vy: number; radius: number };

const vertex = `#version 300 es
precision highp float;
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;
const header = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec2 texel;
uniform sampler2D source;
uniform sampler2D velocity;
uniform sampler2D auxiliary;
uniform float dt;
vec4 bilinear(sampler2D field, vec2 point) {
  vec2 pixel = point / texel - .5;
  vec2 base = floor(pixel), f = fract(pixel);
  vec2 a = (base + .5) * texel;
  return mix(mix(texture(field,a), texture(field,a+vec2(texel.x,0.)),f.x),
             mix(texture(field,a+vec2(0.,texel.y)), texture(field,a+texel),f.x),f.y);
}
`;

export function createFluidTrail(viewWidth: number, viewHeight: number, resolution = 240, densityDecay = 3.2) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false, alpha: false, powerPreference: "low-power" });
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;
  const scale = resolution / Math.max(viewWidth, viewHeight);
  const width = Math.max(32, Math.round(viewWidth * scale));
  const height = Math.max(32, Math.round(viewHeight * scale));
  canvas.width = width; canvas.height = height;
  const targets: Target[] = [], programs: Program[] = [];
  const pixels = new Uint8Array(width * height * 4);
  let lost = false, disposed = false;
  const lostContext = (event: Event) => { event.preventDefault(); lost = true; };
  canvas.addEventListener("webglcontextlost", lostContext);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.viewport(0, 0, width, height);

  function target(byte = false): Target {
    const texture = gl!.createTexture()!, framebuffer = gl!.createFramebuffer()!;
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.NEAREST);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.NEAREST);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, byte ? gl!.RGBA8 : gl!.RGBA16F, width, height, 0, gl!.RGBA, byte ? gl!.UNSIGNED_BYTE : gl!.HALF_FLOAT, null);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, framebuffer);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, texture, 0);
    const value = { texture, framebuffer };
    targets.push(value);
    if (gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) !== gl!.FRAMEBUFFER_COMPLETE) throw new Error("Fluid framebuffer unavailable");
    gl!.clearColor(0, 0, 0, 0); gl!.clear(gl!.COLOR_BUFFER_BIT);
    return value;
  }
  function field(): Field {
    return { read: target(), write: target(), swap() { [this.read, this.write] = [this.write, this.read]; } };
  }
  function shader(type: number, source: string) {
    const value = gl!.createShader(type)!;
    gl!.shaderSource(value, source); gl!.compileShader(value);
    if (!gl!.getShaderParameter(value, gl!.COMPILE_STATUS)) {
      const message = gl!.getShaderInfoLog(value); gl!.deleteShader(value); throw new Error(message ?? "Fluid shader failed");
    }
    return value;
  }
  function program(body: string): Program {
    const value = gl!.createProgram()!;
    const vs = shader(gl!.VERTEX_SHADER, vertex), fs = shader(gl!.FRAGMENT_SHADER, header + body);
    gl!.attachShader(value, vs); gl!.attachShader(value, fs); gl!.linkProgram(value);
    gl!.deleteShader(vs); gl!.deleteShader(fs);
    if (!gl!.getProgramParameter(value, gl!.LINK_STATUS)) { gl!.deleteProgram(value); throw new Error("Fluid program failed"); }
    const result = { value, uniforms: new Map<string, WebGLUniformLocation | null>() };
    programs.push(result); return result;
  }
  function uniform(p: Program, name: string) {
    if (!p.uniforms.has(name)) p.uniforms.set(name, gl!.getUniformLocation(p.value, name));
    return p.uniforms.get(name)!;
  }
  function use(p: Program, dt = 0) {
    gl!.useProgram(p.value); gl!.uniform2f(uniform(p, "texel"), 1/width, 1/height); gl!.uniform1f(uniform(p, "dt"), dt);
  }
  function texture(p: Program, name: string, target: Target, unit = 0) {
    gl!.activeTexture(gl!.TEXTURE0 + unit); gl!.bindTexture(gl!.TEXTURE_2D, target.texture); gl!.uniform1i(uniform(p, name), unit);
  }
  function draw(destination: Target) { gl!.bindFramebuffer(gl!.FRAMEBUFFER, destination.framebuffer); gl!.drawArrays(gl!.TRIANGLES, 0, 3); }
  function dispose() {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener("webglcontextlost", lostContext);
    targets.forEach(t => { gl!.deleteTexture(t.texture); gl!.deleteFramebuffer(t.framebuffer); });
    programs.forEach(p => gl!.deleteProgram(p.value));
    gl!.deleteVertexArray(vao);
    gl!.getExtension("WEBGL_lose_context")?.loseContext();
  }

  try {
    const flow = field(), dye = field(), pressure = field();
    const curl = target(), divergence = target(), mask = target(true);
    const advect = program(`uniform float decay; void main() {
      vec2 back = uv - dt * texture(velocity,uv).xy * texel;
      color = bilinear(source,back) * exp(-decay * dt);
    }`);
    const splat = program(`uniform vec2 point; uniform vec3 amount; uniform float radius;
      void main() {
        vec2 p = (uv-point)/texel;
        float influence = exp(-dot(p,p)/max(radius*radius,.1));
        color = texture(source,uv) + vec4(amount * influence,0.);
        color = clamp(color,vec4(-180.),vec4(180.));
      }`);
    const curlPass = program(`void main() {
      float l=texture(velocity,uv-vec2(texel.x,0.)).y, r=texture(velocity,uv+vec2(texel.x,0.)).y;
      float b=texture(velocity,uv-vec2(0.,texel.y)).x, t=texture(velocity,uv+vec2(0.,texel.y)).x;
      color=vec4(.5*(r-l-t+b),0.,0.,0.);
    }`);
    const confine = program(`void main() {
      float l=abs(texture(auxiliary,uv-vec2(texel.x,0.)).r), r=abs(texture(auxiliary,uv+vec2(texel.x,0.)).r);
      float b=abs(texture(auxiliary,uv-vec2(0.,texel.y)).r), t=abs(texture(auxiliary,uv+vec2(0.,texel.y)).r);
      vec2 n=vec2(r-l,t-b); n/=length(n)+.0001;
      vec2 force=vec2(n.y,-n.x)*texture(auxiliary,uv).r*10.;
      color=vec4(clamp(texture(velocity,uv).xy+force*dt,vec2(-180.),vec2(180.)),0.,0.);
    }`);
    const diverge = program(`void main() {
      vec2 c=texture(velocity,uv).xy;
      float l=uv.x<texel.x ? -c.x : texture(velocity,uv-vec2(texel.x,0.)).x;
      float r=uv.x>1.-texel.x ? -c.x : texture(velocity,uv+vec2(texel.x,0.)).x;
      float b=uv.y<texel.y ? -c.y : texture(velocity,uv-vec2(0.,texel.y)).y;
      float t=uv.y>1.-texel.y ? -c.y : texture(velocity,uv+vec2(0.,texel.y)).y;
      color=vec4(.5*(r-l+t-b),0.,0.,0.);
    }`);
    const jacobi = program(`void main() {
      float l=texture(source,uv-vec2(texel.x,0.)).r, r=texture(source,uv+vec2(texel.x,0.)).r;
      float b=texture(source,uv-vec2(0.,texel.y)).r, t=texture(source,uv+vec2(0.,texel.y)).r;
      color=vec4((l+r+b+t-texture(auxiliary,uv).r)*.25,0.,0.,0.);
    }`);
    const project = program(`void main() {
      float l=texture(source,uv-vec2(texel.x,0.)).r, r=texture(source,uv+vec2(texel.x,0.)).r;
      float b=texture(source,uv-vec2(0.,texel.y)).r, t=texture(source,uv+vec2(0.,texel.y)).r;
      color=vec4(texture(velocity,uv).xy-.5*vec2(r-l,t-b),0.,0.);
    }`);
    const pack = program(`uniform float fade; void main() { color=vec4(clamp(texture(source,uv).r*.5,0.,1.)*fade,0.,0.,1.); }`);
    let pending: Splat[] = [];
    return {
      splat(x: number, y: number, vx: number, vy: number, radius: number) {
        pending.push({ x:x/viewWidth, y:1-y/viewHeight, vx:vx*width/viewWidth*.28, vy:-vy*height/viewHeight*.28, radius:radius*width/viewWidth });
        if (pending.length>16) pending.shift();
      },
      step(seconds: number, fade = 1) {
        if (disposed || lost || gl.isContextLost()) throw new Error("Fluid context lost");
        const dt=Math.min(Math.max(seconds,1/120),1/30);
        use(advect,dt); texture(advect,"source",flow.read); texture(advect,"velocity",flow.read,1); gl.uniform1f(uniform(advect,"decay"),1.7); draw(flow.write); flow.swap();
        for (const s of pending) {
          use(splat); gl.uniform2f(uniform(splat,"point"),s.x,s.y); gl.uniform1f(uniform(splat,"radius"),s.radius);
          texture(splat,"source",flow.read); gl.uniform3f(uniform(splat,"amount"),s.vx,s.vy,0); draw(flow.write); flow.swap();
          texture(splat,"source",dye.read); gl.uniform3f(uniform(splat,"amount"),1.7,0,0); draw(dye.write); dye.swap();
        }
        pending=[];
        use(curlPass); texture(curlPass,"velocity",flow.read,1); draw(curl);
        use(confine,dt); texture(confine,"velocity",flow.read,1); texture(confine,"auxiliary",curl,2); draw(flow.write); flow.swap();
        use(diverge); texture(diverge,"velocity",flow.read,1); draw(divergence);
        gl.bindFramebuffer(gl.FRAMEBUFFER,pressure.read.framebuffer); gl.clear(gl.COLOR_BUFFER_BIT);
        use(jacobi); texture(jacobi,"auxiliary",divergence,2);
        for(let i=0;i<12;i++) { texture(jacobi,"source",pressure.read); draw(pressure.write); pressure.swap(); }
        use(project); texture(project,"source",pressure.read); texture(project,"velocity",flow.read,1); draw(flow.write); flow.swap();
        use(advect,dt); texture(advect,"source",dye.read); texture(advect,"velocity",flow.read,1); gl.uniform1f(uniform(advect,"decay"),densityDecay); draw(dye.write); dye.swap();
        use(pack); gl.uniform1f(uniform(pack,"fade"),fade); texture(pack,"source",dye.read); draw(mask);
        gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return densityContour(pixels,width,height,viewWidth,viewHeight);
      },
      clear() {
        pending=[];
        targets.forEach(t=>{ gl.bindFramebuffer(gl.FRAMEBUFFER,t.framebuffer); gl.clear(gl.COLOR_BUFFER_BIT); });
      },
      dispose,
    };
  } catch { dispose(); return null; }
}

/** Marching squares with rounded contour corners; only the small density grid is read back. */
function densityContour(data: Uint8Array, width: number, height: number, viewWidth: number, viewHeight: number) {
  type Node = { x: number; y: number; links: string[] };
  const nodes=new Map<string,Node>(), threshold=22;
  const sample=(x:number,y:number)=>x<0||y<0||x>=width||y>=height ? 0 : data[(y*width+x)*4];
  function node(axis: "h"|"v",x:number,y:number) {
    const key=`${axis}${x},${y}`;
    if(!nodes.has(key)) {
      const a=sample(x,y), b=sample(x+(axis==="h"?1:0),y+(axis==="v"?1:0));
      const t=(threshold-a)/(b-a);
      nodes.set(key,{x:(x+.5+(axis==="h"?t:0))*viewWidth/width,y:viewHeight-(y+.5+(axis==="v"?t:0))*viewHeight/height,links:[]});
    }
    return key;
  }
  function link(a:string,b:string) { nodes.get(a)!.links.push(b); nodes.get(b)!.links.push(a); }
  for(let y=-1;y<height;y++) for(let x=-1;x<width;x++) {
    const a=sample(x,y)>threshold,b=sample(x+1,y)>threshold,c=sample(x+1,y+1)>threshold,d=sample(x,y+1)>threshold;
    const edges:string[]=[];
    if(a!==b) edges.push(node("h",x,y));
    if(b!==c) edges.push(node("v",x+1,y));
    if(c!==d) edges.push(node("h",x,y+1));
    if(d!==a) edges.push(node("v",x,y));
    if(edges.length===2) link(edges[0],edges[1]);
    else if(edges.length===4) { link(edges[0],edges[1]); link(edges[2],edges[3]); }
  }
  const visited=new Set<string>(), paths:string[]=[];
  const n=(value:number)=>value.toFixed(1);
  for(const [key,start] of nodes) {
    if(visited.has(key)) continue;
    const points:Node[]=[]; let current=key, previous="";
    for(let guard=0;guard<nodes.size+1;guard++) {
      if(visited.has(current)) break;
      visited.add(current); const p=nodes.get(current)!; points.push(p);
      const next=p.links.find(k=>k!==previous);
      if(!next) break;
      previous=current; current=next;
    }
    if(points.length<3) continue;
    const last=points[points.length-1];
    let path=`M${n((last.x+start.x)/2)} ${n((last.y+start.y)/2)}`;
    points.forEach((p,i)=>{ const next=points[(i+1)%points.length]; path+=`Q${n(p.x)} ${n(p.y)} ${n((p.x+next.x)/2)} ${n((p.y+next.y)/2)}`; });
    paths.push(path+"Z");
  }
  return paths.join("");
}
