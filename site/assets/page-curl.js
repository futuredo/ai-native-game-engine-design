const VERT = `
attribute vec3 aPosition;
attribute vec2 aUV;
attribute vec3 aNormal;
attribute float aSide;
attribute float aCurl;
uniform vec2 uResolution;
uniform float uPerspective;
varying vec2 vUV;
varying vec3 vNormal;
varying float vSide;
varying float vCurl;

void main() {
  vUV = aUV;
  vNormal = aNormal;
  vSide = aSide;
  vCurl = aCurl;
  float persp = 1.0 + aPosition.z * uPerspective;
  vec2 clip = vec2(
    (aPosition.x / uResolution.x) * 2.0 - 1.0,
    1.0 - (aPosition.y / uResolution.y) * 2.0
  ) * persp;
  gl_Position = vec4(clip, -aPosition.z * 0.0012, 1.0);
}
`;

const FRAG = `
precision mediump float;
uniform sampler2D uFront;
uniform sampler2D uBack;
uniform float uHasBack;
uniform vec3 uLight;
uniform vec3 uPaper;
varying vec2 vUV;
varying vec3 vNormal;
varying float vSide;
varying float vCurl;

void main() {
  vec4 front = texture2D(uFront, vUV);
  vec4 reversePrint = texture2D(uFront, vec2(1.0 - vUV.x, vUV.y));
  vec4 sheetBack = texture2D(uBack, vec2(1.0 - vUV.x, vUV.y));
  vec3 paper = mix(uPaper, reversePrint.rgb, 0.16);
  vec3 verso = mix(sheetBack.rgb, uPaper, 0.06);
  vec3 albedo = vSide > 0.5 ? mix(paper, verso, uHasBack) : front.rgb;
  vec3 normal = normalize(vNormal);
  if (vSide > 0.5) normal = -normal;
  float lambert = 0.78 + 0.22 * max(dot(normal, normalize(uLight)), 0.0);
  float valley = 1.0 - 0.1 * pow(clamp(vCurl, 0.0, 1.0), 1.35);
  float ridge = pow(max(dot(normal, normalize(uLight)), 0.0), 36.0) * 0.05 * vCurl;
  float spine = 1.0 - 0.08 * (1.0 - smoothstep(0.0, 0.05, vUV.x));
  vec3 color = albedo * lambert * valley * spine + vec3(ridge);
  gl_FragColor = vec4(color, 1.0);
}
`;

const SHADOW_VERT = `
attribute vec2 aPosition;
attribute float aAlpha;
uniform vec2 uResolution;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec2 clip = vec2(
    (aPosition.x / uResolution.x) * 2.0 - 1.0,
    1.0 - (aPosition.y / uResolution.y) * 2.0
  );
  gl_Position = vec4(clip, 0.2, 1.0);
}
`;

const SHADOW_FRAG = `
precision mediump float;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(0.07, 0.04, 0.02, vAlpha);
}
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "shader compile failed");
  }
  return shader;
}

function program(gl, vert, frag) {
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) || "program link failed");
  }
  return prog;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function cornerPoint(corner, width, height) {
  switch (corner) {
    case "tr": return { x: width, y: 0 };
    case "tl": return { x: 0, y: 0 };
    case "bl": return { x: 0, y: height };
    default: return { x: width, y: height };
  }
}

export function createPageCurl(canvas) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: false,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  if (!gl) return null;

  const meshProg = program(gl, VERT, FRAG);
  const shadowProg = program(gl, SHADOW_VERT, SHADOW_FRAG);
  const mesh = {
    aPosition: gl.getAttribLocation(meshProg, "aPosition"),
    aUV: gl.getAttribLocation(meshProg, "aUV"),
    aNormal: gl.getAttribLocation(meshProg, "aNormal"),
    aSide: gl.getAttribLocation(meshProg, "aSide"),
    aCurl: gl.getAttribLocation(meshProg, "aCurl"),
    uResolution: gl.getUniformLocation(meshProg, "uResolution"),
    uPerspective: gl.getUniformLocation(meshProg, "uPerspective"),
    uFront: gl.getUniformLocation(meshProg, "uFront"),
    uBack: gl.getUniformLocation(meshProg, "uBack"),
    uHasBack: gl.getUniformLocation(meshProg, "uHasBack"),
    uLight: gl.getUniformLocation(meshProg, "uLight"),
    uPaper: gl.getUniformLocation(meshProg, "uPaper"),
  };
  const shadow = {
    aPosition: gl.getAttribLocation(shadowProg, "aPosition"),
    aAlpha: gl.getAttribLocation(shadowProg, "aAlpha"),
    uResolution: gl.getUniformLocation(shadowProg, "uResolution"),
  };

  function setupTexture(texture) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([241, 230, 209, 255]));
    return texture;
  }
  const texture = setupTexture(gl.createTexture());
  const textureBack = setupTexture(gl.createTexture());
  let hasBack = false;

  let width = 1;
  let height = 1;
  let cols = 64;
  let rows = 80;
  let rest = new Float32Array(0);
  let live = new Float32Array(0);
  let index = new Uint16Array(0);
  let buffer = gl.createBuffer();
  let indexBuffer = gl.createBuffer();
  let shadowBuffer = gl.createBuffer();
  let shadowCount = 0;
  let direction = 1;
  let corner = "br";
  let origin = { x: 1, y: 1 };
  let touch = { x: 1, y: 1 };
  let dead = false;

  function rebuild(nextWidth, nextHeight) {
    width = Math.max(2, nextWidth);
    height = Math.max(2, nextHeight);
    const mobile = Math.min(width, height) < 520;
    cols = mobile ? 48 : 80;
    rows = mobile ? 64 : 104;
    rest = new Float32Array((cols + 1) * (rows + 1) * 2);
    live = new Float32Array((cols + 1) * (rows + 1) * 10);
    const cells = cols * rows * 6;
    index = new Uint16Array(cells);
    let w = 0;
    for (let row = 0; row <= rows; row += 1) {
      for (let col = 0; col <= cols; col += 1) {
        rest[w] = (col / cols) * width;
        rest[w + 1] = (row / rows) * height;
        w += 2;
      }
    }
    let i = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const a = row * (cols + 1) + col;
        const b = a + 1;
        const c = a + (cols + 1);
        const d = c + 1;
        index[i] = a; index[i + 1] = c; index[i + 2] = b;
        index[i + 3] = b; index[i + 4] = c; index[i + 5] = d;
        i += 6;
      }
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  }

  function setOrigin() {
    origin = cornerPoint(corner, width, height);
  }

  function constrain(point) {
    const minPull = Math.max(width, height) * 0.045;
    let x = clamp(point.x, -width * 0.28, width * 1.06);
    let y = clamp(point.y, -height * 0.12, height * 1.16);
    let dx = x - origin.x;
    let dy = y - origin.y;
    let dist = Math.hypot(dx, dy);
    if (dist < minPull) {
      const scale = minPull / Math.max(dist, 0.0001);
      x = origin.x + dx * scale;
      y = origin.y + dy * scale;
      dx = x - origin.x;
      dy = y - origin.y;
      dist = minPull;
    }
    const maxPull = Math.hypot(width, height) * 1.05;
    if (dist > maxPull) {
      const scale = maxPull / dist;
      x = origin.x + dx * scale;
      y = origin.y + dy * scale;
    }
    return { x, y };
  }

  function deform() {
    const midX = (touch.x + origin.x) * 0.5;
    const midY = (touch.y + origin.y) * 0.5;
    let nx = origin.x - touch.x;
    let ny = origin.y - touch.y;
    const nLen = Math.hypot(nx, ny) || 1;
    nx /= nLen;
    ny /= nLen;
    const pull = Math.hypot(touch.x - origin.x, touch.y - origin.y);
    const tightness = clamp(pull / (width * 1.05), 0, 1);
    const baseR = mix(Math.min(width, height) * 0.32, Math.min(width, height) * 0.12, tightness * tightness);
    const alongX = -ny;
    const alongY = nx;

    const count = (cols + 1) * (rows + 1);
    for (let i = 0; i < count; i += 1) {
      const px = rest[i * 2];
      const py = rest[i * 2 + 1];
      const d = (px - midX) * nx + (py - midY) * ny;
      const along = (px - midX) * alongX + (py - midY) * alongY;
      const radius = baseR * (1 + 0.18 * Math.abs(along) / (width + height));
      const u = px / width;
      const v = py / height;
      let x = px;
      let y = py;
      let z = 0;
      let side = 0;
      let curl = 0;
      let ngx = 0;
      let ngy = 0;
      let ngz = 1;

      if (d > 0) {
        const angle = d / radius;
        if (angle <= Math.PI) {
          const mapped = radius * Math.sin(angle);
          z = radius * (1 - Math.cos(angle));
          x = px + nx * (mapped - d);
          y = py + ny * (mapped - d);
          const soften = Math.sin(angle) * Math.sin((along / Math.max(height, 1)) * Math.PI);
          z += 0.008 * radius * soften;
          side = angle > Math.PI * 0.5 ? 1 : 0;
          curl = Math.sin(Math.min(angle, Math.PI)) * 0.85;
          ngx = -nx * Math.sin(angle);
          ngy = -ny * Math.sin(angle);
          ngz = Math.cos(angle);
        } else {
          const over = d - Math.PI * radius;
          const mapped = -over;
          const settle = Math.min(1, over / (radius * 0.85));
          x = px + nx * (mapped - d);
          y = py + ny * (mapped - d);
          z = mix(radius * 0.22, 2.2, settle);
          side = 1;
          curl = mix(0.18, 0.04, settle);
          ngx = nx * 0.08;
          ngy = ny * 0.08;
          ngz = 0.99;
        }
      }

      const o = i * 10;
      live[o] = x;
      live[o + 1] = y;
      live[o + 2] = z;
      live[o + 3] = u;
      live[o + 4] = v;
      live[o + 5] = ngx;
      live[o + 6] = ngy;
      live[o + 7] = ngz;
      live[o + 8] = side;
      live[o + 9] = curl;
    }

    buildShadow(midX, midY, nx, ny, pull);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, live, gl.DYNAMIC_DRAW);
  }

  function buildShadow(midX, midY, nx, ny, pull) {
    const hits = foldHits(midX, midY, nx, ny);
    if (hits.length < 2) {
      shadowCount = 0;
      return;
    }
    const a = hits[0];
    const b = hits[1];
    const span = mix(width * 0.018, width * 0.05, clamp(pull / width, 0, 1));
    const sx = nx * span;
    const sy = ny * span;
    const data = new Float32Array([
      a.x, a.y, 0.2,
      b.x, b.y, 0.2,
      a.x + sx, a.y + sy, 0,
      b.x, b.y, 0.2,
      a.x + sx, a.y + sy, 0,
      b.x + sx, b.y + sy, 0,
    ]);
    shadowCount = 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  function foldHits(midX, midY, nx, ny) {
    const c = midX * nx + midY * ny;
    const raw = [];
    const add = (x, y) => {
      if (x >= -1 && x <= width + 1 && y >= -1 && y <= height + 1) raw.push({ x, y });
    };
    if (Math.abs(nx) > 1e-5) {
      add(c / nx, 0);
      add((c - ny * height) / nx, height);
    }
    if (Math.abs(ny) > 1e-5) {
      add(0, c / ny);
      add(width, (c - nx * width) / ny);
    }
    const unique = [];
    raw.forEach((point) => {
      if (!unique.some((other) => Math.hypot(other.x - point.x, other.y - point.y) < 1.5)) {
        unique.push({
          x: clamp(point.x, 0, width),
          y: clamp(point.y, 0, height),
        });
      }
    });
    return unique.slice(0, 2);
  }

  function bindMesh() {
    const stride = 40;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(mesh.aPosition);
    gl.vertexAttribPointer(mesh.aPosition, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(mesh.aUV);
    gl.vertexAttribPointer(mesh.aUV, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(mesh.aNormal);
    gl.vertexAttribPointer(mesh.aNormal, 3, gl.FLOAT, false, stride, 20);
    gl.enableVertexAttribArray(mesh.aSide);
    gl.vertexAttribPointer(mesh.aSide, 1, gl.FLOAT, false, stride, 32);
    gl.enableVertexAttribArray(mesh.aCurl);
    gl.vertexAttribPointer(mesh.aCurl, 1, gl.FLOAT, false, stride, 36);
  }

  function render() {
    if (dead) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);

    if (shadowCount) {
      gl.useProgram(shadowProg);
      gl.uniform2f(shadow.uResolution, width, height);
      gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuffer);
      gl.enableVertexAttribArray(shadow.aPosition);
      gl.vertexAttribPointer(shadow.aPosition, 2, gl.FLOAT, false, 12, 0);
      gl.enableVertexAttribArray(shadow.aAlpha);
      gl.vertexAttribPointer(shadow.aAlpha, 1, gl.FLOAT, false, 12, 8);
      gl.drawArrays(gl.TRIANGLES, 0, shadowCount);
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(meshProg);
    gl.uniform2f(mesh.uResolution, width, height);
    gl.uniform1f(mesh.uPerspective, 0.00085);
    gl.uniform1i(mesh.uFront, 0);
    gl.uniform1i(mesh.uBack, 1);
    gl.uniform1f(mesh.uHasBack, hasBack ? 1 : 0);
    gl.uniform3f(mesh.uLight, 0.28, -0.42, 0.86);
    gl.uniform3f(mesh.uPaper, 0.945, 0.905, 0.82);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, textureBack);
    bindMesh();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
  }

  function mix(a, b, t) {
    return a + (b - a) * t;
  }

  return {
    ready: true,
    resize(cssWidth, cssHeight) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const nextW = Math.max(2, Math.round(cssWidth));
      const nextH = Math.max(2, Math.round(cssHeight));
      canvas.width = Math.round(nextW * dpr);
      canvas.height = Math.round(nextH * dpr);
      canvas.style.width = `${nextW}px`;
      canvas.style.height = `${nextH}px`;
      if (nextW !== width || nextH !== height) rebuild(nextW, nextH);
      setOrigin();
    },
    setTextures(frontCanvas, backCanvas) {
      if (!frontCanvas) return;
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frontCanvas);
      hasBack = Boolean(backCanvas);
      gl.bindTexture(gl.TEXTURE_2D, textureBack);
      if (backCanvas) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, backCanvas);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([241, 230, 209, 255]));
      }
    },
    setCorner(nextCorner, nextDirection) {
      corner = nextCorner;
      direction = nextDirection;
      setOrigin();
      touch = { x: origin.x, y: origin.y };
    },
    originPoint() {
      return { x: origin.x, y: origin.y };
    },
    startPoint() {
      const insetX = direction > 0 ? -18 : 18;
      const insetY = corner.startsWith("t") ? 16 : -16;
      return constrain({ x: origin.x + insetX, y: origin.y + insetY });
    },
    finishPoint() {
      if (direction > 0) {
        return { x: -width * 0.2, y: corner.startsWith("t") ? height * 0.18 : height * 0.22 };
      }
      return { x: width * 1.2, y: corner.startsWith("t") ? height * 0.18 : height * 0.22 };
    },
    setTouch(x, y) {
      touch = constrain({ x, y });
      deform();
    },
    progress() {
      if (direction > 0) return clamp((origin.x - touch.x) / width, 0, 1);
      return clamp((touch.x - origin.x) / width, 0, 1);
    },
    render,
    animateTo(x, y, duration, valid = () => true) {
      const from = { ...touch };
      const to = constrain({ x, y });
      const outward = corner.startsWith("t") ? -1 : 1;
      const ctrl = {
        x: from.x * 0.62 + to.x * 0.38,
        y: clamp(from.y + outward * height * 0.1, -height * 0.08, height * 1.12),
      };
      return new Promise((resolve) => {
        const started = performance.now();
        const step = (now) => {
          if (dead || !valid()) {
            resolve();
            return;
          }
          const t = clamp((now - started) / duration, 0, 1);
          const e = 1 - (1 - t) ** 2.6;
          const u = 1 - e;
          touch = {
            x: u * u * from.x + 2 * u * e * ctrl.x + e * e * to.x,
            y: u * u * from.y + 2 * u * e * ctrl.y + e * e * to.y,
          };
          deform();
          render();
          if (t < 1) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
    },
    destroy() {
      dead = true;
    },
  };
}
