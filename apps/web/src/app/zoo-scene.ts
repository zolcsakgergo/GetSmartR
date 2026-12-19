export interface Runner {
  animal: number;
  gap: number;
}
export function course(
  canvas: HTMLCanvasElement,
  read: () => { score: number; racers: Runner[]; boost: number; caught: boolean; ended: boolean },
) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let disposed = false;
  const gl = motion.matches ? null : canvas.getContext("webgl", { alpha: false, antialias: false });
  let program: WebGLProgram | null = null,
    buffer: WebGLBuffer | null = null;
  function hide() {
    cancelAnimationFrame(frame);
    canvas.hidden = true;
    for (const sprite of sprites) if (sprite) sprite.hidden = true;
  }
  function stop() {
    disposed = true;
    hide();
    motion.removeEventListener("change", change);
    for (const sprite of sprites) sprite?.remove();
    if (gl) {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    }
  }
  function change() {
    if (motion.matches) hide();
    else if (!disposed && program) frame = requestAnimationFrame(draw);
  }
  motion.addEventListener("change", change);
  canvas.addEventListener("webglcontextlost", hide);
  let center: WebGLUniformLocation | null = null,
    scale: WebGLUniformLocation | null = null,
    col: WebGLUniformLocation | null = null,
    count = 0;
  function ball(x: number, y: number, z: number, w: number, h: number, d: number, rgb: number) {
    if (!gl) return;
    gl.uniform3f(center, x, y, z);
    gl.uniform3f(scale, w, h, d);
    gl.uniform3f(col, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
  const sprites: HTMLImageElement[] = [];
  const names = ["fox", "panda", "rabbit"];
  // The same projection as the vertex shader below, so a runner stands where its box once did: the feet at world
  // height 0.05 and the sprite 1.9 units tall; its width follows from the picture's own proportions.
  function animal(i: number, a: number, x: number, z: number, t: number) {
    let img = sprites[i];
    if (!img) {
      img = new Image();
      img.alt = "";
      img.className = "sprite";
      canvas.after(img);
      sprites[i] = img;
    }
    const src = `/zoo/${names[a] ?? "fox"}.webp`;
    if (!img.src.endsWith(src)) img.src = src;
    const d = z + 6,
      high = 254 / d,
      bob = Math.abs(Math.sin(t)) * 0.075;
    img.hidden = false;
    img.style.cssText = `left:${50 + (55 * x) / d - high * 0.19}%;top:${50 - (50 * (-4.26 + bob * 2.75 + z * 0.12)) / d - high}%;width:${high * 0.38}%;z-index:${Math.round(40 - z * 10)};transform:rotate(${Math.sin(t) * 3}deg)`;
  }
  let last = 0,
    slow = 0;
  function draw(now: number) {
    const s = read();
    if (!gl || disposed || !canvas.isConnected || motion.matches || gl.isContextLost()) {
      hide();
      return;
    }
    if (last && now - last > 45) slow++;
    last = now;
    const w = Math.min(slow > 5 ? 480 : 960, Math.max(160, Math.round(canvas.clientWidth || 640)));
    if (canvas.width !== w) {
      canvas.width = w;
      canvas.height = Math.round(w * 0.4);
    }
    canvas.hidden = false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.47, 0.81, 0.97, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    ball(0, -0.59, 8, 19, 0.55, 32, 0x8bc450);
    ball(0, -0.32, 7, 3.8, 0.33, 32, 0xe4b978);
    const walk = s.score - Math.max(0, Math.min(1, (s.boost - now) / 1000));
    for (let i = 0; i < 10; i++) {
      const z = i * 2.7 + (walk % 2.7) - 2.7;
      for (const side of [-1, 1]) {
        const x = side * (3.4 + (i % 3) * 0.65);
        ball(x, 0.83, z, 0.2, 1, 0.21, 0x996c49);
        ball(x, 2.4, z, 1.25, 1.45, 1.14, i % 2 ? 0x5bb75d : 0x309c72);
      }
    }
    if (s.score < 4) {
      for (const x of [-2.7, 2.7]) ball(x, 1.5, 4 + walk, 0.2, 2, 0.19, 0xad7246);
      ball(0, 3.4, 4 + walk, 3, 0.32, 0.22, 0xed9347);
    } else {
      // Beside the trail it stays out of the rivals' lane; at the escape it stands at the trail's end, left of the
      // child's animal as in the finish picture, and far enough back that no runner is ever behind it.
      const [x, z] = s.score < 10 ? [3.2, 3 + walk * 0.6] : [-1.9, 7];
      ball(x, 1.8, z, 2.8, 2.3, 0.9, 0x8a9e85);
      ball(x, 1.4, z - 0.8, 0.9, 1.85, 0.35, 0x8de4f4);
    }
    if (s.caught) {
      ball(0, 0.52, 0, 1.3, 0.33, 0.72, 0x469a6c);
      for (const x of [-0.88, 0.88])
        for (const z of [-0.48, 0.48]) ball(x, 0.28, z, 0.28, 0.29, 0.16, 0x302438);
      ball(0, 1.95, 0.05, 1.28, 0.13, 0.69, 0xf6cb61);
      for (const x of [-1, 1]) ball(x, 1.32, 0.08, 0.055, 0.7, 0.055, 0x4b7757);
    }
    for (const sprite of sprites) if (sprite) sprite.hidden = true;
    for (const [i, v] of s.racers.entries()) {
      if (!s.caught || i === 0)
        animal(
          i,
          v.animal,
          i === 0 ? 0 : i === 1 ? -1.8 : 1.8,
          i === 0 ? 0 : Math.min(3, Math.max(-3, v.gap)) * 0.35,
          s.caught || s.ended ? 0 : now * (now < s.boost && i === 0 ? 0.017 : 0.006) + i,
        );
    }
    frame = requestAnimationFrame(draw);
  }
  async function init() {
    if (!gl) return;
    const response = await fetch("/zoo/round.mesh");
    if (!response.ok) return;
    const vertices = new Float32Array(await response.arrayBuffer());
    if (disposed) return;
    const p = gl.createProgram();
    if (!p) return;
    program = p;
    const vs = `attribute vec3 v;uniform vec3 c,s;varying float light;void main(){vec3 a=c+s*v;float d=a.z+6.;gl_Position=vec4(a.x*1.1,(a.y-1.6)*2.75+a.z*.12,d-.5,d);light=.75+.25*dot(normalize(v),normalize(vec3(-.4,.8,-.4)));}`;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [
        gl.FRAGMENT_SHADER,
        "precision mediump float;uniform vec3 color;varying float light;void main(){gl_FragColor=vec4(color*light,1.);}",
      ],
    ] as const) {
      const sh = gl.createShader(type);
      if (!sh) return;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(p, sh);
      gl.deleteShader(sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return;
    gl.useProgram(p);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const v = gl.getAttribLocation(p, "v");
    gl.enableVertexAttribArray(v);
    gl.vertexAttribPointer(v, 3, gl.FLOAT, false, 0, 0);
    center = gl.getUniformLocation(p, "c");
    scale = gl.getUniformLocation(p, "s");
    col = gl.getUniformLocation(p, "color");
    gl.enable(gl.DEPTH_TEST);
    count = vertices.length / 3;
    frame = requestAnimationFrame(draw);
  }
  void init().catch(hide);
  return stop;
}
