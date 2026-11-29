// ImprintSites 3D hero scenes (owner, 28 Nov 2026): real-time 3D for personal-site templates.
// Our own code on top of three.js (MIT, bundled by scripts/build-scenes.mjs into public/vendor/scenes3d.js).
//
// Every scene is procedural (no downloaded models) and takes its colours from the site's theme variables.
// Rules: start only when the hero is on screen, pause when it is not, keep phones light, honour
// prefers-reduced-motion with a single still frame, and keep the poster image if WebGL is unavailable.

import {
  ACESFilmicToneMapping, AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Clock, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, FrontSide, Group, ShadowMaterial, VSMShadowMap,
  IcosahedronGeometry, Line, LineBasicMaterial, MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, OctahedronGeometry,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Points, PointsMaterial, QuadraticBezierCurve3, RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace,
  TextureLoader, TorusGeometry, TorusKnotGeometry, Vector2, Vector3, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// Reduced motion is followed live: switching it on mid-visit stops every scene, switching it off restarts them.
const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
let reduceMotion = motionQuery.matches;
const scenesRunning = [];
const small = matchMedia("(max-width: 700px)").matches || (navigator.hardwareConcurrency || 8) <= 4;
/** A live gallery-card thumbnail (`?live=1`): drawn small, so keep the resolution low and skip shadows. */
const thumb = new URLSearchParams(location.search).get("live") === "1";
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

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
  return key;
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

/** Map the pointer to a world x across a side-by-side stage (the right ~58% of the window on desktop). */
const stageX = (p, half) => ((p.x + 0.16) / 1.16 * 2 - 1) * half;

const latLon = (lat, lon, r) => {
  const phi = (90 - lat) * Math.PI / 180, th = (lon + 180) * Math.PI / 180;
  return new Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
};

// ── Scenes. Each returns { root, update(t, pointer, scroll) } and may adjust the camera. ──
// Optional fields: cam {z, y}, lookY, shiftX (move right on wide screens), fog [near, far].

const SCENES = {
  /** A soft, slowly breathing orb. */
  orb(ctx) {
    const geo = new IcosahedronGeometry(1.45, small ? 18 : 40);
    const base = geo.attributes.position.array.slice();
    const mat = new MeshPhysicalMaterial({ color: ctx.c.accent, roughness: 0.28, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.2 });
    const mesh = new Mesh(geo, mat);
    const pos = geo.attributes.position;
    return {
      root: mesh, ground: -1.85,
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
      root: g, ground: -1.75,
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

  // ── Batch 2 (29 Nov 2026): personal ──

  /** A faceted form with an iridescent, oil-on-water finish. */
  iris(ctx) {
    const mat = new MeshPhysicalMaterial({
      color: ctx.c.accent.clone().lerp(new Color(0xffffff), 0.35), roughness: 0.12, metalness: 0.55, flatShading: true,
      iridescence: 1, iridescenceIOR: 2.0, iridescenceThicknessRange: [300, 1200], clearcoat: 1, clearcoatRoughness: 0.06,
    });
    const mesh = new Mesh(new IcosahedronGeometry(1.35, 1), mat);
    const warm = new DirectionalLight(new Color(0xffc2a6), 1.4); warm.position.set(-3, 2, 2); mesh.add(warm);
    return { root: mesh, ground: -1.8, update(t, p) { mesh.rotation.x = t * 0.14 + p.y * 0.4; mesh.rotation.y = t * 0.2 + p.x * 0.6; mesh.position.y = Math.sin(t * 0.6) * 0.08; } };
  },

  /** A liquid-metal blob that ripples and reflects the room around it. */
  blob(ctx) {
    const geo = new IcosahedronGeometry(1.3, small ? 24 : 48);
    const base = geo.attributes.position.array.slice();
    const pos = geo.attributes.position;
    const mesh = new Mesh(geo, new MeshPhysicalMaterial({ color: ctx.c.text.clone().lerp(new Color(0xffffff), 0.8), metalness: 1, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.4 }));
    return {
      root: mesh, ground: -1.85,
      update(t, p) {
        for (let i = 0; i < pos.count; i++) {
          const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2];
          const k = 1 + 0.15 * wave(x * 1.5, y * 1.5, z * 1.5, t * 1.05) + 0.045 * wave(x * 3.8, y * 3.8, z * 3.8, t * 1.6);
          pos.setXYZ(i, x * k, y * k, z * k);
        }
        pos.needsUpdate = true; geo.computeVertexNormals();
        mesh.rotation.y = t * 0.1 + p.x * 0.5; mesh.rotation.x = p.y * 0.35;
        mesh.position.set(p.x * 0.15, -p.y * 0.15, 0);
      },
    };
  },

  /** The site's photos on a slowly turning helix; scrolling winds it further. */
  spiral(ctx) {
    const g = new Group();
    const n = small ? 10 : 16;
    const mats = photoMaterials(ctx, n);
    const geo = new PlaneGeometry(1.15, 0.82);
    const items = mats.map((m) => { const mesh = new Mesh(geo, m); g.add(mesh); return mesh; });
    return {
      root: g, cam: { z: 7.2, y: 0.2 }, shiftX: 2.9,
      update(t, p, sc) {
        const turn = t * 0.12 + sc * 2.2 + p.x * 0.4;
        items.forEach((m, i) => {
          const a = i * 0.62 + turn, r = 2.3 + Math.sin(t * 0.4 + i * 0.5) * 0.15;
          m.position.set(Math.sin(a) * r, (i - (n - 1) / 2) * 0.36 + Math.sin(t * 0.5 + i) * 0.04, Math.cos(a) * r);
          m.rotation.set(0, a, 0);
        });
        g.rotation.x = 0.12 + p.y * 0.1;
      },
    };
  },

  /** Books (or records) standing on a shelf; the one nearest the cursor slides forward. */
  shelf(ctx) {
    const g = new Group();
    const n = 5, W = 0.78, H = 1.12, D = 0.14, gap = 0.84;
    const palette = [ctx.c.primary, ctx.c.accent, ctx.c.text, ctx.c.surface];
    const photos = photoMaterials(ctx, n);
    const geo = new BoxGeometry(W, H, D);
    const books = [];
    for (let i = 0; i < n; i++) {
      const side = new MeshStandardMaterial({ color: palette[i % palette.length], roughness: 0.6 });
      const face = ctx.images.length && i % 3 !== 1 ? photos[i] : side;
      const b = new Mesh(geo, [side, side, side, side, face, side]);
      const x = (i - (n - 1) / 2) * gap;
      b.position.set(x, H / 2 - 0.6, 0);
      b.userData = { x };
      if (i === n - 1) { b.rotation.z = -0.14; b.position.x += 0.06; }
      g.add(b); books.push(b);
    }
    const plank = new Mesh(new BoxGeometry(n * gap + 0.5, 0.08, 0.5), new MeshStandardMaterial({ color: ctx.c.text, roughness: 0.5 }));
    plank.position.y = -0.64; g.add(plank);
    const root = new Group(); root.add(g); g.position.x = 0.35;
    return {
      root, cam: { z: 7, y: 0.5 }, lookY: 0, ground: -0.68,
      update(t, p) {
        // The stage covers roughly the right 58% of the window on desktop.
        const cx = ((p.x + 0.16) / 1.16 * 2 - 1) * (n * gap / 2);
        for (const b of books) {
          const pull = Math.max(0, 1 - Math.abs(b.userData.x - cx) / 0.8);
          b.position.z = MathUtils.lerp(b.position.z, pull * 0.45, 0.12);
          b.position.y = MathUtils.lerp(b.position.y, H / 2 - 0.6 + pull * 0.12, 0.12);
          b.rotation.y = MathUtils.lerp(b.rotation.y, (cx - b.userData.x) * 0.1 + Math.sin(t * 0.5 + b.userData.x) * 0.04, 0.1);
        }
        g.rotation.y = -0.18 + p.x * 0.15; g.rotation.x = 0.05 + p.y * 0.06;
      },
    };
  },

  /** A photograph hanging like fabric: it sways, and bulges where the cursor passes. */
  cloth(ctx) {
    const sx = small ? 26 : 48, sy = small ? 20 : 36;
    const geo = new PlaneGeometry(3, 2.2, sx, sy);
    const pos = geo.attributes.position;
    const base = pos.array.slice();
    const mesh = new Mesh(geo, photoMaterials(ctx, 1, true)[0]);
    return {
      root: mesh,
      update(t, p) {
        const hx = p.x * 1.8, hy = -p.y * 1.3;
        for (let i = 0; i < pos.count; i++) {
          const x = base[i * 3], y = base[i * 3 + 1];
          const hang = (1.1 - y) / 2.2; // pinned at the top, freer at the bottom
          const d2 = (x - hx) ** 2 + (y - hy) ** 2;
          pos.setZ(i, (Math.sin(x * 1.6 + t * 1.2) * 0.09 + Math.sin(y * 1.4 + t * 0.9) * 0.07 + Math.sin((x + y) * 2.4 - t * 1.5) * 0.03) * hang + Math.exp(-d2 * 2.2) * 0.28);
        }
        pos.needsUpdate = true; geo.computeVertexNormals();
        mesh.rotation.y = -0.18 + p.x * 0.22; mesh.rotation.x = p.y * 0.08;
      },
    };
  },

  /** Soft shapes floating in a loose cloud; the cursor pushes them and they drift back. */
  push(ctx) {
    const g = new Group();
    const n = small ? 12 : 20;
    const palette = [ctx.c.primary, ctx.c.accent, ctx.c.surface, ctx.c.text];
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
      update(t, p) {
        // The stage is the right-hand part of the window on desktop.
        cur.set(((p.x + 0.16) / 1.16 * 2 - 1) * 2.2, -p.y * 2.3, 0);
        for (const m of items) {
          const u = m.userData, d = m.position.distanceTo(cur);
          if (d < 1.5) u.v.addScaledVector(tmp.copy(m.position).sub(cur).normalize(), ((1.5 - d) / 1.5) * 0.035);
          u.v.addScaledVector(tmp.copy(u.home).sub(m.position), 0.012).multiplyScalar(0.9);
          m.position.add(u.v); m.position.y += Math.sin(t * 0.8 + u.s) * 0.002;
          m.rotation.x += u.v.y * 0.8 + 0.002; m.rotation.y += u.v.x * 0.8 + 0.003;
        }
      },
    };
  },

  /** Thousands of particles drifting along an invisible current; the cursor parts them. */
  flow(ctx) {
    const n = small ? 2400 : 6500;
    const arr = new Float32Array(n * 3), col = new Float32Array(n * 3), life = new Float32Array(n);
    const reset = (i, any) => { arr[i * 3] = any ? (Math.random() - 0.5) * 9 : -4.6 + Math.random() * 0.4; arr[i * 3 + 1] = (Math.random() - 0.5) * 5; arr[i * 3 + 2] = (Math.random() - 0.5) * 2; life[i] = 150 + Math.random() * 250; };
    for (let i = 0; i < n; i++) {
      reset(i, true);
      const c = rand(i) < 0.3 ? ctx.c.text : ctx.c.accent;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(arr, 3)); geo.setAttribute("color", new BufferAttribute(col, 3));
    const pts = new Points(geo, new PointsMaterial({ vertexColors: true, size: small ? 0.05 : 0.038, transparent: true, opacity: 0.95, depthWrite: false }));
    return {
      root: pts, shiftX: 1.2,
      update(t, p) {
        const px = p.x * 4.5 - pts.position.x, py = -p.y * 2.5;
        for (let i = 0; i < n; i++) {
          const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
          const ang = Math.sin(x * 0.45 + t * 0.15) * 1.6 + Math.cos(y * 0.6 - t * 0.1) * 1.4 + Math.sin(z * 0.8) * 0.5;
          let vx = Math.cos(ang) * 0.012 + 0.006, vy = Math.sin(ang) * 0.012;
          const dx = x - px, dy = y - py, d2 = dx * dx + dy * dy;
          if (d2 < 1.2) { vx += dx * 0.012; vy += dy * 0.012; }
          arr[i * 3] = x + vx; arr[i * 3 + 1] = y + vy;
          life[i] -= 1;
          if (life[i] < 0 || Math.abs(arr[i * 3]) > 5 || Math.abs(arr[i * 3 + 1]) > 3) reset(i, false);
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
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
    const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace; tex.wrapS = RepeatWrapping; tex.repeat.x = 3;
    const S = small ? 160 : 320;
    const geo = new BufferGeometry();
    const pos = new Float32Array((S + 1) * 2 * 3), uv = new Float32Array((S + 1) * 2 * 2), idx = [];
    for (let i = 0; i <= S; i++) {
      uv.set([i / S, 0, i / S, 1], i * 4);
      if (i < S) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    geo.setAttribute("position", new BufferAttribute(pos, 3)); geo.setAttribute("uv", new BufferAttribute(uv, 2)); geo.setIndex(idx);
    const mesh = new Mesh(geo, new MeshBasicMaterial({ map: tex, side: DoubleSide, toneMapped: false }));
    const P = new Vector3(), Q = new Vector3(), T = new Vector3(), N = new Vector3(), B = new Vector3(), up = new Vector3(0, 1, 0), dir = new Vector3();
    const curve = (u, t, out) => out.set((u - 0.5) * 5 + 0.35, Math.sin(u * Math.PI * 2.2 + t * 0.5) * 0.95, Math.cos(u * Math.PI * 1.6 + t * 0.35) * 1.3);
    return {
      root: mesh, cam: { z: 6.4, y: 0 },
      update(t, p) {
        for (let i = 0; i <= S; i++) {
          const u = i / S;
          curve(u, t, P); curve(u + 0.002, t, Q);
          T.subVectors(Q, P).normalize(); N.crossVectors(T, up).normalize(); B.crossVectors(N, T);
          const tw = u * Math.PI * 3 + t * 0.4;
          dir.copy(B).multiplyScalar(Math.cos(tw)).addScaledVector(N, Math.sin(tw)).multiplyScalar(0.3);
          pos.set([P.x + dir.x, P.y + dir.y, P.z + dir.z, P.x - dir.x, P.y - dir.y, P.z - dir.z], i * 6);
        }
        geo.attributes.position.needsUpdate = true; geo.computeBoundingSphere();
        tex.offset.x = -t * 0.04;
        mesh.rotation.y = p.x * 0.3; mesh.rotation.x = p.y * 0.2;
      },
    };
  },

  // ── Batch 3 (29 Nov 2026): online stores ──

  /** The shop's product photos arranged on a slowly turning sphere. */
  sphere(ctx) {
    const g = new Group(), R = 1.8;
    const n = small ? 22 : 36;
    const mats = photoMaterials(ctx, n);
    const geo = new PlaneGeometry(0.52, 0.52);
    const out = new Vector3();
    for (let i = 0; i < n; i++) {
      const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963;
      mats[i].side = FrontSide;
      const m = new Mesh(geo, mats[i]);
      m.position.set(Math.cos(th) * r * R, y * R, Math.sin(th) * r * R);
      m.lookAt(out.copy(m.position).multiplyScalar(2));
      g.add(m);
    }
    return {
      root: g, cam: { z: 7, y: 0 }, shiftX: 2.1,
      update(t, p, sc) { g.rotation.y = t * 0.1 + p.x * 0.5 + sc * 1.5; g.rotation.x = 0.1 + p.y * 0.25; },
    };
  },

  /** Products standing on stone plinths of different heights; the one nearest the cursor lifts and turns. */
  plinth(ctx) {
    const g = new Group();
    const n = 4, gap = 1.05, base = -1.6;
    const mats = photoMaterials(ctx, n);
    const stone = new MeshStandardMaterial({ color: ctx.c.surface.clone().lerp(ctx.c.text, 0.07), roughness: 0.85 });
    const edge = new MeshStandardMaterial({ color: ctx.c.surface, roughness: 0.6 });
    const heights = [0.9, 1.45, 0.6, 1.15];
    const cards = [];
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * gap, z = (i % 2) * -0.5;
      const ped = new Mesh(new CylinderGeometry(0.42, 0.42, heights[i], 48), stone);
      ped.position.set(x, base + heights[i] / 2, z); g.add(ped);
      const card = new Mesh(new BoxGeometry(0.78, 0.78, 0.04), [edge, edge, edge, edge, mats[i], edge]);
      card.position.set(x, base + heights[i] + 0.45, z);
      card.userData = { x, y: card.position.y, s: i * 1.7 };
      g.add(card); cards.push(card);
    }
    return {
      root: g, cam: { z: 6.6, y: 0.4 }, lookY: -0.2, ground: -1.6,
      update(t, p) {
        const cx = stageX(p, (n * gap) / 2);
        for (const c of cards) {
          const lift = Math.max(0, 1 - Math.abs(c.userData.x - cx) / 0.7);
          c.position.y = MathUtils.lerp(c.position.y, c.userData.y + lift * 0.18 + Math.sin(t * 0.9 + c.userData.s) * 0.03, 0.1);
          c.rotation.y = MathUtils.lerp(c.rotation.y, Math.sin(t * 0.4 + c.userData.s) * 0.35 * (1 - lift), 0.08);
        }
        g.rotation.y = -0.12 + p.x * 0.12;
      },
    };
  },

  // ── Batch 2: business ──

  /** Dark towers with lit floors, standing in still water that mirrors them. */
  monolith(ctx) {
    const g = new Group(), world = new Group();
    const body = new MeshPhysicalMaterial({ color: ctx.c.surface.clone().lerp(ctx.c.text, 0.1), metalness: 0.7, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 });
    const lit = new MeshBasicMaterial({ color: ctx.c.accent, toneMapped: false });
    const floorGeo = new PlaneGeometry(1, 0.014);
    const tower = (w, h, d, x, z, seed) => {
      const tw = new Group();
      const b = new Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.03), body); b.position.y = h / 2; tw.add(b);
      for (let r = 1; r * 0.2 < h - 0.1; r++) {
        if (rand(seed + r) < 0.45) continue; // only some floors are lit
        const front = new Mesh(floorGeo, lit); front.scale.x = w * 0.86; front.position.set(0, r * 0.2, d / 2 + 0.003); tw.add(front);
        const side = new Mesh(floorGeo, lit); side.scale.x = d * 0.86; side.rotation.y = Math.PI / 2; side.position.set(w / 2 + 0.003, r * 0.2, 0); tw.add(side);
      }
      tw.position.set(x, 0, z); world.add(tw);
    };
    tower(1.0, 3.4, 1.0, 0, 0, 1); tower(0.7, 2.2, 0.7, -1.4, -1.3, 20); tower(0.8, 2.7, 0.8, 1.5, -1.7, 40); tower(0.55, 1.5, 0.55, -0.7, 1.1, 60);
    g.add(world);
    const mirror = world.clone(); mirror.scale.y = -1; g.add(mirror);
    const water = new Mesh(new PlaneGeometry(60, 60), new MeshBasicMaterial({ color: ctx.c.bg, transparent: true, opacity: 0.8, toneMapped: false }));
    water.rotation.x = -Math.PI / 2; water.position.y = 0.002; g.add(water);
    g.position.y = -1.4;
    return {
      root: g, cam: { z: 7.5, y: 0.7 }, lookY: -0.1, shiftX: 1.7, fog: [6, 20],
      update(t, p) { g.rotation.y = -0.55 + Math.sin(t * 0.08) * 0.25 + p.x * 0.18; },
    };
  },

  /** A mountain valley seen from a slow, low flight, fading into the morning haze. */
  valley(ctx) {
    const seg = small ? 50 : 90;
    const geo = new PlaneGeometry(32, 32, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const land = new Mesh(geo, new MeshStandardMaterial({ color: ctx.c.primary.clone().lerp(ctx.c.accent, 0.5), roughness: 0.95, flatShading: true }));
    const lake = new Mesh(new PlaneGeometry(32, 32), new MeshStandardMaterial({ color: ctx.c.accent.clone().lerp(ctx.c.bg, 0.35), roughness: 0.12, metalness: 0.4 }));
    lake.rotation.x = -Math.PI / 2; lake.position.y = 0.18;
    const g = new Group(); g.add(land, lake); g.position.y = -1.3;
    const h = (x, z) => Math.pow(Math.abs(x) / 6, 1.6) * 2.4 + Math.sin(x * 0.7 + z * 0.35) * 0.5 + Math.sin(z * 0.9 - x * 0.2) * 0.35 + Math.sin(x * 1.9 + z * 1.3) * 0.12;
    return {
      root: g, cam: { z: 6, y: 0.8 }, lookY: -0.5, fog: [8, 30],
      update(t, p) {
        const off = t * 0.7;
        for (let i = 0; i < pos.count; i++) pos.setY(i, h(pos.getX(i), pos.getZ(i) - off));
        pos.needsUpdate = true;
        g.rotation.y = p.x * 0.08;
      },
    };
  },

  /** A dotted globe with your locations marked and routes drawing themselves between them. */
  globe(ctx) {
    const g = new Group(), R = 1.4;
    const n = small ? 1000 : 2200, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963;
      arr[i * 3] = Math.cos(th) * r * R; arr[i * 3 + 1] = y * R; arr[i * 3 + 2] = Math.sin(th) * r * R;
    }
    const dg = new BufferGeometry(); dg.setAttribute("position", new BufferAttribute(arr, 3));
    g.add(new Points(dg, new PointsMaterial({ color: ctx.c.text, size: small ? 0.038 : 0.032, transparent: true, opacity: 0.7 })));
    g.add(new Mesh(new IcosahedronGeometry(R * 0.985, 5), new MeshBasicMaterial({ color: ctx.c.bg, toneMapped: false })));
    const cities = [[51.5, -0.1], [40.7, -74], [1.29, 103.8], [-1.29, 36.8], [35.7, 139.7], [-33.9, 151.2], [25.2, 55.3], [-23.5, -46.6]];
    const dot = new IcosahedronGeometry(0.04, 2), dotMat = new MeshBasicMaterial({ color: ctx.c.accent, toneMapped: false });
    for (const [la, lo] of cities) { const m = new Mesh(dot, dotMat); m.position.copy(latLon(la, lo, R * 1.005)); g.add(m); }
    const lineMat = new LineBasicMaterial({ color: ctx.c.accent, transparent: true, opacity: 0.9 });
    const arcs = [[0, 1], [0, 3], [0, 6], [6, 2], [2, 4], [2, 5], [1, 7], [3, 6]].map(([a, b], k) => {
      const A = latLon(...cities[a], R), Bv = latLon(...cities[b], R);
      const mid = A.clone().add(Bv).multiplyScalar(0.5).normalize().multiplyScalar(R * (1 + A.distanceTo(Bv) * 0.32));
      const geo = new BufferGeometry().setFromPoints(new QuadraticBezierCurve3(A, mid, Bv).getPoints(64));
      g.add(new Line(geo, lineMat));
      return { geo, off: k * 0.37 };
    });
    const root = new Group(); root.add(g); g.position.x = 0.3;
    return {
      root,
      update(t, p) {
        g.rotation.y = t * 0.12 + p.x * 0.5; g.rotation.x = 0.35 + p.y * 0.2;
        for (const a of arcs) {
          const ph = (t * 0.3 + a.off) % 2;
          if (ph < 1) a.geo.setDrawRange(0, Math.floor(ph * 65)); else { const s0 = Math.floor((ph - 1) * 65); a.geo.setDrawRange(s0, 65 - s0); }
        }
      },
    };
  },

  /** A soft, slowly moving wash of the brand's colours, with a fine film grain. */
  haze(ctx) {
    const mat = new ShaderMaterial({
      uniforms: { t: { value: 0 }, b: { value: ctx.c.surface }, c: { value: ctx.c.accent }, d: { value: ctx.c.primary }, m: { value: new Vector2() } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
        uniform float t; uniform vec3 b; uniform vec3 c; uniform vec3 d; uniform vec2 m; varying vec2 vUv;
        float n(vec2 p){ return sin(p.x) * sin(p.y); }
        float fbm(vec2 p){ float v = 0.0, w = 0.5; for (int i = 0; i < 5; i++) { v += w * n(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(0.15 * t, 0.1 * t); w *= 0.5; } return v; }
        void main(){
          vec2 p = vUv * vec2(3.0, 2.0) + m * 0.25;
          float q = fbm(p + fbm(p + t * 0.05));
          vec3 col = mix(b, c, smoothstep(-0.4, 0.6, q));
          col = mix(col, d, smoothstep(0.0, 0.9, fbm(p * 1.3 - t * 0.03 + 4.0)) * 0.55);
          float g = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          gl_FragColor = vec4(col + (g - 0.5) * 0.03, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new Mesh(new PlaneGeometry(24, 14), mat);
    return { root: mesh, update(t, p) { mat.uniforms.t.value = t; mat.uniforms.m.value.copy(p); } };
  },
};

function start(section) {
  const stage = section.querySelector(".h3d-stage");
  const canvas = section.querySelector(".h3d-canvas");
  const kind = section.getAttribute("data-scene");
  if (!stage || !canvas || !SCENES[kind]) return;
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, antialias: !small && !thumb, alpha: true, powerPreference: small || thumb ? "low-power" : "high-performance" }); } catch { return; } // keep the poster
  renderer.setPixelRatio(thumb ? 0.6 : Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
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
  let dirty = true;
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  environment(renderer, scene);
  lights(scene, c);
  let kick = () => {};
  const s = SCENES[kind]({ c, images, label, invalidate: () => { dirty = true; kick(); } });
  if (s.fog) scene.fog = new Fog(c.bg, s.fog[0], s.fog[1]);
  scene.add(s.root);
  // Soft shadows pooled under the objects on an invisible floor give them real weight (desktop only).
  // They come from a light almost straight above, so they stay under the object and never reach the
  // edge of the stage; the floor only shows shadow, never a surface.
  if (s.ground !== undefined && !small && !thumb) {
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = VSMShadowMap;
    const top = new DirectionalLight(0xffffff, 0.35); top.position.set(0.6, 9, 1.6); scene.add(top);
    top.castShadow = true; top.shadow.mapSize.set(1024, 1024); top.shadow.radius = 14; top.shadow.blurSamples = 20; top.shadow.bias = -0.0008;
    Object.assign(top.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
    s.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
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
  };
  new ResizeObserver(resize).observe(stage); resize();

  const pointer = new Vector2(), target = new Vector2();
  let lastMove = -1e9;
  window.addEventListener("pointermove", (e) => { if (reduceMotion) return; lastMove = performance.now(); target.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });

  // Scene time only advances while the scene is animating, so pausing freezes it exactly where it is.
  const clock = new Clock();
  let time = reduceMotion ? 2.5 : 0;
  let visible = false, raf = 0, shown = false, scroll = 0, paused = false, lost = false;
  const animating = () => !reduceMotion && !paused && !lost;
  const frame = () => {
    raf = 0;
    if (lost) return;
    const dt = Math.min(clock.getDelta(), 0.1);
    if (animating()) time += dt;
    const t = time;
    // With no cursor (phones, thumbnails, or a resting mouse) the view drifts on its own, so it never looks frozen.
    if (animating() && (thumb || performance.now() - lastMove > 2500)) target.set(Math.sin(t * 0.35) * 0.55, Math.cos(t * 0.27) * 0.3);
    pointer.x = MathUtils.lerp(pointer.x, target.x, 0.06); pointer.y = MathUtils.lerp(pointer.y, target.y, 0.06);
    // How far the hero has scrolled out of view: 0 at the top of the page, 1 once it has gone.
    const box = section.getBoundingClientRect();
    scroll = MathUtils.lerp(scroll, MathUtils.clamp(-box.top / (box.height || 1), 0, 1), 0.1);
    s.update(t, pointer, scroll);
    // Real parallax: the camera itself moves with the pointer, pulls back as the page scrolls,
    // and flies in over the first two seconds.
    const intro = 1 - easeOut(Math.min(1, t / 2.4));
    camera.position.set(pointer.x * 0.5, camY - pointer.y * 0.3 + scroll * 0.5 + intro * 0.6, camZ + scroll * 1.4 + intro * 2.6);
    camera.lookAt(0, lookY, 0);
    renderer.render(scene, camera);
    if (!shown) { shown = true; section.classList.add("is-live"); }
    dirty = false;
    if (visible && animating()) raf = requestAnimationFrame(frame);
  };
  // Start the loop if it should run (never twice), or draw one still frame when something changed.
  kick = () => {
    if (!visible || lost) return;
    if (animating()) { if (!raf) { clock.getDelta(); raf = requestAnimationFrame(frame); } }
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
  window.addEventListener("pagehide", () => { if (raf) cancelAnimationFrame(raf); renderer.dispose(); });
}

motionQuery.addEventListener?.("change", (e) => { reduceMotion = e.matches; for (const update of scenesRunning) update(); });

function boot() { document.querySelectorAll("section.h3d[data-scene]").forEach((el) => { try { start(el); } catch { /* keep the poster */ } }); }
if ("requestIdleCallback" in window) requestIdleCallback(boot, { timeout: 1200 }); else setTimeout(boot, 300);
