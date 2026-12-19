// A real 3D garment for the 3D view. The shape comes from the photo's outline:
// it is "inflated" into a soft, rounded body (thick torso, round sleeves), and the
// front and back photos, recoloured and printed like the flat mockups, are its
// textures. Loaded only when someone opens the 3D view (three.js is large).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Product, Variant } from "../../shared/types";
import { PHOTO, PRINT_TILE, blankBase, svgUrl, printBox, paintBlend } from "./ui";

const SIZE = 1024; // photo and texture size
const EDGE = 2; // grid cells at the outline kept flat
const N = 160; // shape grid

function load(src: string) {
  return new Promise<HTMLImageElement>((ok, fail) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });
}

function canvas(w = SIZE, h = SIZE) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

// One side of the garment as a texture: blank colour, print, then the photo's shading.
// The photo's shading faded out near its outline. On the real 3D shape the outline
// stretches across the side seams, where its dark edge would show as a stripe.
const softCache = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
function softEdged(photo: HTMLImageElement) {
  const hit = softCache.get(photo);
  if (hit) return hit;
  const [c, x] = canvas();
  x.drawImage(photo, 0, 0, SIZE, SIZE);
  const [bc, bx] = canvas();
  bx.filter = "blur(10px)";
  bx.drawImage(photo, 0, 0, SIZE, SIZE);
  const img = x.getImageData(0, 0, SIZE, SIZE), soft = bx.getImageData(0, 0, SIZE, SIZE).data;
  for (let i = 3; i < img.data.length; i += 4) {
    const a = soft[i] / 255; // drops below 1 within ~20 px of the outline
    img.data[i] = Math.round(img.data[i] * Math.max(0, Math.min(1, (a - 0.8) / 0.2)));
  }
  x.putImageData(img, 0, 0);
  softCache.set(photo, c);
  return c;
}

// solid: keep the whole square (the real 3D shape has its own edge), else cut to the outline
async function paint(product: Product, v: Variant, side: "front" | "back", photo: HTMLImageElement, shape: HTMLImageElement, solid = false) {
  const g = PHOTO[product];
  const { base, dark } = blankBase(v.garmentColor);
  const [c, x] = canvas();
  x.fillStyle = base;
  x.fillRect(0, 0, SIZE, SIZE);
  const place = v.placement ?? "chest";
  const art = await load(v.image ?? svgUrl(v.svg)).catch(() => null);
  if (art) {
    if (place === "chest" && side === "front") {
      const b = printBox(product, !!v.image);
      const s = Math.min(b.w / (art.width || 1), b.h / (art.height || 1));
      const w = (art.width || b.w) * s, h = (art.height || b.h) * s;
      if (v.image) x.globalCompositeOperation = paintBlend(v.garmentColor);
      x.drawImage(art, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
      x.globalCompositeOperation = "source-over";
    } else if (place !== "chest") {
      const [tc, tx] = canvas(PRINT_TILE, PRINT_TILE);
      tx.drawImage(art, 0, 0, PRINT_TILE, PRINT_TILE);
      x.save();
      x.clip(new Path2D(place === "sleeves" ? g.sleeves : g.hem));
      x.fillStyle = x.createPattern(tc, "repeat")!;
      x.fillRect(0, 0, SIZE, SIZE);
      x.restore();
    }
  }
  x.globalCompositeOperation = "multiply";
  const shade = solid ? softEdged(photo) : photo;
  x.drawImage(shade, 0, 0, SIZE, SIZE);
  if (dark) x.drawImage(shade, 0, 0, SIZE, SIZE); // deeper folds on dark blanks
  // Cut to the garment: the photo's own outline, plus the 3D shape's outline so
  // nothing on the model is left without colour.
  if (solid) {
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
  const [mc, mx] = canvas();
  mx.drawImage(photo, 0, 0, SIZE, SIZE);
  mx.drawImage(shape, 0, 0, SIZE, SIZE);
  x.globalCompositeOperation = "destination-in";
  x.drawImage(mc, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Height of the surface at each grid point: distance to the outline, rounded
// like a tube, so sleeves come out round and the torso full.
function heights(alpha: Float32Array) {
  const INF = 1e9;
  const d = new Float32Array(N * N).fill(INF);
  for (let i = 0; i < N * N; i++) if (alpha[i] < 0.5) d[i] = 0;
  // two-pass chamfer distance
  const at = (r: number, c: number) => (r < 0 || c < 0 || r >= N || c >= N ? 0 : d[r * N + c]);
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (d[i] === 0) continue;
      d[i] = Math.min(d[i], at(r - 1, c) + 1, at(r, c - 1) + 1, at(r - 1, c - 1) + 1.414, at(r - 1, c + 1) + 1.414);
    }
  for (let r = N - 1; r >= 0; r--)
    for (let c = N - 1; c >= 0; c--) {
      const i = r * N + c;
      if (d[i] === 0) continue;
      d[i] = Math.min(d[i], at(r + 1, c) + 1, at(r, c + 1) + 1, at(r + 1, c + 1) + 1.414, at(r + 1, c - 1) + 1.414);
    }
  const R = N * 0.15; // full depth this far in from the edge
  let h = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    // the outermost band stays flat, so front and back meet exactly where the
    // texture's outline cuts them and no gap shows along the side seams
    const t = Math.min(Math.max(d[i] - EDGE, 0) / R, 1);
    h[i] = Math.sqrt(1 - (1 - t) * (1 - t));
  }
  // soften the ridge down the middle of each sleeve
  for (let pass = 0; pass < 2; pass++) {
    const o = new Float32Array(N * N);
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N; c++) {
        const i = r * N + c;
        if (alpha[i] < 0.5) continue;
        let s = 0, n = 0;
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr, cc = c + dc;
            if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
            s += h[rr * N + cc];
            n++;
          }
        o[i] = s / n;
      }
    h = o;
  }
  return { h, R };
}

function surface(alpha: Float32Array, h: Float32Array, depth: number, front: boolean) {
  // a grid point is part of the shape if it or a neighbour is inside, so the
  // outline is covered; the texture's own edge then trims it cleanly
  const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < N && c < N && alpha[r * N + c] >= 0.5;
  const used = new Uint8Array(N * N);
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      let near = false;
      for (let dr = -2; dr <= 2 && !near; dr++) for (let dc = -2; dc <= 2 && !near; dc++) near = inside(r + dr, c + dc);
      if (near) used[r * N + c] = 1;
    }
  const index = new Int32Array(N * N).fill(-1);
  const pos: number[] = [], uv: number[] = [], tri: number[] = [];
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (!used[i]) continue;
      index[i] = pos.length / 3;
      const u = c / (N - 1), v = r / (N - 1);
      pos.push((u - 0.5) * 2, (0.5 - v) * 2, (front ? 1 : -1) * h[i] * depth);
      // the back photo is seen from behind, so it runs the other way
      uv.push(front ? u : 1 - u, 1 - v);
    }
  for (let r = 0; r < N - 1; r++)
    for (let c = 0; c < N - 1; c++) {
      const a = index[r * N + c], b = index[r * N + c + 1], d = index[(r + 1) * N + c], e = index[(r + 1) * N + c + 1];
      if (a < 0 || b < 0 || d < 0 || e < 0) continue;
      if (front) tri.push(a, d, b, b, d, e);
      else tri.push(a, b, d, b, e, d);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(tri);
  geo.computeVertexNormals();
  return geo;
}

// The real garment shapes (made with Higgsfield from the same photos), and where
// each garment sits in its photo, in photo pixels: the shape is fitted to that box
// so the recoloured photo lands on it exactly.
const MODEL: Record<Product, { url: string; box: [number, number, number, number] }> = {
  tee: { url: "/garments/tee.glb", box: [76, 51, 947, 977] },
  hoodie: { url: "/garments/hoodie.glb", box: [113, 24, 906, 994] },
};

// Loads the shape and splits it into the side facing the front photo and the side
// facing the back photo, each with its picture projected straight on.
async function modelShape(product: Product) {
  const gltf = await new GLTFLoader().loadAsync(MODEL[product].url);
  const parts: THREE.BufferGeometry[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
      parts.push(geo.index ? geo.toNonIndexed() : geo);
    }
  });
  if (!parts.length) throw new Error("empty model");
  // (no spread: a model has ~120 000 numbers, too many for function arguments)
  const total = parts.reduce((n, p) => n + p.getAttribute("position").array.length, 0);
  const pos = new Float32Array(total);
  let at = 0;
  for (const p of parts) {
    const arr = p.getAttribute("position").array as Float32Array;
    pos.set(arr, at);
    at += arr.length;
  }
  // the generated shapes face away from the camera: turn them around (180° about y)
  for (let i = 0; i < pos.length; i += 3) (pos[i] = -pos[i]), (pos[i + 2] = -pos[i + 2]);
  // fit the shape's box onto the garment's box in the photo (x right, y up, z towards us)
  const bb = new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(pos, 3));
  const [x0, y0, x1, y1] = MODEL[product].box;
  const wx0 = (x0 / 1024 - 0.5) * 2, wx1 = (x1 / 1024 - 0.5) * 2;
  const wy1 = (0.5 - y0 / 1024) * 2, wy0 = (0.5 - y1 / 1024) * 2;
  const sx = (wx1 - wx0) / (bb.max.x - bb.min.x), sy = (wy1 - wy0) / (bb.max.y - bb.min.y);
  const sz = (sx + sy) / 2, cz = (bb.max.z + bb.min.z) / 2;
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = wx0 + (pos[i] - bb.min.x) * sx;
    pos[i + 1] = wy0 + (pos[i + 1] - bb.min.y) * sy;
    pos[i + 2] = (pos[i + 2] - cz) * sz;
  }
  const sides = { front: [] as number[], back: [] as number[] };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 9) {
    a.fromArray(pos, i); b.fromArray(pos, i + 3); c.fromArray(pos, i + 6);
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b));
    // the generated shapes are wound the other way round: flip each triangle (a, c, b)
    // so its normal points outwards, then sort it by which way it faces
    const side = -n.z >= 0 ? sides.front : sides.back;
    for (const k of [0, 1, 2, 6, 7, 8, 3, 4, 5]) side.push(pos[i + k]);
  }
  const make = (p: number[], front: boolean) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    const uv: number[] = [];
    for (let i = 0; i < p.length; i += 3) {
      const u = p[i] / 2 + 0.5, v = p[i + 1] / 2 + 0.5;
      uv.push(front ? u : 1 - u, v); // the back photo is seen from behind
    }
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };
  return { front: make(sides.front, true), back: make(sides.back, false) };
}

export interface Garment3D {
  setAngle(deg: number): void;
  /** 1 = whole garment; up to 3 = close up on the print */
  setZoom(z: number): void;
  dispose(): void;
}

export async function mountGarment(el: HTMLElement, product: Product, v: Variant): Promise<Garment3D> {
  const g = PHOTO[product];
  const [front, back] = await Promise.all([load(g.front), load(g.back)]);

  // the outline, sampled on the shape grid
  const [sc, sx] = canvas(N, N);
  sx.drawImage(front, 0, 0, N, N);
  const px = sx.getImageData(0, 0, N, N).data;
  const alpha = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) alpha[i] = px[i * 4 + 3] / 255;
  const { h } = heights(alpha);
  // the 3D shape's outline as an image, for the textures (mirrored for the back)
  const [oc, ox] = canvas();
  ox.drawImage(front, 0, 0, SIZE, SIZE);
  const outline = await load(oc.toDataURL());
  const [bc, bx] = canvas();
  bx.translate(SIZE, 0);
  bx.scale(-1, 1);
  bx.drawImage(front, 0, 0, SIZE, SIZE);
  const outlineBack = await load(bc.toDataURL());

  const garment = new THREE.Group();
  // The real shape when it loads; otherwise the photo's outline, inflated.
  const shape = await modelShape(product).catch((e) => (console.warn("3D model", e), null));
  if (shape) {
    // no cut-out: the shape's own edge is the garment's edge
    const [fc] = canvas();
    const full = await load(fc.toDataURL());
    const [ft, bt] = await Promise.all([paint(product, v, "front", front, full, true), paint(product, v, "back", back, full, true)]);
    const mat = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    garment.add(new THREE.Mesh(shape.front, mat(ft)));
    garment.add(new THREE.Mesh(shape.back, mat(bt)));
  } else {
    const [ft, bt] = await Promise.all([paint(product, v, "front", front, outline), paint(product, v, "back", back, outlineBack)]);
    const depth = product === "hoodie" ? 0.26 : 0.22;
    const mat = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0, alphaTest: 0.5 });
    garment.add(new THREE.Mesh(surface(alpha, h, depth, true), mat(ft)));
    garment.add(new THREE.Mesh(surface(alpha, h, depth, false), mat(bt)));
  }
  garment.rotation.x = 0.06;

  const scene = new THREE.Scene();
  scene.add(garment);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9a9a, 2.3));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(1.6, 2.2, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.9);
  rim.position.set(-2.4, 1.2, -3);
  scene.add(rim);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  camera.position.set(0, 0, 4.6);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  el.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";

  const fit = () => {
    const w = el.clientWidth || 300, hgt = el.clientHeight || 300;
    renderer.setSize(w, hgt);
    camera.aspect = w / hgt;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };
  const ro = new ResizeObserver(fit);
  ro.observe(el);
  fit();

  return {
    setAngle(deg) {
      garment.rotation.y = (deg * Math.PI) / 180;
      renderer.render(scene, camera);
    },
    setZoom(z) {
      // narrow the lens rather than move the camera, so the garment never clips it
      camera.zoom = Math.min(3, Math.max(1, z));
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    },
    dispose() {
      ro.disconnect();
      garment.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.MeshStandardMaterial).map?.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
