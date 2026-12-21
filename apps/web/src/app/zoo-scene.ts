/** The transparent 3D foreground moves over a still trail. CSS uses the same still poses if WebGL is lost. */
export function course(canvas: HTMLCanvasElement, speed: () => number | null) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let disposed = false;
  const gl = motion.matches ? null : canvas.getContext("webgl", { antialias: false });
  let program: WebGLProgram | null = null,
    buffer: WebGLBuffer | null = null;
  function hide() {
    cancelAnimationFrame(frame);
    canvas.hidden = true;
  }
  function stop() {
    disposed = true;
    hide();
    motion.removeEventListener("change", change);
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
  let last = 0,
    distance = 0,
    slow = 0;
  function draw(now: number) {
    if (!gl || disposed || motion.matches || gl.isContextLost()) return;
    const pace = speed();
    if (pace === null) {
      canvas.hidden = false;
      return;
    }
    frame = requestAnimationFrame(draw);
    const elapsed = Math.min(now - last, 80);
    last = now;
    if (!canvas.isConnected || (!pace && !canvas.hidden)) return;
    if (elapsed > 45) slow++;
    distance += (elapsed * pace) / 520;
    const width = slow > 5 ? 480 : 960;
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round(width * 0.442);
      gl.viewport(0, 0, width, canvas.height);
    }
    canvas.hidden = false;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // Points at z = 0 use fractions of the picture. The rails and lane lines converge 31% down it.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        const z = ((i + distance) % 10) - 0.55;
        ball(side * 0.219, 0, z, 0.007, 0.001, 0.21, 0xfff6b8);
        if (z < 0.55) continue;
        const x = side * 0.87;
        ball(x, 0.19, z, 0.022, 0.2, 0.036, 0xf18a40);
        ball(x, 0.38, z, 0.024, 0.024, 0.045, 0xffdf6c);
        ball(x, 0.04, z, 0.065, 0.095, 0.1, 0x9de537);
      }
    }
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
    const vs = `attribute vec3 v;uniform vec3 c,s;varying float light;void main(){vec3 a=c+s*v;float d=1.+a.z;gl_Position=vec4(a.x*2.,.38*d-1.4+a.y*2.,d-.25,d);light=.87+.13*dot(normalize(v),normalize(vec3(-.4,.8,-.4)));}`;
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
    change();
  }
  void init().catch(hide);
  return stop;
}
