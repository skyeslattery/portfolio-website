// Draws every visible glyph as one instanced quad per cell in a single WebGL2
// call. Glyphs are copied 1:1 from the same atlas the 2D path uses, so the
// output is pixel-identical while skipping thousands of per-glyph drawImage
// calls and the full-viewport 2D canvas raster/upload behind them.

const VERT = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aInst;
uniform vec2 uView;
uniform float uSlot;
out vec2 vSrc;
void main() {
  vec2 off = aCorner * uSlot;
  vec2 dst = aInst.xy + off;
  vSrc = aInst.zw + off;
  gl_Position = vec4(dst.x / uView.x * 2.0 - 1.0, 1.0 - dst.y / uView.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision mediump float;
uniform sampler2D uAtlas;
in vec2 vSrc;
out vec4 outColor;
void main() {
  outColor = texelFetch(uAtlas, ivec2(floor(vSrc)), 0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function createGlyphRenderer(canvas) {
  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power'
    });
  } catch (err) {
    gl = null;
  }
  if (!gl) return null;

  let prog = null;
  let uView = null;
  let uSlot = null;
  let instBuf = null;
  let tex = null;
  let vao = null;
  let instCap = 0;
  let lost = false;
  let atlasDirty = true;

  function setup() {
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    uView = gl.getUniformLocation(prog, 'uView');
    uSlot = gl.getUniformLocation(prog, 'uSlot');

    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    instBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(1, 1);
    instCap = 0;

    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'uAtlas'), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    atlasDirty = true;
    return true;
  }

  if (!setup()) return null;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = !setup();
  });

  return {
    markAtlasDirty() {
      atlasDirty = true;
    },
    draw(atlas, inst, count, slotPx) {
      if (lost) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (count === 0) return;
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (atlasDirty) {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
        atlasDirty = false;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      const bytes = count * 16;
      if (bytes > instCap) {
        instCap = Math.max(bytes, instCap * 2);
        gl.bufferData(gl.ARRAY_BUFFER, instCap, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, count * 4);
      gl.uniform2f(uView, canvas.width, canvas.height);
      gl.uniform1f(uSlot, slotPx);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    }
  };
}
