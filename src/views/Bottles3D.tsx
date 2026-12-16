// A tasting's line-up as 3D bottles on a table (three.js, loaded only on tasting
// pages). Each bottle has its shape (Bordeaux, Burgundy, Champagne, flute), glass
// and capsule by colour of wine, and a label with the producer's logo (or their
// name when there isn't one) with the vintage on a strip below. Scores float
// above, the top one in gold; a blind glass not revealed yet stands in a black
// sleeve. Drag a bottle to spin it, drag the table to slide along a long line-up,
// tap a bottle to bring its label up close (swipe for the next one), tap again to
// step back. It draws only while something moves, and nothing at all off screen.

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { clearBackground, readPixels } from "../logoclear";
import { href } from "../router";
import type { Shape } from "../space";
import { ScoreBadge } from "../ui";

export interface Bottle3D {
  key: string;
  /** Place in the pouring order (1 = first). */
  glass: number;
  producer: string;
  vintage: string;
  type: string | null;
  shape: Shape;
  score: number | null;
  /** The tasting's top score. */
  top: boolean;
  /** Not revealed yet: the bottle is sleeved and its label shows this ("Blind #2"). */
  mystery: string | null;
  /** The producer's logo (object URL), if there is one. */
  logo: string | null;
  /** The cuvée ("Les Damodes", the wine's name without the producer), low on the bottle. */
  cuvee: string;
  /** "Adrien Lattard Bourgogne Côte d'Or 2022", for the caption. */
  title: string;
  /** Where the caption goes (a route, as for href()). */
  to: string;
}

// ---- the look --------------------------------------------------------------------------

const PAPER = "#d6c8aa";
const INK = "#1a110a";
const RULE = "#6e5230";
const SPACING = 1.2;
const FOV = 35;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

interface Profile {
  /** Outline from the base up: [radius, height]. */
  pts: [number, number][];
  /** Label: radius of the glass there, centre height, height. */
  lab: [number, number, number];
  /** Where the capsule starts. */
  cap: number;
  /** Top of the shoulder (where a blind sleeve stops). */
  shoulder: number;
}

/**
 * A sloping shoulder, as on Burgundy and Champagne bottles: from the body (radius `rb`
 * at height `y0`) down to the neck (`rn` at `y1`), meeting both without a corner.
 */
function slope(rb: number, y0: number, rn: number, y1: number): [number, number][] {
  return Array.from({ length: 14 }, (_, i): [number, number] => {
    const t = (i + 1) / 14;
    const s = t * t * (3 - 2 * t);
    return [rb + (rn - rb) * s, y0 + (y1 - y0) * t];
  });
}

const PROFILES: Record<Shape, Profile> = {
  bordeaux: {
    pts: [[0, 0], [0.33, 0], [0.37, 0.04], [0.37, 1.95], [0.35, 2.1], [0.27, 2.22], [0.17, 2.32], [0.145, 2.42], [0.14, 2.88], [0.165, 2.9], [0.165, 2.98], [0.12, 3], [0, 3]],
    lab: [0.37, 1.05, 1.0],
    cap: 2.55,
    shoulder: 2.2,
  },
  // Straight to under half way, then one long slope into the neck.
  burgundy: {
    pts: [[0, 0], [0.37, 0], [0.405, 0.04], [0.405, 1.2], ...slope(0.405, 1.2, 0.143, 2.3), [0.147, 2.86], [0.168, 2.88], [0.168, 2.98], [0.12, 3], [0, 3]],
    lab: [0.405, 0.76, 0.86],
    cap: 2.55,
    shoulder: 1.95,
  },
  // Wider and heavier, a long thick neck with a ring at the top, the cork's mushroom under the foil.
  champagne: {
    pts: [
      [0, 0], [0.41, 0], [0.445, 0.05], [0.445, 1.3], ...slope(0.445, 1.3, 0.158, 2.24),
      [0.16, 2.82], [0.192, 2.84], [0.192, 2.92], [0.165, 2.94], [0.172, 3.0], [0.168, 3.07], [0.14, 3.12], [0.08, 3.145], [0, 3.15],
    ],
    lab: [0.445, 0.76, 0.86],
    cap: 2.1,
    shoulder: 2.0,
  },
  flute: {
    pts: [[0, 0], [0.27, 0], [0.3, 0.04], [0.3, 1.55], [0.28, 1.85], [0.22, 2.2], [0.16, 2.5], [0.135, 2.72], [0.13, 3.2], [0.15, 3.22], [0.15, 3.3], [0.11, 3.32], [0, 3.32]],
    lab: [0.3, 0.85, 0.85],
    cap: 2.9,
    shoulder: 2.3,
  },
};

type Kind = "red" | "white" | "rose" | "orange" | "sparkling" | "sweet" | "fortified";
const kindOf = (type: string | null): Kind => {
  const t = (type ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (t.startsWith("spark")) return "sparkling";
  if (t.startsWith("ros")) return "rose";
  if (t === "white" || t === "orange" || t === "sweet" || t === "fortified") return t;
  return "red";
};
/** Glass colour by wine. */
const GLASS: Record<Kind, number> = {
  red: 0x1b2416, white: 0x3b4719, rose: 0xb87a6c, orange: 0x7a4e18, sparkling: 0x1f2a14, sweet: 0x6b3d0c, fortified: 0x2a1a0c,
};
/** Capsule: colour, metalness, roughness. */
const CAPSULE: Record<Kind, [number, number, number]> = {
  red: [0x6a1824, 0.5, 0.4], white: [0xc9a45c, 0.85, 0.3], rose: [0xd8b8b0, 0.7, 0.3], orange: [0x9a5a20, 0.6, 0.35],
  sparkling: [0xc9a45c, 0.9, 0.25], sweet: [0xc9a45c, 0.85, 0.3], fortified: [0x2b1a12, 0.3, 0.5],
};

// ---- logos ------------------------------------------------------------------------------

const logoCache = new Map<string, Promise<HTMLCanvasElement | null>>();

/** A logo with its plain background taken out, so only the artwork prints on the label. */
function logoArt(src: string): Promise<HTMLCanvasElement | null> {
  let p = logoCache.get(src);
  if (!p) {
    p = (async () => {
      try {
        const { px: raw, w, h } = await readPixels(await (await fetch(src)).blob(), 400);
        // A plain background comes off; anything else prints as it is.
        const r = clearBackground(raw, w, h, { allowDark: true });
        const px = r.result === "cleared" ? r.px : raw;
        // Deeper ink, so pale logos hold up on the paper.
        for (let i = 0; i < px.length; i += 4) {
          px[i] *= 0.62;
          px[i + 1] *= 0.62;
          px[i + 2] *= 0.62;
        }
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
        return c;
      } catch {
        return null;
      }
    })();
    logoCache.set(src, p);
  }
  return p;
}

// ---- labels -----------------------------------------------------------------------------

const LABEL_PX = 768;
/** The cuvée card in front of each bottle: width and height. */
const CARD: [number, number] = [1.1, 0.3];
/** The card's centre height: below the table top, so it hangs under the bottle. */
const CARD_Y = -0.2;

function fitFont(x: CanvasRenderingContext2D, text: string, max: number, size: number, font: (s: number) => string) {
  let s = size;
  x.font = font(s);
  while (x.measureText(text).width > max && s > 16) x.font = font((s -= 2));
}

function wrapWords(x: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (x.measureText(next).width > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

/** The label: the logo (or the producer's name), or "?" on a blind sleeve. Drawn on a 512-unit square. */
function drawLabel(c: HTMLCanvasElement, b: Bottle3D, logo: HTMLCanvasElement | null) {
  const x = c.getContext("2d")!;
  x.setTransform(LABEL_PX / 512, 0, 0, LABEL_PX / 512, 0, 0);
  const dark = !!b.mystery;
  x.fillStyle = dark ? "#171113" : PAPER;
  x.fillRect(0, 0, 512, 512);
  if (!dark) {
    const g = x.createRadialGradient(256, 256, 120, 256, 256, 380);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(60,35,10,0.28)");
    x.fillStyle = g;
    x.fillRect(0, 0, 512, 512);
  }
  x.strokeStyle = dark ? "#8a7458" : RULE;
  x.lineWidth = 4;
  x.strokeRect(22, 22, 468, 468);
  x.lineWidth = 1.5;
  x.strokeRect(34, 34, 444, 444);
  x.fillStyle = dark ? "#e6d8bc" : INK;
  x.textAlign = "center";
  x.textBaseline = "middle";
  if (dark) {
    x.font = "bold 260px Georgia, serif";
    x.fillText("?", 256, 270);
  } else if (logo) {
    const s = Math.min(410 / logo.width, 410 / logo.height);
    const w = logo.width * s, h = logo.height * s;
    x.drawImage(logo, 256 - w / 2, 256 - h / 2, w, h);
  } else {
    const font = (s: number) => `bold italic ${s}px Georgia, serif`;
    x.font = font(64);
    const lines = wrapWords(x, b.producer || "—", 400).slice(0, 3);
    lines.forEach((l, i) => {
      fitFont(x, l, 410, 64, font);
      x.fillText(l, 256, 256 + i * 76 - (lines.length - 1) * 38);
    });
  }
}

/** The strip under the label: the vintage (or the blind glass's name). */
function stripTexture(b: Bottle3D): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 192;
  const x = c.getContext("2d")!;
  const dark = !!b.mystery;
  x.fillStyle = dark ? "#171113" : PAPER;
  x.fillRect(0, 0, 1024, 192);
  x.strokeStyle = dark ? "#8a7458" : RULE;
  x.lineWidth = 6;
  x.strokeRect(10, 10, 1004, 172);
  x.fillStyle = dark ? "#e6d8bc" : INK;
  x.textAlign = "center";
  x.textBaseline = "middle";
  fitFont(x, b.mystery ?? b.vintage, 900, 120, (s) => `bold ${s}px Georgia, serif`);
  x.fillText(b.mystery ?? b.vintage, 512, 102);
  return canvasTexture(c);
}

/** The card floating under the bottle's foot: the cuvée, on up to two lines. */
function cuveeCard(text: string): THREE.Sprite {
  const W = 1024, H = Math.round((1024 * CARD[1]) / CARD[0]);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d")!;
  x.beginPath();
  x.roundRect(6, 6, W - 12, H - 12, 30);
  x.fillStyle = PAPER;
  x.fill();
  x.lineWidth = 5;
  x.strokeStyle = RULE;
  x.stroke();
  // One line if it fits large enough, else two.
  const cy = H / 2;
  x.fillStyle = INK;
  x.textAlign = "center";
  x.textBaseline = "middle";
  const font = (s: number) => `italic ${s}px Georgia, serif`;
  const max = W - 88, mid = W / 2;
  x.font = font(108);
  let lines = [text];
  if (x.measureText(text).width > max) {
    x.font = font(90);
    lines = wrapWords(x, text, max);
    if (lines.length > 2) lines = [lines[0], lines.slice(1).join(" ")];
  }
  const size = lines.length === 1 ? 108 : 90;
  lines.forEach((l, i) => {
    fitFont(x, l, max, size, font);
    x.fillText(l, mid, cy + 4 + (i - (lines.length - 1) / 2) * size * 1.1);
  });
  // Its own colours, not the scene's lighting: crisp ink on paper.
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(c), depthTest: false, depthWrite: false, toneMapped: false }));
  s.scale.set(CARD[0], CARD[1], 1);
  s.renderOrder = 10;
  return s;
}

function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A round badge (score or pouring number) that always faces you. */
function badge(text: string, gold: boolean, fontPx: number): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  x.beginPath();
  x.arc(64, 64, 58, 0, Math.PI * 2);
  x.fillStyle = gold ? "#c9a45c" : "#3a2e28";
  x.fill();
  x.lineWidth = 4;
  x.strokeStyle = gold ? "#e8cf8f" : "#5a4638";
  x.stroke();
  x.fillStyle = gold ? "#2a1d10" : "#efe6d2";
  x.font = `600 ${fontPx}px system-ui, sans-serif`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 64, 68);
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(c) }));
}

// ---- geometry ---------------------------------------------------------------------------

/** The bottle's outline turned into a solid, optionally only between two heights and a little larger. */
function lathe(pts: [number, number][], from = -1, to = 99, scale = 1): THREE.LatheGeometry {
  const at = (a: [number, number], b: [number, number], y: number): THREE.Vector2 => {
    const k = (y - a[1]) / (b[1] - a[1]);
    return new THREE.Vector2(a[0] + (b[0] - a[0]) * k, y);
  };
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[i - 1];
    if (prev && prev[1] < from && p[1] >= from) out.push(at(prev, p, from));
    if (prev && prev[1] < to && p[1] > to) {
      out.push(at(prev, p, to));
      break;
    }
    if (p[1] >= from && p[1] <= to) out.push(new THREE.Vector2(p[0], p[1]));
  }
  return new THREE.LatheGeometry(out.map((v) => new THREE.Vector2(v.x * scale, v.y)), 72);
}

// ---- the scene --------------------------------------------------------------------------

interface Built {
  group: THREE.Group;
  sig: string;
  b: Bottle3D;
  /** The pouring number on the table (changes as the order does, without remaking the bottle). */
  pour: THREE.Sprite;
  /** Spin speed (radians a frame). */
  vel: number;
  dispose: () => void;
}

const signature = (b: Bottle3D) => JSON.stringify([b.producer, b.vintage, b.type, b.shape, b.score, b.top, b.mystery, b.logo, b.cuvee]);

/** Under the bottle: the cuvée card, or (a blind bottle) the pouring number on its own. */
const hasCard = (b: Bottle3D) => !!b.cuvee && !b.mystery;
function pourBadge(b: Bottle3D): THREE.Sprite {
  const z = PROFILES[b.shape].pts[2][0];
  if (hasCard(b)) {
    // Just under the bottle's foot as you look at it, drawn over the table.
    const s = cuveeCard(b.cuvee);
    s.position.set(0, CARD_Y, z + 0.35);
    return s;
  }
  const s = badge(String(b.glass), false, 62);
  s.scale.set(0.24, 0.24, 1);
  s.position.set(0, 0.14, z + 0.22);
  return s;
}
const dropSprite = (s: THREE.Sprite) => {
  s.removeFromParent();
  s.material.map?.dispose();
  s.material.dispose();
};

const reduceMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  shelf = new THREE.Group();
  keyLight: THREE.DirectionalLight;
  bottles = new Map<string, Built>();
  order: string[] = [];
  /** Start at the first glass once there's room to measure. */
  wantStart = false;
  pan = 0;
  panMax = 0;
  far = 8;
  focus: string | null = null;
  look = new THREE.Vector3(0, 1.45, 0);
  dragging: Built | null = null;
  visible = true;
  disposed = false;
  raf = 0;
  ease = reduceMotion() ? 1 : 0.12;
  onFocus: (key: string | null) => void = () => {};
  private shared: { dispose(): void }[] = [];
  private glassMats = new Map<Kind | "sleeve", THREE.Material>();
  private capMats = new Map<Kind, THREE.Material>();
  private geoms = new Map<string, THREE.BufferGeometry>();

  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    const r = this.renderer;
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.9;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.domElement.className = "b3d-canvas";
    host.prepend(r.domElement);

    const s = this.scene;
    s.background = new THREE.Color(0x1d1614);
    const pm = new THREE.PMREMGenerator(r);
    const room = new RoomEnvironment();
    const env = pm.fromScene(room, 0.04).texture;
    s.environment = env;
    // The room's light is bright in this version of three.js: less of it keeps the labels paper-coloured.
    s.environmentIntensity = 0.45;
    room.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    pm.dispose();
    this.shared.push(env);

    const key = new THREE.DirectionalLight(0xfff1dd, 1.1);
    key.position.set(3, 6, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 6, bottom: -2 });
    key.shadow.radius = 4;
    key.target = new THREE.Object3D();
    s.add(key, key.target, this.shelf);
    this.keyLight = key;
    const rim = new THREE.DirectionalLight(0xffd9a0, 0.7);
    rim.position.set(-4, 4, -5);
    s.add(rim, new THREE.AmbientLight(0xffffff, 0.12));

    const tableGeo = new THREE.PlaneGeometry(200, 14);
    const tableMat = new THREE.MeshStandardMaterial({ color: 0x1c130f, roughness: 0.45, envMapIntensity: 0.3 });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    s.add(table);
    this.shared.push(tableGeo, tableMat);
  }

  private geom(id: string, make: () => THREE.BufferGeometry) {
    let g = this.geoms.get(id);
    if (!g) this.geoms.set(id, (g = make()));
    return g;
  }

  private glassMat(k: Kind | "sleeve") {
    let m = this.glassMats.get(k);
    if (!m) {
      m = k === "sleeve"
        ? new THREE.MeshStandardMaterial({ color: 0x141012, roughness: 1, metalness: 0, envMapIntensity: 0.2 })
        : new THREE.MeshPhysicalMaterial({ color: GLASS[k], roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1 });
      this.glassMats.set(k, m);
    }
    return m;
  }

  private capMat(k: Kind) {
    let m = this.capMats.get(k);
    if (!m) {
      const [color, metalness, roughness] = CAPSULE[k];
      this.capMats.set(k, (m = new THREE.MeshStandardMaterial({ color, metalness, roughness })));
    }
    return m;
  }

  private build(b: Bottle3D): Built {
    const p = PROFILES[b.shape];
    // A blind bottle's capsule gives nothing away either: plain and dark.
    const kind = b.mystery ? "fortified" : kindOf(b.type);
    const g = new THREE.Group();
    const own: { dispose(): void }[] = [];

    const glass = new THREE.Mesh(this.geom(`${b.shape}:glass`, () => lathe(p.pts)), this.glassMat(kind));
    glass.castShadow = true;
    g.add(glass);
    g.add(new THREE.Mesh(this.geom(`${b.shape}:cap`, () => lathe(p.pts, p.cap, 99, 1.035)), this.capMat(kind)));
    if (b.mystery) {
      const sleeve = new THREE.Mesh(this.geom(`${b.shape}:sleeve`, () => lathe(p.pts, -1, p.shoulder, 1.03)), this.glassMat("sleeve"));
      sleeve.castShadow = true;
      g.add(sleeve);
    }

    // Label and vintage strip: square label, wrapped around the front.
    const [r0, y, h] = p.lab;
    const r = r0 * (b.mystery ? 1.045 : 1.012);
    const th = Math.min(h / r, 2.5);
    const labCanvas = document.createElement("canvas");
    labCanvas.width = labCanvas.height = LABEL_PX;
    drawLabel(labCanvas, b, null);
    const labTex = canvasTexture(labCanvas);
    const paper = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, envMapIntensity: 0.25 });
    const labMat = paper(labTex);
    const labGeo = new THREE.CylinderGeometry(r, r, h, 56, 1, true, -th / 2, th);
    const label = new THREE.Mesh(labGeo, labMat);
    label.position.y = y;
    g.add(label);
    own.push(labTex, labMat, labGeo);
    if (b.mystery || b.vintage) {
      const sh = 0.17;
      const stripTex = stripTexture(b);
      const stripMat = paper(stripTex);
      const stripGeo = new THREE.CylinderGeometry(r, r, sh, 56, 1, true, -th / 2, th);
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.y = y - h / 2 - 0.04 - sh / 2;
      g.add(strip);
      own.push(stripTex, stripMat, stripGeo);
    }

    if (b.logo && !b.mystery) {
      void logoArt(b.logo).then((art) => {
        if (!art || this.disposed || !own.includes(labTex)) return;
        drawLabel(labCanvas, b, art);
        labTex.needsUpdate = true;
        this.kick();
      });
    }

    // Score above (the top one in gold); pouring number on the table in front.
    const topY = p.pts[p.pts.length - 1][1];
    if (b.score !== null) {
      const sc = badge(String(b.score), b.top, 56);
      sc.scale.set(0.42, 0.42, 1);
      sc.position.y = topY + 0.38;
      g.add(sc);
      own.push(sc.material.map!, sc.material);
    }
    const pour = pourBadge(b);
    g.add(pour);

    const built: Built = {
      group: g,
      sig: signature(b),
      b,
      pour,
      vel: 0,
      dispose: () => {
        own.forEach((o) => o.dispose());
        own.length = 0;
        dropSprite(built.pour);
      },
    };
    return built;
  }

  /** Brings the bottles in line with the line-up: new ones made, gone ones dropped, all moved into order. */
  set(list: Bottle3D[]) {
    const keep = new Set(list.map((b) => b.key));
    for (const [k, built] of this.bottles) {
      if (keep.has(k)) continue;
      this.shelf.remove(built.group);
      built.dispose();
      this.bottles.delete(k);
    }
    const first = this.bottles.size === 0;
    list.forEach((b, i) => {
      const x = (i - (list.length - 1) / 2) * SPACING;
      const old = this.bottles.get(b.key);
      if (old && old.sig === signature(b)) {
        if (old.b.glass !== b.glass) {
          dropSprite(old.pour);
          old.pour = pourBadge(b);
          old.group.add(old.pour);
        }
        old.b = b;
        old.group.userData.x = x;
        return;
      }
      const built = this.build(b);
      built.group.position.x = old ? old.group.position.x : x;
      built.group.userData.x = x;
      if (old) {
        built.group.rotation.y = old.group.rotation.y;
        this.shelf.remove(old.group);
        old.dispose();
      }
      this.shelf.add(built.group);
      this.bottles.set(b.key, built);
    });
    this.order = list.map((b) => b.key);
    if (this.focus && !keep.has(this.focus)) this.setFocus(null);
    this.fit(first);
    this.kick();
  }

  /** Camera distance and how far you can slide along the line-up, for this size. */
  fit(toStart = false) {
    const host = this.renderer.domElement.parentElement;
    if (!host) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) {
      this.wantStart ||= toStart;
      return;
    }
    toStart ||= this.wantStart;
    this.wantStart = false;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const n = Math.max(this.order.length, 1);
    const tall = 2.15 / TAN;
    const extent = n * SPACING + 0.4;
    const wide = extent / 2 / (TAN * aspect);
    this.far = Math.max(tall, Math.min(wide, tall * 1.3));
    const seen = 2 * this.far * TAN * aspect;
    this.panMax = Math.max(0, (extent - seen) / 2);
    this.pan = toStart ? -this.panMax : Math.max(-this.panMax, Math.min(this.panMax, this.pan));
    if (toStart) this.jump();
    this.kick();
  }

  /** Where the camera wants to be, and what it looks at. */
  private aim(): [THREE.Vector3, THREE.Vector3] {
    const f = this.focus ? this.bottles.get(this.focus) : undefined;
    if (f) {
      const p = PROFILES[f.b.shape];
      const x = f.group.userData.x as number;
      // Label, vintage strip and the cuvée card, with a little room, in the top four-fifths (the caption covers the rest).
      const [r, y, h] = p.lab;
      const top = y + h / 2;
      const bottom = hasCard(f.b) ? CARD_Y - CARD[1] / 2 : y - h / 2 - 0.21;
      const near = Math.max(1.25 / (2 * TAN * this.camera.aspect), (top - bottom + 0.55) / (0.8 * 2 * TAN) + r);
      const mid = (top + bottom) / 2 - 0.1 * 2 * (near - r) * TAN;
      return [new THREE.Vector3(x, mid + 0.15, near), new THREE.Vector3(x, mid, 0)];
    }
    return [new THREE.Vector3(this.pan, 1.6 + this.far * 0.1, this.far), new THREE.Vector3(this.pan, 1.45, 0)];
  }

  private jump() {
    const [pos, at] = this.aim();
    this.camera.position.copy(pos);
    this.look.copy(at);
    this.camera.lookAt(this.look);
  }

  setFocus(key: string | null) {
    this.focus = key;
    this.onFocus(key);
    this.kick();
  }

  /** The next or previous bottle, while one is up close. */
  step(dir: 1 | -1) {
    const i = this.order.indexOf(this.focus ?? "");
    const next = this.order[i + dir];
    if (i >= 0 && next) this.setFocus(next);
  }

  kick() {
    if (this.raf || this.disposed || !this.visible) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.frame()) this.kick();
    });
  }

  /** One frame; true while something is still moving. */
  private frame(): boolean {
    let moving = false;
    const e = this.ease;
    const [pos, at] = this.aim();
    if (this.camera.position.distanceTo(pos) > 1e-3 || this.look.distanceTo(at) > 1e-3) moving = true;
    this.camera.position.lerp(pos, e);
    this.look.lerp(at, e);
    this.camera.lookAt(this.look);
    this.keyLight.position.set(this.camera.position.x + 3, 6, 4);
    this.keyLight.target.position.set(this.camera.position.x, 0, 0);
    this.keyLight.target.updateMatrixWorld();
    for (const b of this.bottles.values()) {
      const g = b.group;
      const x = g.userData.x as number;
      if (Math.abs(g.position.x - x) > 1e-3) {
        g.position.x += (x - g.position.x) * e;
        moving = true;
      } else g.position.x = x;
      if (this.dragging === b) {
        moving = true;
        continue;
      }
      if (Math.abs(b.vel) > 0.002) {
        g.rotation.y += b.vel;
        b.vel *= 0.93;
        moving = true;
      } else {
        // Comes to rest facing you.
        b.vel = 0;
        const rest = Math.round(g.rotation.y / (Math.PI * 2)) * Math.PI * 2;
        const d = rest - g.rotation.y;
        if (Math.abs(d) > 1e-3) {
          g.rotation.y += d * (e === 1 ? 1 : 0.08);
          moving = true;
        } else g.rotation.y = rest;
      }
    }
    this.renderer.render(this.scene, this.camera);
    return moving;
  }

  /** The bottle under a point on the canvas. */
  hit(clientX: number, clientY: number): Built | null {
    const box = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, -((clientY - box.top) / box.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const groups = [...this.bottles.values()].map((b) => b.group);
    let o: THREE.Object3D | null = ray.intersectObjects(groups, true)[0]?.object ?? null;
    while (o && !groups.includes(o as THREE.Group)) o = o.parent;
    return o ? [...this.bottles.values()].find((b) => b.group === o) ?? null : null;
  }

  /** Drag on the table: slide along the line-up. */
  slide(dx: number) {
    const seen = 2 * this.far * TAN * this.camera.aspect;
    const box = this.renderer.domElement.clientWidth || 1;
    this.pan = Math.max(-this.panMax, Math.min(this.panMax, this.pan - (dx / box) * seen));
    this.jumpPan();
  }

  private jumpPan() {
    if (this.focus) return;
    const [pos, at] = this.aim();
    this.camera.position.copy(pos);
    this.look.copy(at);
    this.kick();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const b of this.bottles.values()) b.dispose();
    this.bottles.clear();
    this.geoms.forEach((g) => g.dispose());
    this.glassMats.forEach((m) => m.dispose());
    this.capMats.forEach((m) => m.dispose());
    this.shared.forEach((s) => s.dispose());
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

// ---- the component ----------------------------------------------------------------------

/** `onAddLogo`: offered up close on a bottle with no logo (not a blind one), with its producer. */
export default function Bottles3D({ bottles, onAddLogo }: { bottles: Bottle3D[]; onAddLogo?: (producer: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let s: Stage;
    try {
      s = new Stage(el);
    } catch {
      setFailed(true);
      return;
    }
    stage.current = s;
    s.onFocus = setFocus;
    const canvas = s.renderer.domElement;

    // Pointer: drag a bottle to spin it, drag the table to slide, tap to come close or step back.
    let down: { x: number; y: number; lastX: number; on: Built | null; moved: boolean; id: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button > 0) return;
      down = { x: e.clientX, y: e.clientY, lastX: e.clientX, on: s.hit(e.clientX, e.clientY), moved: false, id: e.pointerId };
    };
    const onMove = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      const dx = e.clientX - down.lastX;
      down.lastX = e.clientX;
      if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) return;
      if (!down.moved) {
        down.moved = true;
        canvas.setPointerCapture(e.pointerId);
        if (!s.focus && down.on) s.dragging = down.on;
      }
      if (s.focus) return; // up close, a swipe moves on (on release)
      if (s.dragging) {
        s.dragging.group.rotation.y += dx * 0.013;
        s.dragging.vel = dx * 0.013;
        s.kick();
      } else s.slide(dx);
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      const d = down;
      down = null;
      s.dragging = null;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (d.moved) {
        const swipe = e.clientX - d.x;
        if (s.focus && Math.abs(swipe) > 40) s.step(swipe < 0 ? 1 : -1);
        s.kick();
        return;
      }
      const b = d.on;
      s.setFocus(b && b.b.key !== s.focus ? b.b.key : null);
    };
    const onCancel = () => {
      down = null;
      s.dragging = null;
      s.kick();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);

    const resize = new ResizeObserver(() => s.fit());
    resize.observe(el);
    const seen = new IntersectionObserver(([entry]) => {
      s.visible = entry.isIntersecting;
      s.kick();
    });
    seen.observe(el);
    return () => {
      resize.disconnect();
      seen.disconnect();
      s.dispose();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    stage.current?.set(bottles);
  }, [bottles]);

  if (failed) return null;
  const f = focus ? bottles.find((b) => b.key === focus) : undefined;
  return (
    <div
      className="b3d"
      ref={host}
      role="img"
      aria-label={`The line-up as bottles: ${bottles.map((b) => (b.mystery ? b.mystery : b.title)).join(", ")}`}
    >
      {f && (
        <div className="b3d-cap">
          <a className="b3d-cap-link" href={href(f.to)}>
            <span className="b3d-cap-n">{f.glass}</span>
            <span className="b3d-cap-text">{f.mystery ?? f.title}</span>
            {f.score !== null && <ScoreBadge score={f.score} size="sm" />}
          </a>
          {onAddLogo && !f.logo && !f.mystery && f.producer.trim() && (
            <button type="button" className="b3d-add" onClick={() => onAddLogo(f.producer)}>
              Add logo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
