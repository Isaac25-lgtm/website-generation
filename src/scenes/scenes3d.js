// ImprintSites 3D hero scenes (owner, 28 Nov 2026): real-time 3D for personal-site templates.
// Our own code on top of three.js (MIT, bundled by scripts/build-scenes.mjs into public/vendor/scenes3d.js).
//
// Every scene is procedural (no downloaded models) and takes its colours from the site's theme variables.
// Rules: start only when the hero is on screen, pause when it is not, keep phones light, honour
// prefers-reduced-motion with a single still frame, and keep the poster image if WebGL is unavailable.

import {
  ACESFilmicToneMapping, AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Clock, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group,
  IcosahedronGeometry, MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, OctahedronGeometry,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Points, PointsMaterial, Scene, SRGBColorSpace, TextureLoader, TorusGeometry,
  TorusKnotGeometry, Vector2, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const small = matchMedia("(max-width: 700px)").matches || (navigator.hardwareConcurrency || 8) <= 4;

/** Read a theme colour (CSS custom property) from the hero element. */
function themeColor(el, name, fallback) {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  try { return new Color(v || fallback); } catch { return new Color(fallback); }
}

/** Cheap smooth noise: a few layered sines (good enough for organic motion, no allocation). */
function wave(x, y, z, t) {
  return Math.sin(x * 1.7 + t) * 0.5 + Math.sin(y * 2.3 + t * 1.3) * 0.3 + Math.sin(z * 1.9 - t * 0.8) * 0.4 + Math.sin((x + y + z) * 1.1 + t * 0.6) * 0.25;
}

function environment(renderer, scene) {
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
}

function lights(scene, c) {
  scene.add(new AmbientLight(0xffffff, 0.35));
  const key = new DirectionalLight(0xffffff, 2.2); key.position.set(3, 4, 5); scene.add(key);
  const rim = new DirectionalLight(c.accent.clone().lerp(new Color(0xffffff), 0.4), 1.6); rim.position.set(-4, -2, -3); scene.add(rim);
}

// ── Scenes. Each returns { root, update(t, pointer) } and may adjust the camera. ──

const SCENES = {
  /** A soft, slowly breathing orb. */
  orb(ctx) {
    const geo = new IcosahedronGeometry(1.45, small ? 18 : 40);
    const base = geo.attributes.position.array.slice();
    const mat = new MeshPhysicalMaterial({ color: ctx.c.accent, roughness: 0.28, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.2 });
    const mesh = new Mesh(geo, mat);
    const pos = geo.attributes.position;
    return {
      root: mesh,
      update(t, p) {
        for (let i = 0; i < pos.count; i++) {
          const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
          const k = 1 + 0.085 * wave(x, y, z, t * 0.9);
          pos.setXYZ(i, x * k, y * k, z * k);
        }
        pos.needsUpdate = true; geo.computeVertexNormals();
        mesh.rotation.y = t * 0.12 + p.x * 0.4; mesh.rotation.x = p.y * 0.3;
      },
    };
  },

  /** A glossy knot that turns towards the cursor. */
  knot(ctx) {
    const mesh = new Mesh(new TorusKnotGeometry(1, 0.32, small ? 140 : 260, small ? 20 : 36), new MeshPhysicalMaterial({ color: ctx.c.primary, roughness: 0.18, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.12 }));
    return { root: mesh, update(t, p) { mesh.rotation.x = t * 0.18 + p.y * 0.5; mesh.rotation.y = t * 0.25 + p.x * 0.7; } };
  },

  /** Three gyroscope rings around a small core. */
  rings(ctx) {
    const g = new Group();
    const mat = (col, m) => new MeshStandardMaterial({ color: col, roughness: 0.25, metalness: m });
    const rings = [1.6, 1.25, 0.9].map((r, i) => { const ring = new Mesh(new TorusGeometry(r, 0.045 + i * 0.01, 24, small ? 90 : 180), mat(i === 1 ? ctx.c.accent : ctx.c.text, 0.85)); g.add(ring); return ring; });
    g.add(new Mesh(new IcosahedronGeometry(0.42, 4), mat(ctx.c.accent, 0.3)));
    return {
      root: g,
      update(t, p) {
        rings[0].rotation.x = t * 0.35; rings[0].rotation.y = t * 0.2;
        rings[1].rotation.y = t * 0.45; rings[1].rotation.z = t * 0.15;
        rings[2].rotation.x = -t * 0.55; rings[2].rotation.z = t * 0.3;
        g.rotation.y = p.x * 0.5; g.rotation.x = p.y * 0.35;
      },
    };
  },

  /** A field of points rolling like a calm sea; the cursor lifts it. */
  field(ctx) {
    const cols = small ? 70 : 130, rows = small ? 44 : 80;
    const n = cols * rows;
    const arr = new Float32Array(n * 3);
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const i = (r * cols + q) * 3; arr[i] = (q / (cols - 1) - 0.5) * 9; arr[i + 2] = (r / (rows - 1) - 0.5) * 6; }
    const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(arr, 3));
    const pts = new Points(geo, new PointsMaterial({ color: ctx.c.accent, size: small ? 0.045 : 0.032, sizeAttenuation: true, transparent: true, opacity: 0.9 }));
    pts.rotation.x = -0.9; pts.position.y = -0.6;
    return {
      root: pts,
      cam: { z: 5.2, y: 0.4 },
      update(t, p) {
        for (let i = 0; i < n; i++) {
          const x = arr[i * 3], z = arr[i * 3 + 2];
          const d = Math.hypot(x - p.x * 4, z + p.y * 3);
          arr[i * 3 + 1] = Math.sin(x * 0.9 + t * 0.9) * 0.18 + Math.cos(z * 1.2 + t * 0.7) * 0.16 + Math.max(0, 1.2 - d) * 0.45;
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  },

  /** A ring of photographs turning in space (uses the site's own project images). */
  gallery(ctx) {
    const g = new Group();
    const urls = ctx.images.length ? ctx.images : [];
    const count = Math.max(6, Math.min(urls.length * 2, 10));
    const loader = new TextureLoader();
    const radius = 3.1;
    for (let i = 0; i < count; i++) {
      const mat = new MeshBasicMaterial({ color: ctx.c.surface, side: DoubleSide, toneMapped: false });
      if (urls.length) loader.load(urls[i % urls.length], (tex) => { tex.colorSpace = SRGBColorSpace; mat.map = tex; mat.color.set(0xffffff); mat.needsUpdate = true; ctx.invalidate(); });
      const plane = new Mesh(new PlaneGeometry(1.45, 1.05), mat);
      const a = (i / count) * Math.PI * 2;
      plane.position.set(Math.sin(a) * radius, Math.sin(i * 1.7) * 0.25, Math.cos(a) * radius);
      plane.lookAt(0, plane.position.y, 0); plane.rotateY(Math.PI);
      g.add(plane);
    }
    return { root: g, cam: { z: 6.4, y: 0.9 }, lookY: 0, shiftX: 2.6, update(t, p) { g.rotation.y = t * 0.12 + p.x * 0.6; g.rotation.x = p.y * 0.12; } };
  },

  /** Soft rounded blocks floating in a loose grid. */
  blocks(ctx) {
    const g = new Group();
    const palette = [ctx.c.primary, ctx.c.accent, ctx.c.surface, ctx.c.text];
    const items = [];
    const geo = new RoundedBoxGeometry(0.62, 0.62, 0.62, 4, 0.14);
    for (let i = 0; i < 9; i++) {
      const m = new Mesh(geo, new MeshStandardMaterial({ color: palette[i % palette.length], roughness: 0.35, metalness: 0.1 }));
      m.position.set(((i % 3) - 1) * 0.95, (Math.floor(i / 3) - 1) * 0.95, 0);
      m.userData.seed = i * 1.37;
      g.add(m); items.push(m);
    }
    return {
      root: g,
      update(t, p) {
        for (const m of items) { const s = m.userData.seed; m.position.z = Math.sin(t * 0.8 + s) * 0.35; m.rotation.x = Math.sin(t * 0.5 + s) * 0.5 + p.y * 0.6; m.rotation.y = Math.cos(t * 0.4 + s) * 0.5 + p.x * 0.8; }
        g.rotation.z = Math.sin(t * 0.2) * 0.08;
      },
    };
  },

  /** A wireframe landscape drifting towards you, like flying over contour lines. */
  terrain(ctx) {
    const seg = small ? 46 : 80;
    const geo = new PlaneGeometry(16, 16, seg, seg);
    const pos = geo.attributes.position;
    const mesh = new Mesh(geo, new MeshBasicMaterial({ color: ctx.c.accent, wireframe: true, transparent: true, opacity: 0.55 }));
    mesh.rotation.x = -Math.PI / 2.25; mesh.position.y = -1.3;
    return {
      root: mesh,
      cam: { z: 5, y: 0.6 },
      update(t, p) {
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i) + t * 0.6;
          pos.setZ(i, Math.sin(x * 0.55) * Math.cos(y * 0.45) * 0.8 + Math.sin(x * 1.3 + y * 0.9) * 0.22);
        }
        pos.needsUpdate = true;
        mesh.rotation.z = p.x * 0.15;
      },
    };
  },

  /** Glass shapes floating over soft colour bands (true refraction on capable screens). */
  glass(ctx) {
    const g = new Group();
    const back = document.createElement("canvas"); back.width = 512; back.height = 512;
    const b = back.getContext("2d");
    const grad = b.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, "#" + ctx.c.surface.getHexString()); grad.addColorStop(0.5, "#" + ctx.c.accent.getHexString()); grad.addColorStop(1, "#" + ctx.c.primary.getHexString());
    b.fillStyle = grad; b.fillRect(0, 0, 512, 512);
    b.globalAlpha = 0.18; b.fillStyle = "#" + ctx.c.text.getHexString();
    for (let i = 0; i < 9; i++) b.fillRect(0, i * 60, 512, 18);
    const tex = new CanvasTexture(back); tex.colorSpace = SRGBColorSpace;
    const bg = new Mesh(new PlaneGeometry(14, 9), new MeshBasicMaterial({ map: tex, toneMapped: false })); bg.position.z = -3; g.add(bg);
    const glassMat = small
      ? new MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.55 })
      : new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transmission: 1, thickness: 1.1, ior: 1.45 });
    const shapes = [new Mesh(new IcosahedronGeometry(0.9, 1), glassMat), new Mesh(new TorusGeometry(0.7, 0.28, 32, 96), glassMat), new Mesh(new OctahedronGeometry(0.65), glassMat), new Mesh(new CylinderGeometry(0.4, 0.4, 1.2, 48), glassMat)];
    const spots = [[-1.6, 0.4, 0], [1.4, 0.7, -0.4], [0.4, -0.9, 0.6], [-0.4, 1.3, -0.8]];
    shapes.forEach((m, i) => { m.position.set(...spots[i]); g.add(m); });
    return {
      root: g,
      shiftX: 1.5,
      update(t, p) {
        shapes.forEach((m, i) => { m.rotation.x = t * (0.2 + i * 0.07); m.rotation.y = t * (0.25 + i * 0.05); m.position.y = spots[i][1] + Math.sin(t * 0.7 + i) * 0.15; });
        g.rotation.y = p.x * 0.25; g.rotation.x = p.y * 0.15;
      },
    };
  },
};

function start(section) {
  const stage = section.querySelector(".h3d-stage");
  const canvas = section.querySelector(".h3d-canvas");
  const kind = section.getAttribute("data-scene");
  if (!stage || !canvas || !SCENES[kind]) return;
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, antialias: !small, alpha: true, powerPreference: "low-power" }); } catch { return; } // keep the poster
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  const c = {
    primary: themeColor(section, "--primary", "#222"), accent: themeColor(section, "--accent", "#888"),
    text: themeColor(section, "--text", "#111"), surface: themeColor(section, "--surface", "#eee"),
  };
  let images = [];
  try { images = JSON.parse(section.getAttribute("data-images") || "[]").filter((u) => typeof u === "string").slice(0, 8); } catch { images = []; }
  let dirty = true;
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  environment(renderer, scene); lights(scene, c);
  const s = SCENES[kind]({ c, images, invalidate: () => { dirty = true; } });
  scene.add(s.root);
  camera.position.set(0, s.cam?.y ?? 0, s.cam?.z ?? 5.4);
  camera.lookAt(0, s.lookY ?? 0, 0);

  const resize = () => {
    const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    // Keep the object comfortably in frame on tall phone screens.
    camera.fov = w / h < 0.8 ? 52 : 38; camera.updateProjectionMatrix(); dirty = true;
    // On wide screens, move scenes that sit behind the text towards the right so the name stays clear.
    if (s.shiftX) s.root.position.x = w / h > 1.15 ? s.shiftX : 0;
  };
  new ResizeObserver(resize).observe(stage); resize();

  const pointer = new Vector2(), target = new Vector2();
  if (!reduceMotion) window.addEventListener("pointermove", (e) => { target.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });

  const clock = new Clock();
  let visible = false, raf = 0, shown = false;
  const frame = () => {
    raf = 0;
    const t = reduceMotion ? 1.2 : clock.getElapsedTime();
    pointer.x = MathUtils.lerp(pointer.x, target.x, 0.06); pointer.y = MathUtils.lerp(pointer.y, target.y, 0.06);
    s.update(t, pointer);
    renderer.render(scene, camera);
    if (!shown) { shown = true; section.classList.add("is-live"); }
    dirty = false;
    if (visible && !reduceMotion) raf = requestAnimationFrame(frame);
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
    if (reduceMotion && visible) {
      // One still frame, plus redraws when textures arrive.
      const redraw = () => { if (dirty) frame(); if (visible) setTimeout(redraw, 500); };
      redraw();
    }
  }, { threshold: 0.05 }).observe(section);
}

function boot() { document.querySelectorAll("section.h3d[data-scene]").forEach((el) => { try { start(el); } catch { /* keep the poster */ } }); }
if ("requestIdleCallback" in window) requestIdleCallback(boot, { timeout: 1200 }); else setTimeout(boot, 300);
