// ImprintSites 3D hero scenes (owner, 28 Nov 2026): real-time 3D for personal-site templates.
// Our own code on top of three.js (MIT, bundled by scripts/build-scenes.mjs into public/vendor/scenes3d.js).
//
// Every scene is procedural (no downloaded models) and takes its colours from the site's theme variables.
// Rules: start only when the hero is on screen, pause when it is not, keep phones light, honour
// prefers-reduced-motion with a single still frame, and keep the poster image if WebGL is unavailable.

import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color,
  CubicBezierCurve3, CylinderGeometry, DirectionalLight, DoubleSide, ExtrudeGeometry, Fog, Group, IcosahedronGeometry, InstancedMesh, MathUtils, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NormalBlending, Object3D, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Points,
  PointsMaterial, RepeatWrapping, RingGeometry, Scene, ShaderMaterial, ShadowMaterial, Shape, SphereGeometry, SRGBColorSpace, TextureLoader,
  TorusGeometry, TorusKnotGeometry, TubeGeometry, Vector2, Vector3, Vector4, VSMShadowMap, WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// Reduced motion is followed live: switching it on mid-visit stops every scene, switching it off restarts them.
const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
let reduceMotion = motionQuery.matches;
const scenesRunning = [];
// A gallery card is a 1280px page scaled down, so its own width says nothing about the device: the screen does.
const phone = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) <= 820;
const small = phone || matchMedia("(max-width: 700px)").matches || (navigator.hardwareConcurrency || 8) <= 4;
/** A live gallery-card thumbnail (`?live=1`): drawn small, so keep the resolution low and skip shadows. */
const thumb = new URLSearchParams(location.search).get("live") === "1";
/** Lighter shapes: phones, modest computers and every gallery card. */
const lite = small || thumb;
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

/** Read a theme colour (CSS custom property) from the hero element. */
function themeColor(el, name, fallback) {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  try { return new Color(v || fallback); } catch { return new Color(fallback); }
}

/** Cheap smooth noise for the shaders: a few layered sines. */
const WAVE = "float wave(vec3 q, float t){ return sin(q.x * 1.7 + t) * 0.5 + sin(q.y * 2.3 + t * 1.3) * 0.3 + sin(q.z * 1.9 - t * 0.8) * 0.4 + sin((q.x + q.y + q.z) * 1.1 + t * 0.6) * 0.25; }";

/** Normals for a ball whose surface is pushed in and out along its radius. */
const BALL_NORMAL = `vec3 bendNormal(vec3 p){
  vec3 n = normalize(p), a = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), b = cross(n, a);
  float r = length(p); vec3 o = bend(p);
  return normalize(cross(bend(normalize(n + a * 0.02) * r) - o, bend(normalize(n + b * 0.02) * r) - o));
}`;

/**
 * Moves a shape's points on the graphics chip instead of recalculating them all in JavaScript every frame,
 * which is what keeps these scenes smooth on phones. `glsl` defines `vec3 bend(vec3 p)` (and `bendNormal`
 * when the material is lit smoothly); it can use the time `uT` and the pointer `uM`.
 */
function bendOnGpu(mesh, glsl, paint) {
  const u = { uT: { value: 0 }, uM: { value: new Vector2() } };
  const lit = glsl.includes("bendNormal(");
  mesh.frustumCulled = false; // the real outline is only known to the graphics chip
  mesh.material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = `uniform float uT; uniform vec2 uM;\n${glsl}\n${sh.vertexShader}`.replace("#include <begin_vertex>", "vec3 transformed = bend(position);");
    if (paint) {
      sh.vertexShader = `varying vec3 vAt;\n${sh.vertexShader}`.replace("#include <project_vertex>", "vAt = transformed;\n#include <project_vertex>");
      sh.fragmentShader = `varying vec3 vAt; uniform float uT;\n${paint}\n${sh.fragmentShader}`.replace("#include <color_fragment>", "diffuseColor.rgb = paint(vAt);");
    }
    if (lit) sh.vertexShader = sh.vertexShader.replace("#include <beginnormal_vertex>", "vec3 objectNormal = bendNormal(position);");
  };
  mesh.material.customProgramCacheKey = () => glsl + (paint || "");
  return (t, p) => { u.uT.value = t; u.uM.value.copy(p); };
}

/**
 * A photographer's studio for shiny things to reflect: one large soft light overhead, a tall one at each side,
 * the left one tinted with the brand's accent. Big soft reflections are what make an object look expensive.
 */
function studio(renderer, scene, c) {
  const room = new Scene(), dark = c.bg.r * 0.3 + c.bg.g * 0.6 + c.bg.b * 0.1 < 0.2;
  const shell = new Mesh(new SphereGeometry(20, 32, 16), new ShaderMaterial({ side: BackSide, uniforms: { lo: { value: new Color(dark ? 0x101216 : 0x8d8a86) }, hi: { value: new Color(dark ? 0x9aa0aa : 0xf4f3f1) } }, vertexShader: "varying float y; void main(){ y = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "uniform vec3 lo, hi; varying float y; void main(){ gl_FragColor = vec4(mix(lo, hi, smoothstep(-0.7, 0.8, y)), 1.0); }" }));
  room.add(shell);
  const box = (w, h, x, y, z, col, power) => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(col).multiplyScalar(power), side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  const tint = c.accent.clone().lerp(new Color(0xffffff), 0.35);
  box(12, 8, 0, 11, 3, 0xffffff, 5); box(4, 13, -11, 1, 5, tint, dark ? 5 : 3); box(3, 13, 11, 2, 4, 0xffffff, 5); box(9, 1.2, 0, -8, 9, 0xffffff, 1.6); box(5, 2.2, -5, -3, 11, 0xffffff, 1.1); box(2.2, 7, 6, 4, 10, 0xffffff, 1.6);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room, 0.035).texture;
  pmrem.dispose();
  const key = new DirectionalLight(0xffffff, 0.9); key.position.set(3, 5, 5); scene.add(key);
}

/** A repeatable 0..1 pseudo-random number, so scenes look the same on every visit. */
const rand = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

/**
 * Materials that show the site's own photos. Each photo is downloaded once and shared;
 * until it arrives the material shows the theme's surface colour.
 */
function photoMaterials(ctx, count, lit = false) {
  const loader = new TextureLoader();
  const waiting = ctx.images.map((url) => {
    const mats = [];
    loader.load(url, (tex) => { tex.colorSpace = SRGBColorSpace; for (const m of mats) { m.map = tex; m.color.set(0xffffff); m.needsUpdate = true; } ctx.invalidate(); });
    return mats;
  });
  const out = [];
  for (let i = 0; i < count; i++) {
    const m = lit ? new MeshStandardMaterial({ color: ctx.c.surface, roughness: 0.85, side: DoubleSide }) : new MeshBasicMaterial({ color: ctx.c.surface, side: DoubleSide, toneMapped: false });
    if (waiting.length) waiting[i % waiting.length].push(m);
    out.push(m);
  }
  return out;
}

/** A colour as shader code. */
const glCol = (c) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;

/**
 * Photo cards: each photo is cropped to fill its card (never stretched), with rounded corners, a dimmed back,
 * and a fade into the page with distance. `mirror` draws the card's faint reflection in the floor instead.
 */
function photoCards(ctx, count, w, h, { corner = 0.07, arch = 0, near = 4, far = 11 } = {}) {
  const loader = new TextureLoader(), shared = ctx.images.map((url) => {
    const u = { map: { value: null }, size: { value: new Vector2(3, 2) }, has: { value: 0 } };
    loader.load(url, (tex) => { tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8; u.map.value = tex; u.size.value.set(tex.image.width, tex.image.height); u.has.value = 1; ctx.invalidate(); });
    return u;
  });
  const make = (i, mirror) => new ShaderMaterial({
    side: DoubleSide, transparent: true,
    uniforms: { ...(shared.length ? shared[i % shared.length] : { map: { value: null }, size: { value: new Vector2(3, 2) }, has: { value: 0 } }), bg: { value: ctx.c.bg }, blank: { value: ctx.c.surface }, box: { value: new Vector2(w, h) }, k: { value: new Vector4(corner, arch, near, far) }, mirror: { value: mirror ? 1 : 0 } },
    vertexShader: "varying vec2 vUv; varying float vZ; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vZ = -p.z; gl_Position = projectionMatrix * p; }",
    fragmentShader: `uniform sampler2D map; uniform vec2 size, box; uniform float has, mirror; uniform vec3 bg, blank; uniform vec4 k; varying vec2 vUv; varying float vZ;
      void main(){
        vec2 q = (vUv - 0.5) * box, at = vUv; float a = box.x / box.y, b = size.x / size.y;
        vec2 fit = a > b ? vec2(1.0, b / a) : vec2(a / b, 1.0);
        if (!gl_FrontFacing) at.x = 1.0 - at.x;
        vec3 col = mix(blank, texture2D(map, (at - 0.5) * fit + 0.5).rgb, has);
        float rad = q.y > 0.0 ? max(k.x, k.y) : k.x;
        vec2 e = abs(q) - box * 0.5 + rad; float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - rad, soft = fwidth(d);
        float alpha = 1.0 - smoothstep(-soft, soft * 0.5, d);
        col += 0.10 * smoothstep(0.012, 0.0, abs(d + 0.008)); // light catching the edge of the print
        if (!gl_FrontFacing) col *= 0.32;
        col = mix(col, bg, smoothstep(k.z, k.w, vZ));
        if (mirror > 0.5) alpha *= 0.26 * smoothstep(0.55, 0.0, vUv.y);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
  });
  // Cards showing the same photo share one material, so a scene of forty cards costs little more than eight.
  const kept = new Map(), pick = (i, mirror) => { const key = `${shared.length ? i % shared.length : 0}${mirror}`; if (!kept.has(key)) kept.set(key, make(i, mirror)); return kept.get(key); };
  return Array.from({ length: count }, (_, i) => ({ face: pick(i, false), mirror: () => pick(i, true) }));
}

/** A card bent to follow a ring of radius R, standing in its place on the ring. */
function curvedCard(w, h, R) {
  const geo = new PlaneGeometry(w, h, 14, 1), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = p.getX(i) / R; p.setX(i, Math.sin(a) * R); p.setZ(i, Math.cos(a) * R); }
  geo.computeBoundingSphere(); return geo;
}

/** Points drawn as soft round lights, placed by `glsl`: vec3 place(vec3 a, out vec3 col, out float size). */
function lightPoints(ctx, data, glsl) {
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(data, 3));
  const dark = ctx.c.bg.r * 0.3 + ctx.c.bg.g * 0.6 + ctx.c.bg.b * 0.1 < 0.2;
  const mat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: dark ? AdditiveBlending : NormalBlending,
    uniforms: { t: { value: 0 }, m: { value: new Vector2() }, px: { value: 800 } },
    vertexShader: `uniform float t, px; uniform vec2 m; varying vec3 vC; varying float vA; ${glsl}
      void main(){ vec3 col; float size; vec4 p = modelViewMatrix * vec4(place(position, col, size), 1.0); gl_Position = projectionMatrix * p; float s = size * px / max(-p.z, 0.1); gl_PointSize = max(s, 1.4); vA = min(1.0, s / 1.4); vC = col; }`,
    fragmentShader: "varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.25, d) * vA; gl_FragColor = vec4(vC, a); \n#include <colorspace_fragment>\n }",
  });
  const pts = new Points(geo, mat); pts.frustumCulled = false;
  return { pts, update(t, p) { mat.uniforms.t.value = t; mat.uniforms.m.value.copy(p); }, resize(w, h, ratio) { mat.uniforms.px.value = h * ratio; } };
}

/** One of the site's photos for a full-picture scene; `ready` runs once it can be drawn. */
function photo(ctx, i, ready) {
  const u = { value: null }, size = new Vector2(3, 2), has = { value: 0 };
  if (ctx.images[i]) new TextureLoader().load(ctx.images[i], (tex) => { tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4; u.value = tex; size.set(tex.image.width, tex.image.height); has.value = 1; ready?.(tex); ctx.invalidate(); });
  return { map: u, size: { value: size }, has };
}

/** A picture that always fills the whole stage, whatever its shape; the shader does the depth. */
function fullStage(uniforms, fragment) {
  const mat = new ShaderMaterial({
    uniforms: { t: { value: 0 }, m: { value: new Vector2() }, scroll: { value: 0 }, stage: { value: new Vector2(1, 1) }, ...uniforms },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }",
    fragmentShader: `precision highp float; uniform float t, scroll; uniform vec2 m, stage; varying vec2 vUv; ${NOISE} ${COVER} ${fragment}`,
    depthTest: false, depthWrite: false,
  });
  const mesh = new Mesh(new PlaneGeometry(1, 1), mat); mesh.frustumCulled = false;
  return { mesh, update(t, p, scroll) { mat.uniforms.t.value = t; mat.uniforms.m.value.copy(p); mat.uniforms.scroll.value = scroll; }, resize(w, h) { mat.uniforms.stage.value.set(w, h); } };
}
const NOISE = "float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); } float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }";
// `background-size: cover` for a shader, with a little spare around the edge so the picture can move.
const COVER = "vec2 cover(vec2 uv, vec2 size, float zoom){ float a = stage.x / stage.y, b = size.x / size.y; vec2 k = a > b ? vec2(1.0, b / a) : vec2(a / b, 1.0); return (uv - 0.5) * k / zoom + 0.5; }";

/** Map the pointer to a world x across a side-by-side stage (the right ~58% of the window on desktop). */
const stageX = (p, half) => ((p.x + 0.16) / 1.16 * 2 - 1) * half;

const latLon = (lat, lon, r) => {
  const phi = (90 - lat) * Math.PI / 180, th = (lon + 180) * Math.PI / 180;
  return new Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
};

// ── Scenes. Each returns { root, update(t, pointer, scroll) } and may adjust the camera. ──
// Optional fields: cam {z, y}, lookY, shiftX (move right on wide screens), fog [near, far].

const SCENES = {
  /** A soft, slowly breathing orb in satin, its colour drifting like a sunset. */
  orb(ctx) {
    const hsl = {}; ctx.c.accent.getHSL(hsl);
    const turn = (h, sat, l) => glCol(new Color().setHSL((hsl.h + h + 1) % 1, Math.min(1, hsl.s * sat), l));
    const mesh = new Mesh(new IcosahedronGeometry(1.5, lite ? 24 : 48), new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.32, sheen: 1, sheenRoughness: 0.5, sheenColor: ctx.c.accent.clone().lerp(new Color(0xffffff), 0.5), envMapIntensity: 0.85 }));
    const move = bendOnGpu(mesh, `${WAVE} vec3 bend(vec3 p){ return p * (1.0 + 0.10 * wave(p * 0.9, uT * 0.8)); } ${BALL_NORMAL}`,
      `vec3 paint(vec3 p){ float a = smoothstep(-1.3, 1.4, p.y + 0.45 * sin(p.x * 1.4 + uT * 0.35)), b = smoothstep(-0.2, 1.6, p.x * 0.8 - p.y * 0.5 + 0.4 * sin(p.z * 1.6 - uT * 0.28)); return mix(mix(${turn(-0.09, 1.0, 0.36)}, ${glCol(ctx.c.accent)}, a), ${turn(0.055, 1.35, 0.72)}, b * 0.85); }`);
    return { root: mesh, ground: -1.95, update(t, p) { move(t, p); mesh.rotation.y = t * 0.12 + p.x * 0.5; mesh.rotation.x = p.y * 0.35; } };
  },

  /** A glossy knot that turns towards the cursor. */
  knot(ctx) {
    const mesh = new Mesh(new TorusKnotGeometry(1, 0.32, small ? 140 : 260, small ? 20 : 36), new MeshPhysicalMaterial({ color: ctx.c.primary, roughness: 0.13, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.25 }));
    return { root: mesh, ground: -1.95, update(t, p) { mesh.rotation.x = t * 0.18 + p.y * 0.5; mesh.rotation.y = t * 0.25 + p.x * 0.7; } };
  },

  /** Three gyroscope rings around a small core. */
  rings(ctx) {
    const g = new Group();
    const mat = (col, m) => new MeshStandardMaterial({ color: col, roughness: 0.25, metalness: m });
    const rings = [1.6, 1.25, 0.9].map((r, i) => { const ring = new Mesh(new TorusGeometry(r, 0.045 + i * 0.01, 24, small ? 90 : 180), mat(i === 1 ? ctx.c.accent : ctx.c.text, 0.85)); g.add(ring); return ring; });
    g.add(new Mesh(new IcosahedronGeometry(0.42, 4), mat(ctx.c.accent, 0.3)));
    return {
      root: g, ground: -2.0,
      update(t, p) {
        rings[0].rotation.x = t * 0.35; rings[0].rotation.y = t * 0.2;
        rings[1].rotation.y = t * 0.45; rings[1].rotation.z = t * 0.15;
        rings[2].rotation.x = -t * 0.55; rings[2].rotation.z = t * 0.3;
        g.rotation.y = p.x * 0.5; g.rotation.x = p.y * 0.35;
      },
    };
  },

  /** A sea of light: rows of points rolling in slow waves, brighter at the crests; the cursor lifts it. */
  field(ctx) {
    const cols = lite ? 130 : 210, rows = lite ? 64 : 96, a = new Float32Array(cols * rows * 3);
    for (let i = 0; i < rows * cols; i++) { a[i * 3] = ((i % cols) / (cols - 1) - 0.5) * 15; a[i * 3 + 2] = -(Math.floor(i / cols) / (rows - 1)) * 13 + 3.4; a[i * 3 + 1] = rand(i); }
    const deep = ctx.c.accent.clone().lerp(new Color(0x3a5cff), 0.55), pale = ctx.c.accent.clone().lerp(new Color(0xffffff), 0.6);
    const s = lightPoints(ctx, a, `vec3 place(vec3 a, out vec3 col, out float size){
      float x = a.x, z = a.z, h = sin(x * 0.55 + t * 0.55) * 0.34 + sin(z * 0.75 - t * 0.7 + x * 0.25) * 0.36 + sin((x - z) * 1.15 + t * 0.9) * 0.11;
      vec2 c = vec2(m.x * 4.5, 0.4 + m.y * 2.4); float lift = exp(-dot(vec2(x, z) - c, vec2(x, z) - c) * 0.55); h += lift * 0.7;
      float crest = smoothstep(-0.35, 0.85, h), away = smoothstep(-9.6, 1.0, z);
      col = mix(${glCol(deep)}, ${glCol(ctx.c.accent)}, crest); col = mix(col, ${glCol(pale)}, smoothstep(0.55, 1.1, crest + lift * 0.5)); col *= (0.45 + 2.0 * crest * crest) * away;
      size = 0.026 + 0.040 * crest * crest + a.y * 0.008; return vec3(x, h, z); }`);
    s.pts.position.y = -1.0;
    return { root: s.pts, cam: { z: 5.4, y: 0.75 }, lookY: -0.15, update: s.update, resize: s.resize };
  },

  /** The site's photos on a slowly turning ring, standing on a dark mirror. */
  gallery(ctx) {
    const g = new Group(), R = 2.35, count = 9, w = 1.38, h = 1.84, geo = curvedCard(w, h, R);
    photoCards(ctx, count, w, h, { near: 5.4, far: 11.5 }).forEach((c, i) => {
      const a = (i / count) * Math.PI * 2, card = new Mesh(geo, c.face), low = new Mesh(geo, c.mirror());
      card.rotation.y = low.rotation.y = a; low.scale.y = -1; low.position.y = -h - 0.05; g.add(card, low);
    });
    const root = new Group(); root.add(g); g.position.y = 0.28;
    return { root, cam: { z: 7.6, y: 0.75 }, lookY: 0, shiftX: 1.95, update(t, p, sc) { g.rotation.y = t * 0.13 + p.x * 0.7 + sc * 1.6; root.rotation.x = p.y * 0.06; } };
  },

  /** Soft rounded blocks floating in a loose grid. */
  blocks(ctx) {
    const g = new Group();
    const palette = [ctx.c.primary, ctx.c.accent, ctx.c.surface, ctx.c.text];
    const items = [];
    const geo = new RoundedBoxGeometry(0.62, 0.62, 0.62, 4, 0.14);
    for (let i = 0; i < 9; i++) {
      const m = new Mesh(geo, new MeshStandardMaterial({ color: palette[i % palette.length], roughness: 0.22, metalness: 0.05 }));
      m.position.set(((i % 3) - 1) * 0.95, (Math.floor(i / 3) - 1) * 0.95, 0);
      m.userData.seed = i * 1.37;
      g.add(m); items.push(m);
    }
    return {
      root: g, ground: -1.75,
      update(t, p) {
        for (const m of items) { const s = m.userData.seed; m.position.z = Math.sin(t * 0.8 + s) * 0.35; m.rotation.x = Math.sin(t * 0.5 + s) * 0.5 + p.y * 0.6; m.rotation.y = Math.cos(t * 0.4 + s) * 0.5 + p.x * 0.8; }
        g.rotation.z = Math.sin(t * 0.2) * 0.08;
      },
    };
  },

  /** A map come to life: contour lines on real relief, drifting towards you. */
  terrain(ctx) {
    const geo = new PlaneGeometry(20, 17, lite ? 90 : 170, lite ? 80 : 150); geo.rotateX(-Math.PI / 2);
    const u = { t: { value: 0 }, bg: { value: ctx.c.bg }, ink: { value: ctx.c.accent } };
    const mesh = new Mesh(geo, new ShaderMaterial({
      uniforms: u,
      vertexShader: `uniform float t; varying float vH; varying vec3 vV; ${NOISE}
        void main(){ vec3 p = position; vec2 q = vec2(p.x, p.z - t * 0.35) * 0.34; float big = noise(q * 0.95 + 5.0), h = big * big * 2.6 + noise(q * 2.0 + 3.0) * 0.55 + noise(q * 4.3) * 0.10; h *= 0.55 + 0.45 * smoothstep(0.0, 5.0, abs(p.x - 1.0)); p.y = h; vH = h; vec4 v = modelViewMatrix * vec4(p, 1.0); vV = v.xyz; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `uniform vec3 bg, ink; varying float vH; varying vec3 vV;
        float lines(float v, float w){ float f = abs(fract(v - 0.5) - 0.5) / max(fwidth(v), 0.0001); return 1.0 - smoothstep(w - 0.6, w + 0.6, f); }
        void main(){
          vec3 n = normalize(cross(dFdx(vV), dFdy(vV))); float light = clamp(dot(n, normalize(vec3(-0.5, 0.75, 0.35))), 0.0, 1.0);
          float dense = fwidth(vH * 11.0), thin = lines(vH * 11.0, 0.7) * smoothstep(1.0, 0.35, dense), bold = lines(vH * 2.2, 1.1);
          vec3 col = mix(bg, ink, 0.03 + light * light * 0.20 + smoothstep(0.6, 1.9, vH) * 0.10);
          col = mix(col, ink, thin * 0.38); col = mix(col, mix(ink, vec3(1.0), 0.45), bold * 0.85);
          gl_FragColor = vec4(mix(col, bg, smoothstep(6.0, 14.0, -vV.z)), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    mesh.frustumCulled = false; mesh.position.set(0, -1.75, -2.5);
    const root = new Group(); root.add(mesh);
    return { root, cam: { z: 5, y: 0.9 }, lookY: -0.35, update(t, p) { u.t.value = t; root.rotation.y = p.x * 0.10; } };
  },

  /** Solid glass shapes in front of one of the site's photos, each bending what is behind it. */
  glass(ctx) {
    const pic = photo(ctx, 0), g = new Group(), bg = { value: ctx.c.bg };
    const back = fullStage({ ...pic, bg }, "uniform sampler2D map; uniform vec2 size; uniform float has; uniform vec3 bg; void main(){ vec2 uv = cover(vUv, size, 1.14) - vec2(m.x, -m.y) * 0.018; gl_FragColor = vec4(mix(bg, texture2D(map, uv).rgb, has), 1.0); \n#include <colorspace_fragment>\n }");
    back.mesh.renderOrder = -1;
    // The shapes read the photo directly instead of drawing the scene twice, so this is as light on a phone as a plain picture.
    const glass = new ShaderMaterial({
      uniforms: { ...back.mesh.material.uniforms },
      vertexShader: "varying vec3 vN, vV; varying vec2 vS; void main(){ vN = normalize(normalMatrix * normal); vec4 v = modelViewMatrix * vec4(position, 1.0); vV = normalize(-v.xyz); gl_Position = projectionMatrix * v; vS = gl_Position.xy / gl_Position.w * 0.5 + 0.5; }",
      fragmentShader: `precision highp float; uniform sampler2D map; uniform vec2 size, stage, m; uniform float has, t; uniform vec3 bg; varying vec3 vN, vV; varying vec2 vS; ${COVER}
        vec3 at(vec2 o){ return texture2D(map, clamp(cover(vS + o, size, 1.14) - vec2(m.x, -m.y) * 0.018, 0.002, 0.998), 0.6).rgb; }
        void main(){
          vec3 n = normalize(vN), v = normalize(vV); float e = 1.0 - max(dot(n, v), 0.0);
          vec2 o = -n.xy * (0.10 + 0.30 * e * e) * vec2(stage.y / stage.x, 1.0) * 1.3;
          vec3 col = vec3(at(o * 0.93).r, at(o).g, at(o * 1.08).b); col = mix(bg, col, has);
          float rim = pow(e, 3.0); vec3 film = 0.5 + 0.5 * cos(6.283 * (e * 1.3 + n.y * 0.25 + vec3(0.0, 0.33, 0.67)));
          vec3 rf = reflect(-v, n); float soft = smoothstep(0.55, 0.95, rf.y) * 0.32 + smoothstep(0.86, 0.97, dot(rf, normalize(vec3(-0.7, 0.35, 0.6)))) * 0.75;
          col = col * (1.06 - 0.25 * rim) + mix(vec3(1.0), film, 0.55) * rim * 0.75 + soft;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const d = lite ? 40 : 72;
    const shapes = [new SphereGeometry(0.92, d, d >> 1), new TorusGeometry(0.62, 0.25, d >> 1, d), new RoundedBoxGeometry(0.95, 0.95, 0.95, 6, 0.2), new CapsuleGeometry(0.27, 0.8, 12, d >> 1)].map((geo) => { const m = new Mesh(geo, glass); g.add(m); return m; });
    const spots = [[0.05, 0.1, 0.2], [1.5, 0.95, -0.5], [1.55, -0.95, 0], [-1.15, -1.1, 0.4]];
    const root = new Group(); root.add(back.mesh, g);
    return {
      root, place(wide) { g.position.x = wide ? 1.75 : 0; g.scale.setScalar(wide ? 1 : 0.8); }, resize: back.resize,
      update(t, p, sc) {
        back.update(t, p, sc);
        shapes.forEach((m, i) => { m.position.set(spots[i][0], spots[i][1] + Math.sin(t * 0.55 + i * 1.7) * 0.14, spots[i][2]); m.rotation.set(t * (0.16 + i * 0.05) + i, t * (0.2 + i * 0.04), 0); });
        g.rotation.y = p.x * 0.35; g.rotation.x = p.y * 0.2;
      },
    };
  },

  // ── Batch 2 (29 Nov 2026): personal ──

  /** A stack of polished slabs turned one after another into a slow twist, their colour running through a gradient. */
  iris(ctx) {
    const n = 30, g = new Group(), hsl = {}; ctx.c.accent.getHSL(hsl);
    const stops = [new Color().setHSL(hsl.h, hsl.s, 0.62), new Color().setHSL((hsl.h + 0.14) % 1, 0.75, 0.72), new Color().setHSL((hsl.h + 0.3) % 1, 0.85, 0.7), new Color().setHSL((hsl.h + 0.82) % 1, 0.7, 0.66)];
    const slabs = new InstancedMesh(new RoundedBoxGeometry(2.05, 0.088, 0.98, 4, 0.04), new MeshPhysicalMaterial({ roughness: 0.2, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0.7, iridescenceIOR: 1.6 }), n);
    slabs.frustumCulled = false;
    const o = new Object3D(), col = new Color();
    for (let i = 0; i < n; i++) { const k = (i / (n - 1)) * (stops.length - 1), j = Math.min(stops.length - 2, Math.floor(k)); slabs.setColorAt(i, col.copy(stops[j]).lerp(stops[j + 1], k - j)); }
    g.add(slabs);
    return {
      root: g, ground: -1.95,
      update(t, p) {
        const twist = 0.115 + Math.sin(t * 0.32) * 0.05;
        for (let i = 0; i < n; i++) { const k = i - (n - 1) / 2; o.position.set(Math.sin(k * 0.16 + t * 0.4) * 0.1, k * 0.104, 0); o.rotation.y = k * twist + t * 0.22 + p.x * 0.8; o.scale.setScalar(1 - Math.abs(k) * 0.008); o.updateMatrix(); slabs.setMatrixAt(i, o.matrix); }
        slabs.instanceMatrix.needsUpdate = true;
        g.scale.setScalar(0.9); g.rotation.z = -0.2; g.rotation.x = 0.24 + p.y * 0.25;
      },
    };
  },

  /** A liquid-metal blob that ripples and reflects the room around it. */
  blob(ctx) {
    const mesh = new Mesh(new IcosahedronGeometry(1.3, lite ? 28 : 48), new MeshPhysicalMaterial({ color: ctx.c.text.clone().lerp(new Color(0xffffff), 0.8), metalness: 1, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.3 }));
    const move = bendOnGpu(mesh, `${WAVE} vec3 bend(vec3 p){ return p * (1.0 + 0.15 * wave(p * 1.5, uT * 1.05) + 0.045 * wave(p * 3.8, uT * 1.6)); } ${BALL_NORMAL}`);
    return {
      root: mesh, ground: -1.85,
      update(t, p) {
        move(t, p);
        mesh.rotation.y = t * 0.1 + p.x * 0.5; mesh.rotation.x = p.y * 0.35;
        mesh.position.set(p.x * 0.15, -p.y * 0.15, 0);
      },
    };
  },

  /** The site's photos winding up an endless helix; scrolling winds it further. */
  spiral(ctx) {
    const g = new Group(), n = lite ? 16 : 20, R = 1.75, w = 1.42, h = 1.02, geo = curvedCard(w, h, R);
    const items = photoCards(ctx, n, w, h, { corner: 0.06, near: 5.6, far: 10.4 }).map((c) => { const m = new Mesh(geo, c.face); g.add(m); return m; });
    return {
      root: g, cam: { z: 7.2, y: 0.1 }, shiftX: 2.15,
      update(t, p, sc) {
        const turn = t * 0.13 + sc * 3;
        items.forEach((m, i) => { const u = (((i + turn) % n) + n) % n - n / 2; m.position.y = u * (6.6 / n); m.rotation.y = u * 0.92 - turn * 0.35 + p.x * 0.5; });
        g.rotation.x = 0.1 + p.y * 0.08; g.rotation.z = -0.09;
      },
    };
  },

  /** Three hardback books with typeset covers, carrying the site's own titles; the one nearest the cursor turns to face it. */
  shelf(ctx) {
    const g = new Group(), W = 1.36, H = 2.02, D = 0.24;
    const hex = (c) => "#" + c.getHexString(), cream = new Color(0xf6efe2), dark = (c) => c.r * 0.3 + c.g * 0.6 + c.b * 0.1 < 0.35;
    const looks = [[ctx.c.primary, 0], [ctx.c.accent, 1], [ctx.c.text, 2]];
    const titles = ctx.titles.length ? ctx.titles : [ctx.label || "Collected Essays"];
    const cover = ([col, style], i) => {
      const cv = document.createElement("canvas"); cv.width = 680; cv.height = 1010; const x = cv.getContext("2d");
      const ink = hex(dark(col) ? cream : ctx.c.text), other = hex(dark(col) ? ctx.c.accent : ctx.c.primary);
      x.fillStyle = hex(col); x.fillRect(0, 0, 680, 1010);
      for (let k = 0; k < 9000; k++) { x.fillStyle = k % 2 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.045)"; x.fillRect(rand(k + i * 7) * 680, rand(k + 9000) * 1010, 1.5, 7); } // cloth
      x.strokeStyle = x.fillStyle = other; x.lineWidth = 3;
      if (style === 0) { x.beginPath(); x.arc(340, 690, 158, 0, 7); x.fill(); x.fillStyle = hex(col); for (let k = 0; k < 6; k++) x.fillRect(150, 700 + k * 26, 380, 4 + k * 2.4); }
      else if (style === 1) for (let k = 0; k < 9; k++) { x.beginPath(); x.arc(340, 1010, 80 + k * 44, Math.PI, 0); x.stroke(); }
      else { x.strokeRect(46, 46, 588, 918); x.strokeRect(58, 58, 564, 894); x.save(); x.translate(340, 700); for (let k = 0; k < 24; k++) { x.rotate(Math.PI / 12); x.beginPath(); x.moveTo(0, 44); x.lineTo(0, k % 2 ? 104 : 142); x.stroke(); } x.restore(); }
      x.fillStyle = ink; x.textAlign = "center"; x.textBaseline = "top";
      const words = titles[i % titles.length].split(/\s+/); let size = 92, lines;
      do { size -= 4; x.font = `600 ${size}px ${ctx.font}`; lines = [""]; for (const w of words) { const next = (lines[lines.length - 1] + " " + w).trim(); if (x.measureText(next).width > 520 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = next; } } while (size > 34 && (lines.length > 4 || lines.some((l) => x.measureText(l).width > 540)));
      lines.forEach((l, k) => x.fillText(l, 340, 120 + k * size * 1.08));
      x.font = `500 30px ${ctx.font}`; x.fillText(ctx.label.slice(0, 34), 340, style === 1 ? 470 : 895);
      const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8; return tex;
    };
    const paper = new MeshStandardMaterial({ color: 0xf1e8d8, roughness: 0.95 });
    const spots = [[-0.98, 0.0, -0.35, 0.42], [0.36, 0.1, 0.35, 0.1], [1.5, -0.04, -0.55, -0.3]];
    const books = looks.map((look, i) => {
      const b = new Group(), cloth = new MeshStandardMaterial({ color: look[0], roughness: 0.75 }), board = new RoundedBoxGeometry(W, H, 0.035, 2, 0.014);
      const front = new Mesh(board, cloth), back = new Mesh(board, cloth), spine = new Mesh(new RoundedBoxGeometry(0.035, H, D + 0.035, 2, 0.014), cloth), pages = new Mesh(new BoxGeometry(W - 0.07, H - 0.08, D - 0.03), paper);
      front.position.z = D / 2; back.position.z = -D / 2; spine.position.x = -W / 2; pages.position.x = -0.012;
      const face = new Mesh(new PlaneGeometry(W - 0.03, H - 0.03), new MeshStandardMaterial({ map: cover(look, i), roughness: 0.7 })); face.position.z = D / 2 + 0.0185; face.userData.flat = true; face.receiveShadow = true;
      b.add(front, back, spine, pages, face); const [x, y, z, ry] = spots[i]; b.position.set(x, y, z); b.rotation.y = ry; b.userData = { x, y, z, ry, s: i * 2.1 }; g.add(b); return b;
    });
    return {
      root: g, cam: { z: 6.4, y: 0.25 }, ground: -1.3,
      update(t, p, sc, step) {
        const cx = stageX(p, 1.9), k = 1 - Math.pow(0.93, step);
        for (const b of books) { const u = b.userData, near = Math.max(0, 1 - Math.abs(u.x - cx) / 0.9); b.position.z = MathUtils.lerp(b.position.z, u.z + near * 0.35, k); b.rotation.y = MathUtils.lerp(b.rotation.y, u.ry * (1 - near * 0.8) + Math.sin(t * 0.5 + u.s) * 0.09, k); b.position.y = u.y + Math.sin(t * 0.7 + u.s) * 0.035; }
        g.rotation.y = Math.sin(t * 0.21) * 0.06 + p.x * 0.18; g.rotation.x = 0.04 + p.y * 0.06;
      },
    };
  },

  /** A photograph hanging like fabric: it sways, and bulges where the cursor passes. */
  cloth(ctx) {
    const mesh = new Mesh(new PlaneGeometry(3.3, 2.2, lite ? 56 : 90, lite ? 28 : 44), photoMaterials(ctx, 1, true)[0]);
    // Pinned at the top, freer at the bottom; the cursor presses into it.
    const move = bendOnGpu(mesh, `vec3 bend(vec3 p){
      float hang = (1.1 - p.y) / 2.2; vec2 h = p.xy - vec2(uM.x * 1.8, -uM.y * 1.3);
      return vec3(p.xy, (sin(p.x * 3.4 + sin(p.y * 1.3 + uT * 0.5) * 0.7 + uT * 0.8) * 0.13 + sin(p.x * 7.1 + p.y * 1.2 - uT * 0.6) * 0.035) * (0.45 + 0.75 * hang) + sin(p.y * 1.4 + uT * 0.9) * 0.06 * hang + exp(-dot(h, h) * 2.2) * 0.28);
    }
    vec3 bendNormal(vec3 p){ vec3 o = bend(p); return normalize(cross(bend(p + vec3(0.03, 0.0, 0.0)) - o, bend(p + vec3(0.0, 0.03, 0.0)) - o)); }`);
    return {
      root: mesh,
      update(t, p) {
        move(t, p);
        mesh.rotation.y = -0.18 + p.x * 0.22; mesh.rotation.x = p.y * 0.08;
      },
    };
  },

  /** Soft shapes floating in a loose cloud; the cursor pushes them and they drift back. */
  push(ctx) {
    const g = new Group();
    const n = small ? 12 : 20; // the count is part of the look, so cards on a computer keep it
    // Near-black shapes only where the brand itself is black; a colourful brand gets a sunny fourth colour.
    const palette = [ctx.c.primary, ctx.c.accent, ctx.c.surface, ctx.c.primary.equals(ctx.c.text) ? ctx.c.text : new Color(0xffc53d)];
    const geos = [new IcosahedronGeometry(0.34, 3), new RoundedBoxGeometry(0.52, 0.52, 0.52, 3, 0.12), new TorusGeometry(0.26, 0.11, 16, 48)];
    const items = [];
    for (let i = 0; i < n; i++) {
      const m = new Mesh(geos[i % 3], new MeshStandardMaterial({ color: palette[i % 4], roughness: 0.32, metalness: 0.12 }));
      const home = new Vector3((rand(i) - 0.5) * 3.8, (rand(i + 9) - 0.5) * 3.4, (rand(i + 19) - 0.5) * 1.4);
      m.position.copy(home); m.rotation.set(rand(i + 3) * 3, rand(i + 5) * 3, 0);
      m.userData = { home, v: new Vector3(), s: i * 1.3 };
      g.add(m); items.push(m);
    }
    const cur = new Vector3(), tmp = new Vector3();
    return {
      root: g,
      update(t, p, scroll, step) {
        // The stage is the right-hand part of the window on desktop.
        cur.set(((p.x + 0.16) / 1.16 * 2 - 1) * 2.2, -p.y * 2.3, 0);
        for (let k = Math.min(4, Math.round(step)); k > 0; k--) for (const m of items) {
          const u = m.userData, d = m.position.distanceTo(cur);
          if (d < 1.5) u.v.addScaledVector(tmp.copy(m.position).sub(cur).normalize(), ((1.5 - d) / 1.5) * 0.035);
          u.v.addScaledVector(tmp.copy(u.home).sub(m.position), 0.012).multiplyScalar(0.9);
          m.position.add(u.v); m.position.y += Math.sin(t * 0.8 + u.s) * 0.002;
          m.rotation.x += u.v.y * 0.8 + 0.002; m.rotation.y += u.v.x * 0.8 + 0.003;
        }
      },
    };
  },

  /** Ribbons of light: thousands of points streaming along one slow current that parts around the cursor. */
  flow(ctx) {
    const n = lite ? 15000 : 34000, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = Math.random(); const v = (Math.random() + Math.random() + Math.random()) / 3; a[i * 3 + 1] = Math.round(v * 44) / 44 + (Math.random() - 0.5) * 0.007; a[i * 3 + 2] = Math.random(); }
    const cool = ctx.c.accent.clone().lerp(new Color(0x4b62ff), 0.75), pale = ctx.c.accent.clone().lerp(new Color(0xffffff), 0.55);
    const s = lightPoints(ctx, a, `vec3 place(vec3 a, out vec3 col, out float size){
      float x = (fract(a.x + t * (0.008 + 0.010 * a.z)) - 0.5) * 12.0, v = a.y - 0.5;
      float open = 0.55 + 2.6 * pow(sin(x * 0.27 + t * 0.10 + 0.6), 2.0), turn = x * 0.42 + t * 0.16 + v * 2.4;
      vec3 p = vec3(x, sin(x * 0.46 + t * 0.22) * 0.85 + v * open * 2.1 * cos(turn) + sin(x * 1.3 + v * 9.0 + t * 0.4) * 0.05, v * open * 2.1 * sin(turn));
      vec2 d = p.xy - vec2(m.x * 4.2, -m.y * 2.2); float near = exp(-dot(d, d) * 1.1); p.xy += normalize(d + 0.001) * near * 0.55; p.z += near * 0.5;
      float glow = smoothstep(-1.6, 1.6, p.z); col = mix(${glCol(cool)}, ${glCol(ctx.c.accent)}, smoothstep(-0.32, 0.25, v + 0.15 * sin(x * 0.5))); col = mix(col, ${glCol(pale)}, glow * 0.45 * a.z);
      col *= (0.16 + 0.85 * glow) * smoothstep(6.0, 3.6, abs(x)); size = 0.013 + 0.016 * a.z * a.z + 0.010 * glow; return p; }`);
    return { root: s.pts, cam: { z: 5.6, y: 0 }, shiftX: 0.7, update: s.update, resize: s.resize };
  },

  /** A ribbon printed with your title, twisting and looping through space. */
  ribbon(ctx) {
    const label = (ctx.label || "Portfolio").toUpperCase() + "   ·   ";
    const probe = document.createElement("canvas").getContext("2d");
    const font = "600 64px system-ui, -apple-system, Segoe UI, sans-serif";
    probe.font = font;
    const unit = Math.ceil(probe.measureText(label).width);
    const cv = document.createElement("canvas");
    cv.width = unit * Math.max(1, Math.round(2048 / unit)); cv.height = 128;
    const x2 = cv.getContext("2d");
    x2.fillStyle = "#" + ctx.c.accent.getHexString(); x2.fillRect(0, 0, cv.width, 128);
    x2.fillStyle = "#" + ctx.c.bg.getHexString(); x2.font = font; x2.textBaseline = "middle";
    for (let x = 0; x < cv.width; x += unit) x2.fillText(label, x, 68);
    const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace; tex.wrapS = RepeatWrapping;
    const S = lite ? 160 : 320;
    const geo = new BufferGeometry();
    const pos = new Float32Array((S + 1) * 2 * 3), uv = new Float32Array((S + 1) * 2 * 2), idx = [];
    for (let i = 0; i <= S; i++) {
      uv.set([i / S, 0, i / S, 1], i * 4);
      if (i < S) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    geo.setAttribute("position", new BufferAttribute(pos, 3)); geo.setAttribute("uv", new BufferAttribute(uv, 2)); geo.setIndex(idx);
    const mesh = new Mesh(geo, new ShaderMaterial({
      side: DoubleSide, uniforms: { map: { value: tex }, off: { value: 0 }, back: { value: ctx.c.text } },
      vertexShader: "varying vec2 vUv; varying vec3 vV; void main(){ vUv = uv; vec4 v = modelViewMatrix * vec4(position, 1.0); vV = v.xyz; gl_Position = projectionMatrix * v; }",
      // The lettering is turned round on the reverse, so it always reads the right way; folds catch the light.
      fragmentShader: `uniform sampler2D map; uniform float off; uniform vec3 back; varying vec2 vUv; varying vec3 vV;
        void main(){ vec3 n = normalize(cross(dFdx(vV), dFdy(vV))); bool front = gl_FrontFacing; float u = vUv.x * 2.0; vec3 col = texture2D(map, vec2(u + off, front ? 1.0 - vUv.y : vUv.y)).rgb;
          float light = 0.60 + 0.42 * pow(abs(n.z), 0.8) + 0.16 * n.y; if (!front) col *= 0.80; gl_FragColor = vec4(col * light, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    mesh.frustumCulled = false;
    const P = new Vector3(), Q = new Vector3(), T = new Vector3(), N = new Vector3(), B = new Vector3(), up = new Vector3(0, 1, 0), dir = new Vector3();
    const curve = (u, t, out) => out.set((u - 0.5) * 5 + 0.35, Math.sin(u * Math.PI * 2.2 + t * 0.5) * 0.95, Math.cos(u * Math.PI * 1.6 + t * 0.35) * 1.3);
    return {
      root: mesh, cam: { z: 6.4, y: 0 },
      update(t, p) {
        for (let i = 0; i <= S; i++) {
          const u = i / S;
          curve(u, t, P); curve(u + 0.002, t, Q);
          T.subVectors(Q, P).normalize(); N.crossVectors(T, up).normalize(); B.crossVectors(N, T);
          const tw = u * Math.PI * 2 + t * 0.3 + 0.5;
          dir.copy(B).multiplyScalar(Math.cos(tw)).addScaledVector(N, Math.sin(tw)).multiplyScalar(0.46);
          pos.set([P.x + dir.x, P.y + dir.y, P.z + dir.z, P.x - dir.x, P.y - dir.y, P.z - dir.z], i * 6);
        }
        geo.attributes.position.needsUpdate = true;
        mesh.material.uniforms.off.value = -t * 0.03;
        mesh.rotation.y = p.x * 0.3; mesh.rotation.x = p.y * 0.2;
      },
    };
  },

  // ── Batch 3 (29 Nov 2026): online stores ──

  /** The shop's product photos covering a slowly turning globe; the far side shows dimly through the gaps. */
  sphere(ctx) {
    const g = new Group(), R = 1.84, n = lite ? 34 : 46, w = 0.74, geo = new PlaneGeometry(w, w), out = new Vector3();
    photoCards(ctx, n, w, w, { corner: 0.07, near: 5.2, far: 9.6 }).forEach((c, i) => {
      const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963, m = new Mesh(geo, c.face);
      m.position.set(Math.cos(th) * r * R, y * R, Math.sin(th) * r * R); m.lookAt(out.copy(m.position).multiplyScalar(2)); g.add(m);
    });
    return { root: g, cam: { z: 7.1, y: 0 }, shiftX: 2.2, update(t, p, sc) { g.rotation.y = t * 0.12 + p.x * 0.6 + sc * 1.5; g.rotation.x = 0.14 + p.y * 0.25; } };
  },

  /** Products in arched frames on round stone steps, like a gallery window; the one nearest the cursor comes forward. */
  plinth(ctx) {
    const g = new Group(), n = 3, base = -1.6, w = 1.16, h = 1.62, geo = new PlaneGeometry(w, h);
    const stone = new MeshStandardMaterial({ color: ctx.c.surface.clone().lerp(ctx.c.text, 0.04), roughness: 0.9 });
    const frame = new MeshStandardMaterial({ color: ctx.c.surface.clone().lerp(ctx.c.accent, 0.35), roughness: 0.55 });
    const spots = [[-1.12, 0.42, -0.45, 1], [0.12, 0.95, -0.95, 1.06], [1.28, 0.24, 0.1, 0.92]], arch = new Shape();
    const W = w / 2 + 0.05, top = h / 2 + 0.05; arch.moveTo(-W, -h / 2); arch.lineTo(-W, top - W); arch.absarc(0, top - W, W, Math.PI, 0, true); arch.lineTo(W, -h / 2); arch.closePath();
    const slab = new ExtrudeGeometry(arch, { depth: 0.1, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 3, curveSegments: 40 });
    const cards = photoCards(ctx, n, w, h, { corner: 0.01, arch: w / 2, near: 30, far: 60 }).map((c, i) => {
      const [x, up, z, k] = spots[i], step = new Mesh(new CylinderGeometry(0.72 * k, 0.72 * k, up, 72), stone), foot = new Mesh(new CylinderGeometry(0.9 * k, 0.9 * k, 0.1, 72), stone);
      step.position.set(x, base + up / 2, z); foot.position.set(x, base + 0.05, z);
      const card = new Group(), back = new Mesh(slab, frame), face = new Mesh(geo, c.face); back.position.z = -0.115; face.position.z = 0.004; face.userData.flat = true;
      card.add(back, face); card.scale.setScalar(k); card.position.set(x, base + up + (h / 2) * k, z); card.userData = { x, y: card.position.y, z, s: i * 1.7 };
      g.add(step, foot, card); return card;
    });
    return {
      root: g, cam: { z: 6.3, y: 0.35 }, lookY: -0.12, ground: -1.6,
      update(t, p, sc, step) {
        const cx = stageX(p, 1.7), k = 1 - Math.pow(0.92, step);
        for (const c of cards) { const lift = Math.max(0, 1 - Math.abs(c.userData.x - cx) / 0.8); c.position.z = MathUtils.lerp(c.position.z, c.userData.z + lift * 0.28, k); c.rotation.y = MathUtils.lerp(c.rotation.y, Math.sin(t * 0.45 + c.userData.s) * 0.2 * (1 - lift), k); }
        g.rotation.y = -0.1 + Math.sin(t * 0.2) * 0.05 + p.x * 0.16;
      },
    };
  },

  // ── Batch 2: business ──

  /** The site's photo standing over open water that really reflects it: move, and the reflection moves with you. */
  monolith(ctx) {
    const pic = photo(ctx, 0, (tex) => { const k = tex.image.width / tex.image.height; back.scale.set(k * H, H, 1); u.half_.value = (k * H) / 2; });
    const H = 7.6, Z = -9, g = new Group();
    const u = { ...pic, t: { value: 0 }, half_: { value: H * 0.75 }, bg: { value: ctx.c.bg }, glow: { value: ctx.c.accent }, eye: { value: new Vector3() }, mid: { value: 0 } };
    // The photo, cut at its own waterline (the bottom fades into the water) and curved slightly around the viewer.
    const look = "vec3 look(vec2 uv, float blur){ return texture2D(map, clamp(uv, 0.002, 0.998), blur).rgb; }";
    const back = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      uniforms: u, depthWrite: false,
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform sampler2D map; uniform float has, t; uniform vec3 bg; varying vec2 vUv; ${look}
        void main(){ vec3 col = mix(bg, look(vUv, 0.0), has); float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x) * smoothstep(1.0, 0.72, vUv.y); gl_FragColor = vec4(mix(bg, col, edge), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    back.position.set(0, H / 2, Z); back.scale.set(H * 1.5, H, 1);
    const water = new Mesh(new PlaneGeometry(60, 24), new ShaderMaterial({
      uniforms: u,
      vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `precision highp float; uniform sampler2D map; uniform float has, t, half_, mid; uniform vec3 bg, glow, eye; varying vec3 vW; ${NOISE} ${look}
        void main(){
          vec3 v = normalize(vW - eye); float far = length(vW - eye);
          vec2 q = vW.xz * vec2(0.9, 2.2);
          // Two trains of small waves crossing each other; distant water is calmer so it never flickers.
          float calm = 1.0 / (1.0 + far * 0.16);
          vec2 n = vec2(noise(q + vec2(t * 0.25, t * 0.5)) - 0.5, noise(q * 1.7 + vec2(-t * 0.3, t * 0.42) + 9.0) - 0.5) + 0.5 * vec2(noise(q * 4.1 + t * 0.8) - 0.5, noise(q * 4.7 - t * 0.7) - 0.5);
          vec3 r = reflect(v, normalize(vec3(n.x * 0.11 * calm, 1.0, n.y * 0.26 * calm)));
          float k = (${Z.toFixed(1)} - vW.z) / min(r.z, -0.02); vec3 hit = vW + r * k;
          vec2 uv = vec2((hit.x - mid) / (2.0 * half_) + 0.5, (hit.y + 1.15) / ${H.toFixed(1)});
          float inside = smoothstep(0.0, 0.16, uv.x) * smoothstep(1.0, 0.84, uv.x) * smoothstep(1.0, 0.72, uv.y);
          vec3 mirror = mix(bg, look(uv, 1.5), inside * has);
          float fres = mix(0.42, 0.95, pow(1.0 - clamp(-v.y, 0.0, 1.0), 4.0));
          vec3 col = mix(bg * 0.55, mirror, fres);
          col += glow * 0.06 * smoothstep(0.28, 0.5, n.x + n.y) * inside;
          col = mix(col, bg, smoothstep(-1.0, 4.5, vW.z)); // the near water settles into the page
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    water.rotation.x = -Math.PI / 2; water.position.z = Z + 12;
    g.add(back, water); g.position.y = -1.15;
    const at = new Vector3();
    return {
      root: g, cam: { z: 5.2, y: 0.15 }, lookY: 0.55, shiftX: 3.5,
      update(t, p, scroll, step, camera) { u.t.value = t; camera.getWorldPosition(at); u.eye.value.copy(at); u.mid.value = g.position.x; u.eye.value.y = at.y;  },
    };
  },

  /** The site's photo with real depth: near things slide past far ones, and mist drifts between them. */
  valley(ctx) {
    const pic = photo(ctx, 0);
    const s = fullStage({ ...pic, bg: { value: ctx.c.bg } }, `uniform sampler2D map; uniform vec2 size; uniform float has; uniform vec3 bg;
      // Aerial perspective: in a landscape, pale things are far away. Lower in the picture is nearer.
      float near(vec2 uv){ vec3 c = texture2D(map, uv, 5.0).rgb; float l = dot(c, vec3(0.3, 0.6, 0.1)); return clamp((1.0 - sqrt(l)) * 0.65 + (1.0 - uv.y) * 0.5, 0.0, 1.0); }
      void main(){
        float zoom = 1.12 + 0.05 * sin(t * 0.09) + scroll * 0.12;
        vec2 uv = cover(vUv, size, zoom), move = vec2(m.x, -m.y * 0.6) * 0.03;
        vec2 p = uv; for (int i = 0; i < 3; i++) p = uv - move * (near(p) - 0.35);
        float d = near(p);
        vec3 col = texture2D(map, clamp(p, 0.002, 0.998)).rgb;
        // Two banks of mist at different distances, moving at different speeds.
        vec2 q = vUv * vec2(stage.x / stage.y, 1.0);
        float low = smoothstep(0.75, 0.1, vUv.y);
        float a = smoothstep(0.42, 0.85, fbm(q * vec2(1.3, 3.0) + vec2(t * 0.035, 0.0) - move * 4.0)) * low * (1.0 - d * 0.7);
        float b = smoothstep(0.45, 0.9, fbm(q * vec2(0.9, 2.2) + vec2(-t * 0.055, 4.0) - move * 12.0)) * low;
        col = mix(col, vec3(0.86, 0.89, 0.9), clamp(a * 0.55 + b * 0.3, 0.0, 0.7));
        gl_FragColor = vec4(mix(bg, col, has), 1.0);
        #include <colorspace_fragment>
      }`);
    return { root: s.mesh, update: s.update, resize: s.resize };
  },

  /** The Earth at night, from NASA's own pictures: city lights, a thin blue atmosphere and glowing trade routes. */
  globe(ctx) {
    const g = new Group(), R = 1.62, spin = new Group();
    const u = { map: { value: null }, has: { value: 0 }, sun: { value: new Vector3(-0.75, 0.45, 0.35).normalize() }, tint: { value: ctx.c.accent } };
    new TextureLoader().load(ctx.asset(lite ? "/scenes/earth-night-m.webp" : "/scenes/earth-night.webp"), (tex) => { tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8; u.map.value = tex; u.has.value = 1; ctx.invalidate(); });
    const ball = new Mesh(new SphereGeometry(R, lite ? 64 : 96, lite ? 48 : 64), new ShaderMaterial({
      uniforms: u,
      vertexShader: "varying vec2 vUv; varying vec3 vN, vP; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vP = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `uniform sampler2D map; uniform float has; uniform vec3 sun; varying vec2 vUv; varying vec3 vN, vP;
        void main(){
          vec3 n = normalize(vN), tex = texture2D(map, vUv).rgb; float day = dot(n, sun), rim = 1.0 - max(dot(n, vP), 0.0);
          float lights = smoothstep(0.10, 0.55, max(tex.r, tex.g) - tex.b * 0.35);
          vec3 ground = dot(tex, vec3(0.3, 0.4, 0.3)) * vec3(0.95, 1.75, 2.9) + vec3(0.003, 0.012, 0.030);
          vec3 col = ground * (0.55 + 1.5 * smoothstep(-0.2, 1.0, day)) + vec3(1.0, 0.66, 0.30) * lights * 1.7 * (1.0 - 0.6 * smoothstep(0.2, 0.9, day));
          col += vec3(0.16, 0.42, 1.0) * pow(rim, 3.2) * (0.35 + 1.3 * smoothstep(-0.3, 0.9, day)); // the air, seen edge-on
          col += vec3(0.5, 0.7, 1.0) * pow(max(dot(reflect(-sun, n), vP), 0.0), 18.0) * 0.12; // sunlight on the sea
          gl_FragColor = vec4(mix(vec3(0.01, 0.02, 0.05), col, has), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    spin.add(ball);
    const air = new Mesh(new SphereGeometry(R * 1.16, 48, 32), new ShaderMaterial({
      side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { sun: u.sun },
      vertexShader: "varying vec3 vN, vP; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vP = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: "uniform vec3 sun; varying vec3 vN, vP; void main(){ float a = pow(clamp(-dot(normalize(vN), vP) * 1.55, 0.0, 1.0), 4.0) * (0.3 + 0.9 * smoothstep(-0.4, 0.9, dot(normalize(vN), sun))); gl_FragColor = vec4(vec3(0.22, 0.5, 1.0) * a, a); }",
    }));
    g.add(spin, air);
    // Routes between trading cities: a faint line with a bright pulse travelling along it.
    const cities = [[51.5, -0.1], [40.7, -74], [1.29, 103.8], [-1.29, 36.8], [35.7, 139.7], [-33.9, 151.2], [25.2, 55.3], [-23.5, -46.6], [52.4, 4.9], [19.1, 72.9], [22.3, 114.2], [-33.9, 18.4]];
    const routes = [[0, 1], [0, 3], [8, 6], [6, 2], [2, 4], [2, 5], [1, 7], [3, 6], [9, 2], [10, 8], [11, 9], [3, 9], [6, 10], [7, 11]];
    const time = { value: 0 }, line = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { t: time, tint: u.tint },
      vertexShader: "attribute float off; varying vec2 vUv; varying float vO; void main(){ vUv = uv; vO = off; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform float t; uniform vec3 tint; varying vec2 vUv; varying float vO; void main(){ float h = fract(t * 0.16 + vO), d = h * 1.5 - vUv.x; float tail = d > 0.0 ? exp(-d * 7.0) : 0.0; float a = 0.2 + tail; gl_FragColor = vec4(mix(tint, vec3(1.0, 0.93, 0.8), tail * 0.7) * a, a); }",
    });
    const tubes = routes.map(([a, b], k) => {
      const A = latLon(...cities[a], R), B = latLon(...cities[b], R), far = A.distanceTo(B);
      const c1 = A.clone().lerp(B, 0.25).normalize().multiplyScalar(R * (1 + far * 0.2)), c2 = A.clone().lerp(B, 0.75).normalize().multiplyScalar(R * (1 + far * 0.2));
      const geo = new TubeGeometry(new CubicBezierCurve3(A, c1, c2, B), 48, 0.0065, 5);
      geo.setAttribute("off", new BufferAttribute(new Float32Array(geo.attributes.position.count).fill(rand(k + 3)), 1));
      return geo;
    });
    spin.add(new Mesh(mergeGeometries(tubes), line)); // every route in one stroke
    // City lights and their pulsing rings, also drawn together; each ring grows and fades in the shader.
    const o = new Object3D(), put = (geo, la, lo) => { o.position.copy(latLon(la, lo, R * 1.004)); o.lookAt(latLon(la, lo, R * 2)); o.updateMatrix(); return geo.applyMatrix4(o.matrix); };
    spin.add(new Mesh(mergeGeometries(cities.map(([la, lo]) => put(new SphereGeometry(0.016, 10, 8), la, lo))), new MeshBasicMaterial({ color: 0xfff1da, toneMapped: false })));
    const rings = cities.map(([la, lo], i) => {
      const geo = put(new RingGeometry(0.03, 0.036, 32), la, lo), n = geo.attributes.position.count, at = latLon(la, lo, R * 1.004), mid = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) mid.set([at.x, at.y, at.z, rand(i + 40)], k * 4);
      geo.setAttribute("mid", new BufferAttribute(mid, 4)); return geo;
    });
    spin.add(new Mesh(mergeGeometries(rings), new ShaderMaterial({
      side: DoubleSide, transparent: true, depthWrite: false, uniforms: { t: time, tint: u.tint },
      vertexShader: "attribute vec4 mid; uniform float t; varying float vK; void main(){ vK = fract(t * 0.45 + mid.w); gl_Position = projectionMatrix * modelViewMatrix * vec4(mid.xyz + (position - mid.xyz) * (1.0 + vK * 2.2), 1.0); }",
      fragmentShader: "uniform vec3 tint; varying float vK; void main(){ gl_FragColor = vec4(tint, (1.0 - vK) * 0.9); \n#include <colorspace_fragment>\n }",
    })));
    // A few hundred still stars far behind.
    const n = 420, arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) { arr[i * 3] = (rand(i) - 0.5) * 26; arr[i * 3 + 1] = (rand(i + 500) - 0.5) * 15; arr[i * 3 + 2] = -7 - rand(i + 900) * 4; }
    const sg = new BufferGeometry(); sg.setAttribute("position", new BufferAttribute(arr, 3));
    const root = new Group(); root.add(new Points(sg, new PointsMaterial({ color: ctx.c.text, size: 0.028, transparent: true, opacity: 0.55, depthWrite: false })), g);
    spin.rotation.order = "XYZ";
    return {
      root, place(wide) { g.position.set(wide ? 1.75 : 0, wide ? -0.15 : 0, 0); g.scale.setScalar(wide ? 1.12 : 0.95); },
      update(t, p) {
        time.value = t; spin.rotation.y = -2.55 + t * 0.06 + p.x * 0.35; spin.rotation.x = 0.28 + p.y * 0.15;
      },
    };
  },

  /** The site's photo behind a sheet of ribbed glass: each rib bends it, and the light runs across as you move. */
  haze(ctx) {
    const pic = photo(ctx, 0);
    const s = fullStage({ ...pic, bg: { value: ctx.c.bg } }, `uniform sampler2D map; uniform vec2 size; uniform float has; uniform vec3 bg;
      void main(){
        float aspect = stage.x / stage.y, ribs = max(9.0, 24.0 * aspect / 1.45);
        // The glass covers part of the picture and slides slowly; beyond its edge the photo is perfectly clear.
        float edge = 0.70 + 0.035 * sin(t * 0.22) + m.x * 0.05;
        float glass = smoothstep(edge + 0.0012, edge - 0.0012, vUv.x);
        float x = vUv.x * ribs, f = fract(x) - 0.5, bow = f * 2.0;
        vec2 uv = cover(vUv, size, 1.10 + scroll * 0.1) - vec2(m.x, -m.y) * 0.014 + vec2(0.0, 0.006 * sin(t * 0.17));
        float bend = bow * abs(bow) * 0.050 + bow * 0.030;
        vec2 g = uv + vec2(bend, 0.0) * glass;
        vec3 clear = texture2D(map, clamp(uv, 0.002, 0.998)).rgb;
        // A little frost, and colour splitting towards the edge of each rib, as thick glass does.
        vec3 col = vec3(texture2D(map, clamp(g + vec2(bend * 0.10, 0.0), 0.002, 0.998), 1.6).r, texture2D(map, clamp(g, 0.002, 0.998), 1.6).g, texture2D(map, clamp(g - vec2(bend * 0.10, 0.0), 0.002, 0.998), 1.6).b);
        float shine = pow(max(0.0, 1.0 - abs(bow + 0.45 - m.x * 0.35)), 7.0) * 0.20, dark = smoothstep(0.70, 1.0, abs(bow)) * 0.22;
        float sweep = exp(-pow((vUv.x - fract(t * 0.045) * 1.6 + 0.3 + vUv.y * 0.12) * 7.0, 2.0)) * 0.16;
        col = col * (1.0 - dark) + shine + sweep;
        col = mix(clear, col, glass);
        float lip = (vUv.x - edge) * stage.x; // the polished edge of the sheet, and the shadow it casts
        col += vec3(0.55) * smoothstep(3.0, 0.0, abs(lip + 2.0)); col *= 1.0 - 0.30 * smoothstep(34.0, 0.0, lip) * step(0.0, lip);
        gl_FragColor = vec4(mix(bg, col, has), 1.0);
        #include <colorspace_fragment>
      }`);
    return { root: s.mesh, update: s.update, resize: s.resize };
  },
};

function start(section) {
  const stage = section.querySelector(".h3d-stage");
  const canvas = section.querySelector(".h3d-canvas");
  const kind = section.getAttribute("data-scene");
  if (!stage || !canvas || !SCENES[kind]) return;
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, antialias: !small && !thumb, alpha: true, powerPreference: small || thumb ? "low-power" : "high-performance" }); } catch { return; } // keep the poster
  let ratio = thumb ? 0.6 : Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
  renderer.setPixelRatio(ratio);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  const c = {
    primary: themeColor(section, "--primary", "#222"), accent: themeColor(section, "--accent", "#888"),
    text: themeColor(section, "--text", "#111"), surface: themeColor(section, "--surface", "#eee"), bg: themeColor(section, "--bg", "#fff"),
  };
  let images = [];
  // Only web image addresses (same site, or the platform's absolute URLs in exports) are drawn as textures.
  const webUrl = (u) => { try { return /^https?:$/.test(new URL(u, location.href).protocol); } catch { return false; } };
  try { images = JSON.parse(section.getAttribute("data-images") || "[]").filter((u) => typeof u === "string" && webUrl(u)).slice(0, 8); } catch { images = []; }
  const label = (section.getAttribute("data-label") || "").slice(0, 80);
  let titles = [];
  try { titles = JSON.parse(section.getAttribute("data-titles") || "[]").filter((x) => typeof x === "string" && x.trim()).slice(0, 3).map((x) => x.slice(0, 70)); } catch { titles = []; }
  const font = getComputedStyle(section.querySelector("h1") || section).fontFamily || "Georgia, serif";
  let dirty = true;
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  studio(renderer, scene, c);
  let kick = () => {};
  // Our own pictures sit next to this script, which also works from a downloaded copy of the site.
  const asset = (path) => new URL(path, import.meta.url).href;
  const s = SCENES[kind]({ c, images, label, titles, font, asset, invalidate: () => { dirty = true; kick(); } });
  if (s.fog) scene.fog = new Fog(c.bg, s.fog[0], s.fog[1]);
  scene.add(s.root);
  // Soft shadows pooled under the objects on an invisible floor give them real weight (desktop only).
  // They come from a light almost straight above, so they stay under the object and never reach the
  // edge of the stage; the floor only shows shadow, never a surface.
  if (s.ground !== undefined && !small && !thumb) {
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = VSMShadowMap;
    renderer.shadowMap.autoUpdate = false; // redrawn every third frame: too soft for the eye to tell
    const top = new DirectionalLight(0xffffff, 0.35); top.position.set(0.6, 9, 1.6); scene.add(top);
    top.castShadow = true; top.shadow.mapSize.set(1024, 1024); top.shadow.radius = 14; top.shadow.blurSamples = 20; top.shadow.bias = -0.0008;
    Object.assign(top.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
    s.root.traverse((o) => { if (o.isMesh && !o.userData.flat) { o.castShadow = true; o.receiveShadow = true; } });
    const floor = new Mesh(new PlaneGeometry(40, 40), new ShadowMaterial({ opacity: 0.2 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = s.ground; floor.receiveShadow = true; scene.add(floor);
  }
  const camY = s.cam?.y ?? 0, camZ = s.cam?.z ?? 5.4, lookY = s.lookY ?? 0;
  camera.position.set(0, camY, camZ); camera.lookAt(0, lookY, 0);

  const resize = () => {
    const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    // Keep the object comfortably in frame on tall phone screens.
    camera.fov = w / h < 0.8 ? 52 : 38; camera.updateProjectionMatrix(); dirty = true;
    // On wide screens, move scenes that sit behind the text towards the right so the name stays clear.
    if (s.shiftX) s.root.position.x = w / h > 1.15 ? s.shiftX : 0;
    s.place?.(w / h > 1.15); s.resize?.(w, h, ratio);
  };
  new ResizeObserver(resize).observe(stage); resize();

  const pointer = new Vector2(), target = new Vector2();
  let lastMove = -1e9;
  window.addEventListener("pointermove", (e) => { if (reduceMotion) return; lastMove = performance.now(); target.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });

  // Scene time only advances while the scene is animating, so pausing freezes it exactly where it is.
  let last = 0;
  let time = reduceMotion ? 2.5 : 0;
  let visible = false, raf = 0, shown = false, scroll = 0, paused = false, lost = false;
  const animating = () => !reduceMotion && !paused && !lost;
  // Smoothness comes first: when frames arrive late, draw at a lower sharpness, up to three times. If that did
  // not help (a phone saving battery holds every page to 30 frames a second), put the sharpness back and stop.
  let frames = 0, slowSum = 0, slowCount = 0, lowered = 0, before = 0;
  const keepSmooth = (dt) => {
    if (lowered < 0 || dt >= 0.1 || time < 1) return;
    slowSum += dt; if (++slowCount < 45) return;
    const avg = slowSum / slowCount; slowSum = 0; slowCount = 0;
    if (before && avg > before * 0.92) { ratio /= 0.78; lowered = -1; }
    else if (avg > 0.021 && lowered < 3) { before = avg; ratio *= 0.78; lowered++; }
    else { before = 0; return; }
    renderer.setPixelRatio(ratio); s.resize?.(stage.clientWidth || 1, stage.clientHeight || 1, ratio);
  };
  const frame = () => {
    raf = 0;
    if (lost) return;
    const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (animating()) { time += dt; keepSmooth(dt); }
    const step = animating() ? dt * 60 : 1; // 1 on a 60 Hz screen, so motion has the same speed on every screen
    const ease = (k) => 1 - Math.pow(1 - k, step);
    const t = time;
    // With no cursor (phones, thumbnails, or a resting mouse) the view drifts on its own, so it never looks frozen.
    if (animating() && (thumb || performance.now() - lastMove > 2500)) target.set(Math.sin(t * 0.35) * 0.55, Math.cos(t * 0.27) * 0.3);
    pointer.x = MathUtils.lerp(pointer.x, target.x, ease(0.06)); pointer.y = MathUtils.lerp(pointer.y, target.y, ease(0.06));
    // How far the hero has scrolled out of view: 0 at the top of the page, 1 once it has gone.
    const box = section.getBoundingClientRect();
    scroll = MathUtils.lerp(scroll, MathUtils.clamp(-box.top / (box.height || 1), 0, 1), ease(0.1));
    s.update(t, pointer, scroll, step, camera);
    // Real parallax: the camera itself moves with the pointer, pulls back as the page scrolls,
    // and flies in over the first two seconds.
    const intro = 1 - easeOut(Math.min(1, t / 2.4));
    camera.position.set(pointer.x * 0.5, camY - pointer.y * 0.3 + scroll * 0.5 + intro * 0.6, camZ + scroll * 1.4 + intro * 2.6);
    camera.lookAt(0, lookY, 0);
    if (frames++ % 3 === 0 || !animating()) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    if (!shown) { shown = true; section.classList.add("is-live"); }
    dirty = false;
    if (visible && animating()) raf = requestAnimationFrame(frame);
  };
  // Start the loop if it should run (never twice), or draw one still frame when something changed.
  kick = () => {
    if (!visible || lost) return;
    if (animating()) { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    else if (dirty || !shown) frame();
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible && raf) { cancelAnimationFrame(raf); raf = 0; }
    kick();
  }, { threshold: 0.05 }).observe(section);

  // A visible, keyboard-accessible pause button (WCAG 2.2.2). Not shown in gallery cards or with reduced motion.
  const pause = section.querySelector(".h3d-pause");
  const syncButton = () => {
    if (!pause) return;
    pause.hidden = thumb || reduceMotion;
    pause.setAttribute("aria-pressed", String(paused));
    pause.textContent = paused ? "Play motion" : "Pause motion";
  };
  pause?.addEventListener("click", () => { paused = !paused; if (paused && raf) { cancelAnimationFrame(raf); raf = 0; } dirty = true; syncButton(); kick(); });
  syncButton();
  scenesRunning.push(() => { if (reduceMotion && raf) { cancelAnimationFrame(raf); raf = 0; } syncButton(); dirty = true; kick(); });

  // If the graphics context is lost, show the poster again until a frame has been drawn after recovery.
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost = true; shown = false; section.classList.remove("is-live");
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  });
  canvas.addEventListener("webglcontextrestored", () => { lost = false; dirty = true; kick(); });
  // Free GPU memory when the page goes away (gallery cards are removed and re-added as they scroll).
  // A page the browser keeps for the Back button is only paused, and carries on when it is shown again.
  window.addEventListener("pagehide", (e) => { if (raf) { cancelAnimationFrame(raf); raf = 0; } if (!e.persisted) renderer.dispose(); });
  window.addEventListener("pageshow", (e) => { if (e.persisted) { dirty = true; kick(); } });
}

motionQuery.addEventListener?.("change", (e) => { reduceMotion = e.matches; for (const update of scenesRunning) update(); });

function boot() { document.querySelectorAll("section.h3d[data-scene]").forEach((el) => { try { start(el); } catch { /* keep the poster */ } }); }
if ("requestIdleCallback" in window) requestIdleCallback(boot, { timeout: 1200 }); else setTimeout(boot, 300);
