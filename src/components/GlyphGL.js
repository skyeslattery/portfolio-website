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

const BG_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Same dot tile the CSS background used, repeated from the top-left corner and
// composited over the page colour so the canvas can be fully opaque.
const BG_FRAG = `#version 300 es
precision mediump float;
uniform sampler2D uTile;
uniform vec3 uBg;
uniform float uViewH;
out vec4 outColor;
void main() {
  ivec2 size = textureSize(uTile, 0);
  ivec2 p = ivec2(int(gl_FragCoord.x), int(uViewH - gl_FragCoord.y));
  vec4 dot = texelFetch(uTile, ivec2(p.x % size.x, p.y % size.y), 0);
  outColor = vec4(dot.rgb + uBg * (1.0 - dot.a), 1.0);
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
      alpha: false,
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
  let bgProg = null;
  let bgVao = null;
  let uBg = null;
  let uViewH = null;
  let tileTex = null;
  let tileSrc = null;
  let tileDirty = false;
  let bgRgb = [0, 0, 0];

  function link(vsSrc, fsSrc) {
    const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
  }

  function makeTex() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function setup() {
    prog = link(VERT, FRAG);
    bgProg = link(BG_VERT, BG_FRAG);
    if (!prog || !bgProg) return false;
    uBg = gl.getUniformLocation(bgProg, 'uBg');
    uViewH = gl.getUniformLocation(bgProg, 'uViewH');
    gl.useProgram(bgProg);
    gl.uniform1i(gl.getUniformLocation(bgProg, 'uTile'), 0);
    bgVao = gl.createVertexArray();
    tileTex = makeTex();
    tileDirty = !!tileSrc;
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

    tex = makeTex();

    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, 'uAtlas'), 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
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
    setBackground(tile, hex) {
      tileSrc = tile;
      tileDirty = true;
      const v = parseInt(hex.slice(1), 16);
      bgRgb = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    },
    draw(atlas, inst, count, slotPx) {
      if (lost) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.BLEND);
      gl.useProgram(bgProg);
      gl.bindVertexArray(bgVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tileTex);
      if (tileDirty && tileSrc) {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tileSrc);
        tileDirty = false;
      }
      gl.uniform3f(uBg, bgRgb[0], bgRgb[1], bgRgb[2]);
      gl.uniform1f(uViewH, canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (count === 0) return;
      gl.enable(gl.BLEND);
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
