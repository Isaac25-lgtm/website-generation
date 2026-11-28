// Bundles the 3D hero scenes (src/scenes/scenes3d.js) with three.js (MIT) into one minified file that
// published sites load only when their hero uses a 3D scene. Run by `npm run build`.
import { build } from "esbuild";
import { readFileSync, mkdirSync } from "node:fs";

const license = readFileSync("node_modules/three/LICENSE", "utf8").trim();
const version = JSON.parse(readFileSync("node_modules/three/package.json", "utf8")).version;
mkdirSync("public/vendor", { recursive: true });
await build({
  entryPoints: ["src/scenes/scenes3d.js"],
  outfile: "public/vendor/scenes3d.js",
  bundle: true, minify: true, format: "esm", target: "es2020", legalComments: "none",
  banner: { js: `/*! ImprintSites 3D scenes. Includes three.js ${version} (https://threejs.org), used under the MIT License:\n${license}\n*/` },
});
const size = readFileSync("public/vendor/scenes3d.js").length;
console.log(`scenes3d.js ${(size / 1024).toFixed(0)} KB (three.js ${version})`);
