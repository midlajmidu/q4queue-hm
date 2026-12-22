"use client";

import React, { useMemo } from "react";
import * as THREE from "three";

// ─── Diversity Palettes ──────────────────────────────────────────────────────

const SKIN_TONES = [
  "#f6d4bc", // Fair warm peach
  "#e9bc99", // Light golden
  "#d9a47c", // Olive / tan
  "#c68b5e", // Warm wheatish / South Asian medium
  "#a96e46", // Caramel bronze
  "#875333", // Rich brown
  "#663c24", // Deep espresso
] as const;

const HAIR_COLORS = [
  "#181414", // Jet black
  "#2a1d17", // Dark espresso
  "#472e20", // Dark chestnut
  "#6b442a", // Warm brown
  "#8c5630", // Auburn / copper brown
  "#b58a54", // Golden dark blonde
  "#686b72", // Salt-and-pepper grey
  "#a3a7b0", // Silver mature
] as const;

const TROUSER_COLORS = [
  "#1e293b", // Charcoal slate
  "#1f3152", // Dark denim navy
  "#36404a", // Steel grey
  "#4b3e35", // Dark taupe brown
  "#5a5042", // Warm khaki chino
  "#2a2636", // Deep plum charcoal
  "#35473e", // Olive twill
] as const;

const INNER_SHIRT_COLORS = [
  "#f8fafc",
  "#f1ede4",
  "#e2e8f0",
  "#dbeafe",
  "#fef3c7",
] as const;

const SHOE_COLORS = [
  "#1c1917", // Black leather
  "#3b281c", // Dark brown loafer
  "#5c3a24", // Tan leather
  "#334155", // Slate sneaker
  "#475569", // Grey casual
] as const;

const EYE_COLORS = [
  "#231914",
  "#3f2718",
  "#2b4c5e",
  "#36503c",
  "#1a1412",
] as const;

type Gender = "female" | "male";
type Build = "slim" | "average" | "broad" | "full";
type ClothingStyle =
  | "collared_polo"
  | "blazer_jacket"
  | "casual_tee"
  | "blouse_cardigan"
  | "dress"
  | "sweater_knit";
type HairStyle =
  | "short_crop"
  | "side_part"
  | "curly_fade"
  | "bob"
  | "long_wavy"
  | "bun_updo"
  | "ponytail"
  | "distinguished_short";
type DiningPose = "table_rest" | "conversing" | "relaxed_lap" | "leaning_in";

interface GuestProfile {
  gender: Gender;
  build: Build;
  isMature: boolean;
  skinTone: string;
  lipTone: string;
  hairColor: string;
  hairStyle: HairStyle;
  eyeColor: string;
  hasBeard: boolean;
  clothingStyle: ClothingStyle;
  topColor: string;
  bottomColor: string;
  innerShirtColor: string;
  shoeColor: string;
  pose: DiningPose;
  heightScale: number;
  shoulderScale: number;
  waistScale: number;
  hipScale: number;
  headYaw: number;
  headPitch: number;
  torsoPitch: number;
  talkSide: 1 | -1;
}

// ─── Fast Deterministic Hash ─────────────────────────────────────────────────

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextRand(state: { s: number }): number {
  let x = state.s || 123456789;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.s = x >>> 0;
  return state.s / 4294967296;
}

function pick<T>(arr: readonly T[], state: { s: number }): T {
  return arr[Math.floor(nextRand(state) * arr.length) % arr.length];
}

function tintLipFromSkin(skinHex: string): string {
  const c = new THREE.Color(skinHex);
  c.offsetHSL(-0.015, 0.14, -0.14);
  return `#${c.getHexString()}`;
}

function tintGroupClothing(groupHex: string, shift: number): string {
  const c = new THREE.Color(groupHex);
  // Preserve unmistakable party hue while giving slight fabric variety per diner
  c.offsetHSL(0, shift * 0.04, shift * 0.055);
  return `#${c.getHexString()}`;
}

function buildGuestProfile(seedKey: string, groupColorHex: string): GuestProfile {
  const state = { s: hashString(seedKey) };
  const gender: Gender = nextRand(state) < 0.5 ? "female" : "male";
  const isMature = nextRand(state) < 0.24;

  const buildRoll = nextRand(state);
  const build: Build =
    buildRoll < 0.22
      ? "slim"
      : buildRoll < 0.62
      ? "average"
      : buildRoll < 0.84
      ? "broad"
      : "full";

  const skinTone = pick(SKIN_TONES, state);
  const lipTone = tintLipFromSkin(skinTone);
  const eyeColor = pick(EYE_COLORS, state);

  const hairColor = isMature && nextRand(state) < 0.62
    ? pick(["#686b72", "#a3a7b0", "#2a1d17"] as const, state)
    : pick(HAIR_COLORS.slice(0, 6), state);

  const hairStyle: HairStyle =
    gender === "female"
      ? pick(["bob", "long_wavy", "bun_updo", "ponytail", "short_crop"] as const, state)
      : isMature
      ? pick(["distinguished_short", "side_part", "short_crop"] as const, state)
      : pick(["short_crop", "side_part", "curly_fade", "distinguished_short"] as const, state);

  const hasBeard = gender === "male" && nextRand(state) < (isMature ? 0.55 : 0.34);

  const clothingStyle: ClothingStyle =
    gender === "female"
      ? pick(["blouse_cardigan", "dress", "blazer_jacket", "casual_tee", "sweater_knit"] as const, state)
      : pick(["collared_polo", "blazer_jacket", "casual_tee", "sweater_knit"] as const, state);

  const shadeShift = Math.round((nextRand(state) * 2 - 1) * 2) / 2;
  const topColor = tintGroupClothing(groupColorHex, shadeShift);
  const bottomColor = pick(TROUSER_COLORS, state);
  const innerShirtColor = pick(INNER_SHIRT_COLORS, state);
  const shoeColor = pick(SHOE_COLORS, state);
  const pose = pick(["table_rest", "conversing", "relaxed_lap", "leaning_in"] as const, state);

  const heightScale =
    (gender === "female" ? 0.94 : 1.0) + (nextRand(state) * 0.09 - 0.035);

  const buildFactor =
    build === "slim" ? 0.92 : build === "broad" ? 1.09 : build === "full" ? 1.13 : 1.0;

  const shoulderScale = (gender === "male" ? 1.06 : 0.91) * buildFactor;
  const waistScale = (build === "full" ? 1.16 : build === "slim" ? 0.9 : 1.0) * (gender === "female" ? 0.91 : 1.0);
  const hipScale = (gender === "female" ? 1.07 : 0.97) * (build === "full" ? 1.1 : build === "slim" ? 0.93 : 1.0);

  const talkSide: 1 | -1 = nextRand(state) < 0.5 ? 1 : -1;
  const headYaw = pose === "conversing" ? talkSide * (0.12 + nextRand(state) * 0.14) : (nextRand(state) - 0.5) * 0.22;
  const headPitch = pose === "leaning_in" ? 0.06 : pose === "table_rest" ? 0.035 : (nextRand(state) - 0.5) * 0.06;
  const torsoPitch = pose === "leaning_in" ? 0.11 : pose === "table_rest" ? 0.055 : pose === "conversing" ? 0.04 : 0.0;

  return {
    gender,
    build,
    isMature,
    skinTone,
    lipTone,
    hairColor,
    hairStyle,
    eyeColor,
    hasBeard,
    clothingStyle,
    topColor,
    bottomColor,
    innerShirtColor,
    shoeColor,
    pose,
    heightScale,
    shoulderScale,
    waistScale,
    hipScale,
    headYaw,
    headPitch,
    torsoPitch,
    talkSide,
  };
}

// ─── Procedural Shared Textures (Cached Once Across All Guests) ──────────────

interface AvatarTextureCache {
  skinBump: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  hairBump: THREE.CanvasTexture;
}

let textureCache: AvatarTextureCache | null = null;

function createMicroBumpTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeat = 2
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.needsUpdate = true;
  return tex;
}

function getAvatarTextures(): AvatarTextureCache | null {
  if (typeof document === "undefined") return null;
  if (textureCache) return textureCache;

  // Soft organic skin micro-grain
  const skinBump = createMicroBumpTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, s, s);
      let seed = 424242;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < 1600; i++) {
        const v = Math.floor(114 + rand() * 28);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * s, rand() * s, 2, 2);
      }
    },
    3
  );

  // Subtle woven cotton/linen fabric texture
  const fabricBump = createMicroBumpTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#7c7c7c";
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 4) {
        ctx.fillStyle = y % 8 === 0 ? "#8e8e8e" : "#707070";
        ctx.fillRect(0, y, s, 2);
      }
      for (let x = 0; x < s; x += 4) {
        ctx.fillStyle = x % 8 === 0 ? "rgba(155,155,155,0.45)" : "rgba(95,95,95,0.45)";
        ctx.fillRect(x, 0, 2, s);
      }
    },
    4
  );

  // Directional hair strand bump texture
  const hairBump = createMicroBumpTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#787878";
      ctx.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 2) {
        const tone = 95 + ((x * 37) % 65);
        ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
        ctx.fillRect(x, 0, 1.4, s);
      }
    },
    2
  );

  textureCache = { skinBump, fabricBump, hairBump };
  return textureCache;
}

// ─── Sculpted Shared Geometry Cache (Single Allocation for Entire Scene) ─────

interface AvatarGeoCache {
  headMale: THREE.BufferGeometry;
  headFemale: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  nose: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  eyeBall: THREE.BufferGeometry;
  iris: THREE.BufferGeometry;
  eyebrow: THREE.BufferGeometry;
  lipUpper: THREE.BufferGeometry;
  lipLower: THREE.BufferGeometry;
  beardJaw: THREE.BufferGeometry;
  torsoMale: THREE.BufferGeometry;
  torsoFemale: THREE.BufferGeometry;
  pelvis: THREE.BufferGeometry;
  collarRing: THREE.BufferGeometry;
  jacketLapel: THREE.BufferGeometry;
  beltRing: THREE.BufferGeometry;
  skirtDrape: THREE.BufferGeometry;
  shoulder: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  sleeveShort: THREE.BufferGeometry;
  elbow: THREE.BufferGeometry;
  forearm: THREE.BufferGeometry;
  wristCuff: THREE.BufferGeometry;
  palm: THREE.BufferGeometry;
  thumb: THREE.BufferGeometry;
  fingers: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  knee: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  shoeUpper: THREE.BufferGeometry;
  shoeToe: THREE.BufferGeometry;
  shoeSole: THREE.BufferGeometry;
  // Hair geometries
  hairCapBase: THREE.BufferGeometry;
  hairShortTop: THREE.BufferGeometry;
  hairSidePart: THREE.BufferGeometry;
  hairCurlPuff: THREE.BufferGeometry;
  hairBobShell: THREE.BufferGeometry;
  hairLongBack: THREE.BufferGeometry;
  hairLongSide: THREE.BufferGeometry;
  hairBun: THREE.BufferGeometry;
  hairPonytail: THREE.BufferGeometry;
  hairBand: THREE.BufferGeometry;
}

let geoCache: AvatarGeoCache | null = null;

function createSculptedHead(isFemale: boolean): THREE.BufferGeometry {
  // Lathe profile from chin (y=-0.105) up through jaw, cheeks, temples, crown (y=+0.125)
  const pts = isFemale
    ? [
        new THREE.Vector2(0.0, -0.102),
        new THREE.Vector2(0.032, -0.095),
        new THREE.Vector2(0.062, -0.072),
        new THREE.Vector2(0.079, -0.035),
        new THREE.Vector2(0.088, 0.005),
        new THREE.Vector2(0.091, 0.045),
        new THREE.Vector2(0.086, 0.082),
        new THREE.Vector2(0.064, 0.109),
        new THREE.Vector2(0.032, 0.122),
        new THREE.Vector2(0.0, 0.126),
      ]
    : [
        new THREE.Vector2(0.0, -0.106),
        new THREE.Vector2(0.04, -0.098),
        new THREE.Vector2(0.071, -0.074),
        new THREE.Vector2(0.084, -0.035),
        new THREE.Vector2(0.092, 0.008),
        new THREE.Vector2(0.094, 0.048),
        new THREE.Vector2(0.088, 0.086),
        new THREE.Vector2(0.066, 0.112),
        new THREE.Vector2(0.034, 0.125),
        new THREE.Vector2(0.0, 0.129),
      ];
  const geo = new THREE.LatheGeometry(pts, 20);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Elongate head front-to-back slightly for realistic cranial proportion
    z *= 1.12;
    x *= isFemale ? 0.92 : 0.96;
    // Project chin and jaw slightly forward (+Z) and flatten cheeks softly
    if (z > 0 && y < -0.025) {
      z += (-0.025 - y) * 0.22;
      x *= isFemale ? 0.88 : 0.94;
    }
    // Slight occiput fullness at back of skull
    if (z < 0 && y > 0.0) {
      z *= 1.07;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createContouredBeard(headGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const src = headGeo.toNonIndexed();
  const pos = src.attributes.position;
  const norm = src.attributes.normal;
  const outPos: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const keep = [i, i + 1, i + 2].every((idx) => {
      const y = pos.getY(idx);
      const z = pos.getZ(idx);
      return y < -0.048 && z > 0.012;
    });
    if (!keep) continue;
    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const nx = norm ? norm.getX(idx) : 0;
      const ny = norm ? norm.getY(idx) : 0;
      const nz = norm ? norm.getZ(idx) : 1;
      outPos.push(
        pos.getX(idx) + nx * 0.004,
        pos.getY(idx) + ny * 0.003,
        pos.getZ(idx) + nz * 0.004
      );
    }
  }
  const beard = new THREE.BufferGeometry();
  beard.setAttribute("position", new THREE.Float32BufferAttribute(outPos, 3));
  beard.computeVertexNormals();
  src.dispose();
  return beard;
}

function createSculptedTorso(isFemale: boolean): THREE.BufferGeometry {
  // Lathe from hip base (y=0) through waist, ribcage, chest to collarbone (y=0.45)
  const pts = isFemale
    ? [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.125, 0.015),
        new THREE.Vector2(0.12, 0.08),
        new THREE.Vector2(0.104, 0.155), // tapered waist
        new THREE.Vector2(0.124, 0.255),
        new THREE.Vector2(0.142, 0.345), // bust/chest
        new THREE.Vector2(0.15, 0.405),  // shoulders
        new THREE.Vector2(0.095, 0.435),
        new THREE.Vector2(0.056, 0.448),
        new THREE.Vector2(0.0, 0.45),
      ]
    : [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.132, 0.015),
        new THREE.Vector2(0.128, 0.095),
        new THREE.Vector2(0.122, 0.165),
        new THREE.Vector2(0.146, 0.27),
        new THREE.Vector2(0.168, 0.36),  // broad chest
        new THREE.Vector2(0.175, 0.415), // shoulders
        new THREE.Vector2(0.105, 0.444),
        new THREE.Vector2(0.062, 0.456),
        new THREE.Vector2(0.0, 0.458),
      ];
  const geo = new THREE.LatheGeometry(pts, 18);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    // Flatten torso depth front-to-back like real human ribcage
    z *= isFemale ? 0.66 : 0.64;
    if (isFemale && z > 0 && y > 0.23 && y < 0.37) {
      const bustCurve = Math.sin(((y - 0.23) / 0.14) * Math.PI);
      z += bustCurve * 0.026 * (1 - Math.min(1, Math.abs(x) / 0.14));
    } else if (!isFemale && z > 0 && y > 0.26 && y < 0.41) {
      const pecCurve = Math.sin(((y - 0.26) / 0.15) * Math.PI);
      z += pecCurve * 0.014;
    }
    x *= isFemale ? 1.0 : 1.04;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createTaperedLimb(
  rTop: number,
  rBottom: number,
  length: number,
  radialSegs = 10
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, length, radialSegs, 1);
  // Anchor top at origin (0,0,0), extending down along -Y to -length
  geo.translate(0, -length / 2, 0);
  return geo;
}

function getAvatarGeos(): AvatarGeoCache {
  if (geoCache) return geoCache;

  const ponytailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.02, -0.095),
    new THREE.Vector3(0, -0.01, -0.145),
    new THREE.Vector3(0, -0.11, -0.165),
    new THREE.Vector3(0, -0.22, -0.15),
  ]);

  const noseGeo = new THREE.ConeGeometry(0.016, 0.044, 8);
  noseGeo.rotateX(Math.PI * 0.42);

  const hairCap = new THREE.SphereGeometry(0.099, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  hairCap.scale(0.97, 1.02, 1.15);

  const bobShell = new THREE.SphereGeometry(0.112, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.78);
  bobShell.scale(0.98, 1.1, 1.12);

  geoCache = {
    headMale: createSculptedHead(false),
    headFemale: createSculptedHead(true),
    neck: new THREE.CylinderGeometry(0.042, 0.05, 0.095, 12),
    nose: noseGeo,
    ear: new THREE.SphereGeometry(0.021, 8, 6),
    eyeBall: new THREE.SphereGeometry(0.013, 10, 8),
    iris: new THREE.SphereGeometry(0.0072, 8, 6),
    eyebrow: new THREE.BoxGeometry(0.028, 0.0055, 0.008),
    lipUpper: new THREE.BoxGeometry(0.032, 0.006, 0.01),
    lipLower: new THREE.BoxGeometry(0.028, 0.0068, 0.011),
    beardJaw: new THREE.BufferGeometry(),
    torsoMale: createSculptedTorso(false),
    torsoFemale: createSculptedTorso(true),
    pelvis: new THREE.SphereGeometry(0.125, 14, 10),
    collarRing: new THREE.TorusGeometry(0.068, 0.016, 8, 18),
    jacketLapel: new THREE.BoxGeometry(0.048, 0.27, 0.024),
    beltRing: new THREE.TorusGeometry(0.118, 0.011, 6, 18),
    skirtDrape: new THREE.CylinderGeometry(0.135, 0.185, 0.24, 16, 1, false),
    shoulder: new THREE.SphereGeometry(0.052, 10, 8),
    upperArm: createTaperedLimb(0.048, 0.039, 0.27, 10),
    sleeveShort: createTaperedLimb(0.054, 0.048, 0.12, 10),
    elbow: new THREE.SphereGeometry(0.037, 8, 6),
    forearm: createTaperedLimb(0.036, 0.028, 0.24, 10),
    wristCuff: new THREE.CylinderGeometry(0.033, 0.031, 0.034, 10),
    palm: new THREE.BoxGeometry(0.052, 0.02, 0.062),
    thumb: new THREE.CapsuleGeometry(0.0075, 0.022, 4, 6),
    fingers: new THREE.BoxGeometry(0.048, 0.016, 0.036),
    thigh: createTaperedLimb(0.066, 0.05, 0.39, 12),
    knee: new THREE.SphereGeometry(0.051, 10, 8),
    shin: createTaperedLimb(0.049, 0.036, 0.44, 10),
    shoeUpper: new THREE.BoxGeometry(0.078, 0.052, 0.155),
    shoeToe: new THREE.SphereGeometry(0.041, 10, 8),
    shoeSole: new THREE.BoxGeometry(0.082, 0.016, 0.175),
    hairCapBase: hairCap,
    hairShortTop: new THREE.SphereGeometry(0.088, 12, 8),
    hairSidePart: new THREE.BoxGeometry(0.115, 0.048, 0.135),
    hairCurlPuff: new THREE.SphereGeometry(0.032, 8, 6),
    hairBobShell: bobShell,
    hairLongBack: new THREE.CylinderGeometry(0.1, 0.125, 0.28, 14),
    hairLongSide: new THREE.CapsuleGeometry(0.03, 0.19, 5, 8),
    hairBun: new THREE.SphereGeometry(0.048, 10, 8),
    hairPonytail: new THREE.TubeGeometry(ponytailCurve, 10, 0.03, 8, false),
    hairBand: new THREE.TorusGeometry(0.028, 0.007, 6, 12),
  };

  // Build contoured beard shell directly from the sculpted male head so it hugs jaw & chin below the lips
  geoCache.beardJaw.dispose();
  geoCache.beardJaw = createContouredBeard(geoCache.headMale);

  // Align collar & belt rings horizontally
  geoCache.collarRing.rotateX(Math.PI / 2);
  geoCache.beltRing.rotateX(Math.PI / 2);

  // Align hair long back softly tapered & curved
  geoCache.hairLongBack.scale(1.02, 1.0, 0.55);

  // Orient shoe toe cap smoothly
  geoCache.shoeToe.scale(0.95, 0.64, 1.15);

  return geoCache;
}

// ─── Material Cache (Reuses GPU Materials Cleanly) ───────────────────────────

const materialCache = new Map<string, THREE.MeshStandardMaterial>();

function getStdMaterial(
  key: string,
  params: THREE.MeshStandardMaterialParameters
): THREE.MeshStandardMaterial {
  const existing = materialCache.get(key);
  if (existing) return existing;
  const mat = new THREE.MeshStandardMaterial(params);
  materialCache.set(key, mat);
  return mat;
}

// ─── Sub-component: Articulated Arm + Sculpted Hand ──────────────────────────

function DinerArm({
  side,
  geos,
  isLongSleeve,
  topMat,
  skinMat,
  innerMat,
  pose,
  isBooth,
  tableEdgeZ,
  seatTopY,
}: {
  side: 1 | -1;
  geos: AvatarGeoCache;
  isLongSleeve: boolean;
  topMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  innerMat: THREE.MeshStandardMaterial;
  pose: DiningPose;
  isBooth: boolean;
  tableEdgeZ: number;
  seatTopY: number;
}) {
  // Choose natural angles so hands rest either directly on table rim or naturally on lap
  const gestureUp = pose === "conversing" && side === 1;
  const onTable = pose === "table_rest" || pose === "leaning_in" || (pose === "conversing" && side === -1);

  let shoulderRx = -0.35;
  let shoulderRz = side * 0.14;
  let elbowRx = -1.1;
  let elbowRy = -side * 0.12;
  let forearmScale = 1.0;

  if (isBooth && onTable) {
    shoulderRx = pose === "leaning_in" ? -0.78 : -0.74;
    shoulderRz = side * 0.1;
    elbowRx = -1.32;
    elbowRy = -side * 0.18;
    forearmScale = 1.0;
  } else if (onTable) {
    shoulderRx = pose === "leaning_in" ? -0.68 : -0.62;
    shoulderRz = side * 0.11;
    elbowRx = pose === "leaning_in" ? -1.12 : -1.22;
    elbowRy = -side * 0.2;
    forearmScale = Math.min(1.22, Math.max(1.0, 0.88 + tableEdgeZ * 0.42));
  } else if (gestureUp) {
    shoulderRx = -0.58;
    shoulderRz = side * 0.2;
    elbowRx = -1.46;
    elbowRy = -side * 0.28;
    forearmScale = 1.0;
  } else {
    // Relaxed lap rest — hands descend gently onto thighs
    shoulderRx = seatTopY < 0.49 ? -0.18 : -0.22;
    shoulderRz = side * 0.12;
    elbowRx = -1.22;
    elbowRy = -side * 0.25;
  }

  return (
    <group
      position={[side * 0.182, 0.388, 0.005]}
      rotation={[shoulderRx, 0, shoulderRz]}
    >
      {/* Shoulder deltoid cap */}
      <mesh geometry={geos.shoulder} material={topMat} />
      {/* Upper arm or sleeve */}
      <mesh
        geometry={geos.upperArm}
        material={isLongSleeve ? topMat : skinMat}
      />
      {!isLongSleeve && (
        <mesh geometry={geos.sleeveShort} material={topMat} />
      )}
      {/* Elbow joint + Forearm */}
      <group position={[0, -0.265, 0]} rotation={[elbowRx, elbowRy, 0]}>
        <mesh geometry={geos.elbow} material={isLongSleeve ? topMat : skinMat} />
        <mesh
          geometry={geos.forearm}
          material={isLongSleeve ? topMat : skinMat}
          scale={[1, forearmScale, 1]}
        />
        {isLongSleeve && (
          <mesh
            geometry={geos.wristCuff}
            material={innerMat}
            position={[0, -0.225 * forearmScale, 0]}
          />
        )}
        {/* Sculpted Hand (palm + thumb + curved fingers) */}
        <group
          position={[0, -0.245 * forearmScale, 0.015]}
          rotation={[Math.PI * 0.48, 0, side * 0.1]}
        >
          <mesh geometry={geos.palm} material={skinMat} />
          <mesh
            geometry={geos.thumb}
            material={skinMat}
            position={[-side * 0.032, 0.002, 0.008]}
            rotation={[Math.PI * 0.38, 0, side * 0.55]}
          />
          <mesh
            geometry={geos.fingers}
            material={skinMat}
            position={[0, -0.004, 0.044]}
            rotation={[0.24, 0, 0]}
          />
        </group>
      </group>
    </group>
  );
}

// ─── Sub-component: Diverse Sculpted Hairstyles ──────────────────────────────

function DinerHair({
  style,
  geos,
  hairMat,
  bandMat,
}: {
  style: HairStyle;
  geos: AvatarGeoCache;
  hairMat: THREE.MeshStandardMaterial;
  bandMat: THREE.MeshStandardMaterial;
}) {
  switch (style) {
    case "short_crop":
      return (
        <group position={[0, 0.015, -0.005]}>
          <mesh geometry={geos.hairCapBase} material={hairMat} />
          <mesh
            geometry={geos.hairShortTop}
            material={hairMat}
            position={[0, 0.068, 0.015]}
            scale={[0.88, 0.44, 0.96]}
          />
        </group>
      );
    case "side_part":
      return (
        <group position={[0, 0.014, -0.004]}>
          <mesh geometry={geos.hairCapBase} material={hairMat} />
          <mesh
            geometry={geos.hairSidePart}
            material={hairMat}
            position={[0.014, 0.092, 0.022]}
            rotation={[-0.14, 0.12, -0.18]}
          />
        </group>
      );
    case "curly_fade":
      return (
        <group position={[0, 0.02, -0.004]}>
          <mesh geometry={geos.hairCapBase} material={hairMat} scale={[0.96, 0.85, 0.96]} />
          {[
            [0, 0.105, 0.03],
            [-0.045, 0.096, 0.02],
            [0.045, 0.096, 0.02],
            [-0.028, 0.108, -0.025],
            [0.028, 0.108, -0.025],
            [0, 0.098, -0.062],
            [-0.056, 0.082, -0.02],
            [0.056, 0.082, -0.02],
          ].map(([cx, cy, cz], idx) => (
            <mesh
              key={idx}
              geometry={geos.hairCurlPuff}
              material={hairMat}
              position={[cx, cy, cz]}
              scale={[1.05, 0.92, 1.05]}
            />
          ))}
        </group>
      );
    case "bob":
      return (
        <group position={[0, 0.012, -0.012]}>
          <mesh geometry={geos.hairBobShell} material={hairMat} />
          <mesh
            geometry={geos.hairLongSide}
            material={hairMat}
            position={[-0.086, -0.028, 0.022]}
            rotation={[0.08, 0, 0.12]}
            scale={[0.85, 0.62, 1.05]}
          />
          <mesh
            geometry={geos.hairLongSide}
            material={hairMat}
            position={[0.086, -0.028, 0.022]}
            rotation={[0.08, 0, -0.12]}
            scale={[0.85, 0.62, 1.05]}
          />
        </group>
      );
    case "long_wavy":
      return (
        <group position={[0, 0.016, -0.008]}>
          <mesh geometry={geos.hairBobShell} material={hairMat} scale={[1.0, 0.92, 1.02]} />
          <mesh
            geometry={geos.hairLongBack}
            material={hairMat}
            position={[0, -0.135, -0.068]}
            rotation={[0.14, 0, 0]}
          />
          <mesh
            geometry={geos.hairLongSide}
            material={hairMat}
            position={[-0.09, -0.095, 0.028]}
            rotation={[0.08, 0, 0.1]}
          />
          <mesh
            geometry={geos.hairLongSide}
            material={hairMat}
            position={[0.09, -0.095, 0.028]}
            rotation={[0.08, 0, -0.1]}
          />
        </group>
      );
    case "bun_updo":
      return (
        <group position={[0, 0.014, -0.006]}>
          <mesh geometry={geos.hairCapBase} material={hairMat} />
          <mesh
            geometry={geos.hairBun}
            material={hairMat}
            position={[0, 0.062, -0.118]}
          />
          <mesh
            geometry={geos.hairBand}
            material={bandMat}
            position={[0, 0.056, -0.092]}
            rotation={[Math.PI * 0.42, 0, 0]}
          />
        </group>
      );
    case "ponytail":
      return (
        <group position={[0, 0.014, -0.006]}>
          <mesh geometry={geos.hairCapBase} material={hairMat} />
          <mesh
            geometry={geos.hairBand}
            material={bandMat}
            position={[0, 0.026, -0.102]}
            rotation={[Math.PI * 0.48, 0, 0]}
          />
          <mesh geometry={geos.hairPonytail} material={hairMat} />
        </group>
      );
    case "distinguished_short":
    default:
      return (
        <group position={[0, 0.022, -0.016]}>
          <mesh geometry={geos.hairCapBase} material={hairMat} scale={[0.97, 0.86, 0.96]} />
        </group>
      );
  }
}

// ─── Main Export: Realistic Seated Human Customer ────────────────────────────

export interface RealisticGuestAvatarProps {
  seatPosition: [number, number, number];
  seatRotation: number;
  groupColor: string;
  seedKey: string;
  dimmed?: boolean;
  isBooth?: boolean;
  isSofa?: boolean;
  tableEdgeZ?: number;
}

export const RealisticGuestAvatar = React.memo(function RealisticGuestAvatar({
  seatPosition,
  seatRotation,
  groupColor,
  seedKey,
  dimmed = false,
  isBooth = false,
  isSofa = false,
  tableEdgeZ = 0.46,
}: RealisticGuestAvatarProps) {
  const geos = useMemo(() => getAvatarGeos(), []);
  const textures = useMemo(() => getAvatarTextures(), []);
  const profile = useMemo(() => buildGuestProfile(seedKey, groupColor), [seedKey, groupColor]);

  // Exact seat surface elevation matching DineFloorScene chair/booth/sofa boxes
  const seatTopY = isSofa ? 0.42 : isBooth ? 0.475 : 0.52;
  const hipZ = isSofa ? -0.04 : isBooth ? 0.025 : -0.045;
  const hipY = seatTopY + 0.068;

  const isFemale = profile.gender === "female";
  const isDress = profile.clothingStyle === "dress";
  const isLongSleeve =
    profile.clothingStyle === "blazer_jacket" || profile.clothingStyle === "sweater_knit";

  const skinHex = dimmed ? "#7c736d" : profile.skinTone;
  const topHex = dimmed ? "#4f4a59" : profile.topColor;
  const bottomHex = dimmed ? "#3c3745" : isDress ? profile.skinTone : profile.bottomColor;
  const dressSkirtHex = dimmed ? "#4f4a59" : profile.topColor;
  const hairHex = dimmed ? "#3a363f" : profile.hairColor;
  const innerHex = dimmed ? "#6a6672" : profile.innerShirtColor;
  const shoeHex = dimmed ? "#2d2a33" : profile.shoeColor;
  const lipHex = dimmed ? "#6f6262" : profile.lipTone;

  const skinMat = getStdMaterial(`skin-${skinHex}`, {
    color: skinHex,
    roughness: 0.64,
    metalness: 0.02,
    bumpMap: textures?.skinBump ?? null,
    bumpScale: 0.002,
  });
  const lipMat = getStdMaterial(`lip-${lipHex}`, {
    color: lipHex,
    roughness: 0.48,
    metalness: 0.04,
  });
  const topMat = getStdMaterial(`top-${topHex}`, {
    color: topHex,
    roughness: 0.84,
    metalness: 0.02,
    bumpMap: textures?.fabricBump ?? null,
    bumpScale: 0.005,
  });
  const innerMat = getStdMaterial(`inner-${innerHex}`, {
    color: innerHex,
    roughness: 0.86,
    metalness: 0.01,
    bumpMap: textures?.fabricBump ?? null,
    bumpScale: 0.004,
  });
  const bottomMat = getStdMaterial(`bottom-${bottomHex}`, {
    color: bottomHex,
    roughness: 0.88,
    metalness: 0.02,
    bumpMap: textures?.fabricBump ?? null,
    bumpScale: 0.005,
  });
  const dressSkirtMat = getStdMaterial(`skirt-${dressSkirtHex}`, {
    color: dressSkirtHex,
    roughness: 0.82,
    metalness: 0.02,
    bumpMap: textures?.fabricBump ?? null,
    bumpScale: 0.005,
  });
  const hairMat = getStdMaterial(`hair-${hairHex}`, {
    color: hairHex,
    roughness: 0.48,
    metalness: 0.08,
    bumpMap: textures?.hairBump ?? null,
    bumpScale: 0.006,
  });
  const eyeWhiteMat = getStdMaterial("eye-white", {
    color: "#f8fafc",
    roughness: 0.16,
    metalness: 0.05,
  });
  const irisMat = getStdMaterial(`iris-${dimmed ? "#333" : profile.eyeColor}`, {
    color: dimmed ? "#333333" : profile.eyeColor,
    roughness: 0.12,
    metalness: 0.1,
  });
  const beltMat = getStdMaterial(`belt-leather-${dimmed ? "dim" : "lit"}`, {
    color: dimmed ? "#2d2a33" : "#27201a",
    roughness: 0.55,
    metalness: 0.18,
  });
  const shoeMat = getStdMaterial(`shoe-${shoeHex}`, {
    color: shoeHex,
    roughness: 0.52,
    metalness: 0.1,
  });
  const soleMat = getStdMaterial(`shoe-sole-${dimmed ? "dim" : "lit"}`, {
    color: dimmed ? "#423e4a" : "#e5e7eb",
    roughness: 0.85,
  });
  const bandMat = getStdMaterial(`band-${topHex}`, {
    color: topHex,
    roughness: 0.7,
  });

  // Leg reach & exact floor contact (`y = 0`)
  const thighLength = isBooth ? 0.31 : 0.36;
  const kneeZ = hipZ + thighLength;
  const kneeY = seatTopY + 0.062;
  const shinLength = Math.max(0.32, kneeY - 0.052);
  const effectivePose: DiningPose = isSofa ? "relaxed_lap" : profile.pose;

  return (
    <group position={seatPosition} rotation={[0, seatRotation, 0]}>
      {/* Pelvis / Hips seated directly on chair/booth surface */}
      <mesh
        geometry={geos.pelvis}
        material={isDress ? dressSkirtMat : bottomMat}
        position={[0, hipY, hipZ]}
        scale={[profile.hipScale * 0.98, 0.56, 0.86]}
      />

      {/* Skirt drape for dress clothing style */}
      {isDress && (
        <mesh
          geometry={geos.skirtDrape}
          material={dressSkirtMat}
          position={[0, kneeY + 0.015, hipZ + 0.16]}
          rotation={[Math.PI * 0.44, 0, 0]}
          scale={[profile.hipScale * 0.98, 1.0, 0.52]}
        />
      )}

      {/* Seated Left & Right Legs (Thighs under table, knees bent ~90°, shins to floor, shoes flat at y=0) */}
      {([-1, 1] as const).map((side) => {
        const legX = side * 0.088 * profile.hipScale;
        const toeOut = side * 0.09;
        return (
          <group key={side}>
            {/* Thigh */}
            <mesh
              geometry={geos.thigh}
              material={isDress ? dressSkirtMat : bottomMat}
              position={[legX, hipY - 0.004, hipZ + 0.01]}
              rotation={[-Math.PI * 0.495, side * -0.05, 0]}
              scale={[isDress ? 1.08 : 1.0, thighLength / 0.39, 0.92]}
            />
            {/* Knee */}
            <mesh
              geometry={geos.knee}
              material={isDress ? skinMat : bottomMat}
              position={[legX + side * 0.012, kneeY, kneeZ]}
              scale={[0.92, 0.95, 0.95]}
            />
            {/* Shin / Calf */}
            <mesh
              geometry={geos.shin}
              material={isDress ? skinMat : bottomMat}
              position={[legX + side * 0.012, kneeY - 0.01, kneeZ]}
              rotation={[-0.08, 0, 0]}
              scale={[0.92, shinLength / 0.44, 0.92]}
            />
            {/* Shoe resting flat on floor y=0 */}
            <group
              position={[legX + side * 0.016, 0.0, kneeZ + 0.055]}
              rotation={[0, toeOut, 0]}
            >
              <mesh
                geometry={geos.shoeSole}
                material={soleMat}
                position={[0, 0.008, 0.032]}
              />
              <mesh
                geometry={geos.shoeUpper}
                material={shoeMat}
                position={[0, 0.034, 0.012]}
              />
              <mesh
                geometry={geos.shoeToe}
                material={shoeMat}
                position={[0, 0.032, 0.092]}
              />
            </group>
          </group>
        );
      })}

      {/* Upper Body Group (Subtle natural posture lean & height scaling) */}
      <group
        position={[0, hipY + 0.025, hipZ - 0.01]}
        rotation={[profile.torsoPitch, 0, 0]}
        scale={[profile.shoulderScale, profile.heightScale, 1.0]}
      >
        {/* Sculpted Torso */}
        <mesh
          geometry={isFemale ? geos.torsoFemale : geos.torsoMale}
          material={topMat}
          scale={[profile.waistScale * 0.98, 1.0, 1.0]}
        />

        {/* Belt / Waistband */}
        {!isDress && (
          <mesh
            geometry={geos.beltRing}
            material={beltMat}
            position={[0, 0.035, 0]}
            scale={[profile.waistScale * 1.06, 1.0, 0.72]}
          />
        )}

        {/* Style-specific clothing layers */}
        {profile.clothingStyle === "blazer_jacket" && (
          <>
            {/* Inner contrasting tee panel visible between open lapels */}
            <mesh position={[0, 0.285, 0.095]} scale={[0.09, 0.24, 0.03]} material={innerMat}>
              <boxGeometry args={[1, 1, 1]} />
            </mesh>
            {/* Left & Right structured lapels */}
            <mesh
              geometry={geos.jacketLapel}
              material={topMat}
              position={[-0.064, 0.29, 0.098]}
              rotation={[-0.06, 0.14, 0.12]}
            />
            <mesh
              geometry={geos.jacketLapel}
              material={topMat}
              position={[0.064, 0.29, 0.098]}
              rotation={[-0.06, -0.14, -0.12]}
            />
          </>
        )}

        {(profile.clothingStyle === "collared_polo" || profile.clothingStyle === "blouse_cardigan") && (
          <mesh
            geometry={geos.collarRing}
            material={profile.clothingStyle === "blouse_cardigan" ? innerMat : topMat}
            position={[0, 0.432, 0.008]}
            scale={[1.05, 1.0, 0.95]}
          />
        )}

        {(profile.clothingStyle === "casual_tee" || profile.clothingStyle === "sweater_knit") && (
          <mesh
            geometry={geos.collarRing}
            material={topMat}
            position={[0, 0.434, 0.006]}
            scale={[0.92, 0.65, 0.85]}
          />
        )}

        {/* Articulated Left & Right Arms + Sculpted Hands */}
        <DinerArm
          side={-1}
          geos={geos}
          isLongSleeve={isLongSleeve}
          topMat={topMat}
          skinMat={skinMat}
          innerMat={innerMat}
          pose={effectivePose}
          isBooth={isBooth}
          tableEdgeZ={tableEdgeZ}
          seatTopY={seatTopY}
        />
        <DinerArm
          side={1}
          geos={geos}
          isLongSleeve={isLongSleeve}
          topMat={topMat}
          skinMat={skinMat}
          innerMat={innerMat}
          pose={effectivePose}
          isBooth={isBooth}
          tableEdgeZ={tableEdgeZ}
          seatTopY={seatTopY}
        />

        {/* Neck */}
        <mesh
          geometry={geos.neck}
          material={skinMat}
          position={[0, 0.478, 0.008]}
          rotation={[0.06, 0, 0]}
        />

        {/* Sculpted Head with Face, Ears, Facial Hair & Hairstyle */}
        <group
          position={[0, 0.595, 0.015]}
          rotation={[profile.headPitch, profile.headYaw, 0]}
          // Keep head proportions natural even for broader torso builds
          scale={[1 / profile.shoulderScale, 1, 1]}
        >
          {/* Head mesh */}
          <mesh
            geometry={isFemale ? geos.headFemale : geos.headMale}
            material={skinMat}
          />

          {/* Ears */}
          {([-1, 1] as const).map((side) => (
            <mesh
              key={side}
              geometry={geos.ear}
              material={skinMat}
              position={[side * (isFemale ? 0.082 : 0.088), 0.004, -0.008]}
              scale={[0.42, 1.12, 0.72]}
            />
          ))}

          {/* Eyes (sclera + colored iris/pupil) */}
          {([-1, 1] as const).map((side) => (
            <group key={side} position={[side * 0.032, 0.022, 0.095]}>
              <mesh geometry={geos.eyeBall} material={eyeWhiteMat} scale={[1.05, 0.76, 0.65]} />
              <mesh
                geometry={geos.iris}
                material={irisMat}
                position={[0, 0, 0.006]}
              />
              {/* Eyebrow */}
              <mesh
                geometry={geos.eyebrow}
                material={hairMat}
                position={[0, 0.022, 0.005]}
                rotation={[0, 0, side * (isFemale ? -0.1 : -0.05)]}
              />
            </group>
          ))}

          {/* Sculpted Nose */}
          <mesh
            geometry={geos.nose}
            material={skinMat}
            position={[0, -0.005, 0.112]}
          />

          {/* Sculpted Lips / Mouth */}
          <mesh
            geometry={geos.lipUpper}
            material={lipMat}
            position={[0, -0.044, 0.097]}
          />
          <mesh
            geometry={geos.lipLower}
            material={lipMat}
            position={[0, -0.052, 0.096]}
          />

          {/* Optional neat trimmed beard / facial hair on adult male diners */}
          {profile.hasBeard && (
            <mesh
              geometry={geos.beardJaw}
              material={hairMat}
              position={[0, 0, 0]}
            />
          )}

          {/* Hairstyle */}
          <DinerHair
            style={profile.hairStyle}
            geos={geos}
            hairMat={hairMat}
            bandMat={bandMat}
          />
        </group>
      </group>
    </group>
  );
});
