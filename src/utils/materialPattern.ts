import * as THREE from 'three';
import {
  getDefaultTileMeters,
  getEffectiveMaterialHex,
  getMaterialCapabilities,
  getMaterialPresetMeta,
  type MaterialCapabilities,
} from '../data/materials';
import type {
  BacksplashCorner,
  MaterialPreset,
  SurfaceMaterialSettings,
  Wall,
  WallBacksplash,
} from '../types/plan';
import { getWallArcLength } from './geometry';
import { uid } from './units';

export interface PatternResolveOptions {
  color?: string;
  secondaryColor?: string;
  textureScale?: number;
  textureRotDeg?: number;
  settings?: SurfaceMaterialSettings;
}

export interface ResolvedPatternMetrics {
  preset: MaterialPreset;
  capabilities: MaterialCapabilities;
  scale: number;
  rotDeg: number;
  primaryHex: string;
  secondaryHex: string;
  tileWidthMm: number;
  tileLengthMm: number;
  repeatWidthMm: number;
  repeatHeightMm: number;
  repeatWidthM: number;
  repeatHeightM: number;
  cellsX: number;
  cellsY: number;
  groutWidthMm: number;
  groutRatioX: number;
  groutRatioY: number;
  staggerPct: number;
  roughness: number;
  reflectivity: number;
  hasPattern: boolean;
}

const PLAIN_NO_PATTERN_PRESETS = new Set<MaterialPreset>([
  'paint',
  'satin_paint',
  'plastic_matte',
  'plastic_gloss',
  'glass',
]);

export function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

export function normalizeTextureScale(rawScale?: number): number {
  if (typeof rawScale !== 'number' || !Number.isFinite(rawScale) || rawScale <= 0) {
    return 1;
  }
  return clampNum(rawScale, 0.05, 8);
}

/**
 * Single source of truth for material pattern dimensions, colors, grout, stagger,
 * roughness, reflectivity, and real-world metric repeat sizes across 2D, Wall View, and 3D.
 * Larger `textureScale` always produces proportionally larger tiles/planks everywhere.
 */
export function resolvePatternMetrics(
  preset: MaterialPreset,
  opts: PatternResolveOptions = {}
): ResolvedPatternMetrics {
  const capabilities = getMaterialCapabilities(preset);
  const meta = getMaterialPresetMeta(preset);
  const scale = normalizeTextureScale(opts.textureScale);
  const rotDeg = Number.isFinite(opts.textureRotDeg) ? (opts.textureRotDeg as number) : 0;

  const primaryHex = getEffectiveMaterialHex(preset, opts.color);
  const rawSec =
    opts.secondaryColor ??
    opts.settings?.secondaryColor ??
    meta.previewSecondary ??
    meta.previewAccent ??
    '#334155';
  const secondaryHex = (rawSec || '#334155').toUpperCase();

  const cellsX = capabilities.cellsX ?? 1;
  const cellsY = capabilities.cellsY ?? 1;

  let tileWidthMm: number;
  let tileLengthMm: number;
  let repeatWidthMm: number;
  let repeatHeightMm: number;

  if (
    capabilities.supportsDimensions &&
    capabilities.defaultWidthMm &&
    capabilities.defaultLengthMm
  ) {
    const baseW = clampNum(
      opts.settings?.tileWidthMm ?? capabilities.defaultWidthMm,
      15,
      4000
    );
    const baseL = clampNum(
      opts.settings?.tileLengthMm ?? capabilities.defaultLengthMm,
      15,
      4000
    );
    tileWidthMm = baseW * scale;
    tileLengthMm = baseL * scale;
    repeatWidthMm = tileWidthMm * cellsX;
    repeatHeightMm = tileLengthMm * cellsY;
  } else {
    const baseMm = getDefaultTileMeters(preset) * 1000;
    tileWidthMm = baseMm * scale;
    tileLengthMm = baseMm * scale;
    repeatWidthMm = tileWidthMm;
    repeatHeightMm = tileLengthMm;
  }

  const groutWidthMm = capabilities.supportsGrout
    ? clampNum(opts.settings?.groutWidthMm ?? capabilities.defaultGroutMm ?? 3, 0, 40)
    : 0;

  const groutRatioX = clampNum(groutWidthMm / Math.max(10, repeatWidthMm), 0, 0.16);
  const groutRatioY = clampNum(groutWidthMm / Math.max(10, repeatHeightMm), 0, 0.16);

  const staggerPct = capabilities.supportsStagger
    ? clampNum(opts.settings?.staggerPct ?? capabilities.defaultStaggerPct ?? 50, 0, 50)
    : capabilities.defaultStaggerPct ?? 50;

  const roughness = clampNum(opts.settings?.roughness ?? meta.roughness, 0.04, 1);
  const reflectivity = clampNum(
    opts.settings?.reflectivity ?? capabilities.defaultReflectivity ?? 0.35,
    0,
    1
  );

  return {
    preset,
    capabilities,
    scale,
    rotDeg,
    primaryHex,
    secondaryHex,
    tileWidthMm,
    tileLengthMm,
    repeatWidthMm,
    repeatHeightMm,
    repeatWidthM: repeatWidthMm / 1000,
    repeatHeightM: repeatHeightMm / 1000,
    cellsX,
    cellsY,
    groutWidthMm,
    groutRatioX,
    groutRatioY,
    staggerPct,
    roughness,
    reflectivity,
    hasPattern: !PLAIN_NO_PATTERN_PRESETS.has(preset),
  };
}

export interface PlanarUVOriginOptions {
  originViewXM?: number;
  originYM?: number;
  wallLenForMirrorM?: number;
}

/**
 * Applies metric planar UV rotation + anisotropic division directly onto geometry UVs
 * (which must initially be in meters, e.g. Three.js ShapeGeometry / ExtrudeGeometry caps).
 * Rotating before dividing by (repeatWidthM, repeatHeightM) prevents any texture shearing
 * on rectangular plank/tile patterns at arbitrary angles, and guarantees 1:1 parity with 2D SVG.
 */
export function applyPlanarUVTransform(
  geo: THREE.BufferGeometry,
  repeatWidthM: number,
  repeatHeightM: number,
  rotDeg = 0,
  vertStart = 0,
  vertCount?: number,
  originOpts?: PlanarUVOriginOptions
): void {
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uvAttr) return;
  const safeW = Math.max(0.02, repeatWidthM);
  const safeH = Math.max(0.02, repeatHeightM);
  const theta = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const originXM = originOpts?.originViewXM ?? 0;
  const originYM = originOpts?.originYM ?? 0;
  const mirrorLenM = originOpts?.wallLenForMirrorM;

  const start = Math.max(0, vertStart);
  const end =
    vertCount !== undefined ? Math.min(uvAttr.count, start + vertCount) : uvAttr.count;

  for (let i = start; i < end; i++) {
    const rawU = uvAttr.getX(i);
    const rawV = uvAttr.getY(i);
    const viewUM = mirrorLenM !== undefined ? mirrorLenM - rawU : rawU;
    const uM = viewUM - originXM;
    const vM = rawV - originYM;
    const ru = uM * cos - vM * sin;
    const rv = uM * sin + vM * cos;
    uvAttr.setXY(i, ru / safeW, rv / safeH);
  }
  uvAttr.needsUpdate = true;
}

// ============================================================================
// WALL BACKSPLASH GEOMETRY & EDITING HELPERS
// ============================================================================

export function resolveBacksplashPatternOriginMm(
  bs: Pick<WallBacksplash, 'corners' | 'face' | 'patternOrigin' | 'patternOffsetMm'>,
  wallLenMm: number,
  wallHeightMm: number
): {
  viewOriginXMm: number;
  originZMm: number;
  offsetXMm: number;
  offsetYMm: number;
} {
  const safeLen = Math.max(10, wallLenMm);
  const maxH = Math.max(100, wallHeightMm);
  const pts = bs.corners.map((c) => {
    const sMm = clampNum(c.u, 0, 1) * safeLen;
    return {
      viewX: bs.face === 'left' ? sMm : safeLen - sMm,
      zMm: clampNum(c.zMm, 0, maxH),
    };
  });
  const minViewX = Math.min(...pts.map((p) => p.viewX));
  const maxViewX = Math.max(...pts.map((p) => p.viewX));
  const minZ = Math.min(...pts.map((p) => p.zMm));
  const maxZ = Math.max(...pts.map((p) => p.zMm));

  const mode = bs.patternOrigin ?? 'bottom';
  let baseX = minViewX;
  let baseZ = minZ;
  if (mode === 'top') {
    baseX = minViewX;
    baseZ = maxZ;
  } else if (mode === 'corner_a') {
    baseX = pts[0]?.viewX ?? minViewX;
    baseZ = pts[0]?.zMm ?? minZ;
  } else if (mode === 'center') {
    baseX = (minViewX + maxViewX) / 2;
    baseZ = (minZ + maxZ) / 2;
  }

  const offsetXMm = Number.isFinite(bs.patternOffsetMm?.x) ? (bs.patternOffsetMm!.x as number) : 0;
  const offsetYMm = Number.isFinite(bs.patternOffsetMm?.y) ? (bs.patternOffsetMm!.y as number) : 0;

  return {
    viewOriginXMm: baseX + offsetXMm,
    originZMm: baseZ + offsetYMm,
    offsetXMm,
    offsetYMm,
  };
}

export function clampBacksplashCorner(
  corner: BacksplashCorner,
  wallHeightMm: number
): BacksplashCorner {
  return {
    u: clampNum(Number.isFinite(corner.u) ? corner.u : 0.5, 0, 1),
    zMm: Math.round(clampNum(Number.isFinite(corner.zMm) ? corner.zMm : 0, 0, Math.max(100, wallHeightMm))),
  };
}

export function validateBacksplashCornerEdit(
  corners: [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner],
  cornerIdx: 0 | 1 | 2 | 3,
  nextCorner: BacksplashCorner,
  wallLenMm: number,
  wallHeightMm: number
):
  | { ok: true; corners: [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner] }
  | { ok: false; error: string } {
  const safeLen = Math.max(10, wallLenMm);
  const maxH = Math.max(100, wallHeightMm);
  const clampedNext = clampBacksplashCorner(nextCorner, maxH);
  const candidate = corners.map((c, idx) =>
    clampBacksplashCorner(idx === cornerIdx ? clampedNext : c, maxH)
  ) as [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];

  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const dx = (candidate[i].u - candidate[j].u) * safeLen;
      const dz = candidate[i].zMm - candidate[j].zMm;
      if (Math.hypot(dx, dz) < 8) {
        return { ok: false, error: 'Backsplash corners must stay distinct (at least 8 mm apart).' };
      }
    }
  }

  const normalized = ensureNonCrossingQuadCorners(candidate, safeLen).map((c) =>
    clampBacksplashCorner(c, maxH)
  ) as [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];
  const metrics = computeBacksplashMetrics(normalized, safeLen);
  let twiceArea = 0;
  for (let i = 0; i < normalized.length; i++) {
    const a = normalized[i];
    const b = normalized[(i + 1) % normalized.length];
    twiceArea += a.u * safeLen * b.zMm - b.u * safeLen * a.zMm;
  }
  if (metrics.widthMm < 50 || metrics.heightMm < 50 || Math.abs(twiceArea) < 500) {
    return { ok: false, error: 'Backsplash must span at least 50 mm in both width and height.' };
  }
  return { ok: true, corners: normalized };
}

export function ensureNonCrossingQuadCorners(
  corners: [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner],
  wallLenMm = 3000
): [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner] {
  const pts = corners.map((c, idx) => ({
    idx,
    c,
    x: c.u * wallLenMm,
    y: c.zMm,
  }));
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  // Sort CCW around centroid so edges never form a self-intersecting bowtie
  const sorted = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  );
  // Start with the corner closest to top-left (smallest x, highest y) so A,B,C,D read intuitively
  let topLeftIdx = 0;
  let bestScore = Infinity;
  for (let i = 0; i < 4; i++) {
    const score = sorted[i].x - sorted[i].y * 0.5;
    if (score < bestScore) {
      bestScore = score;
      topLeftIdx = i;
    }
  }
  // Order clockwise starting from top-left (top-left -> top-right -> bottom-right -> bottom-left)
  const cw = [sorted[0], sorted[3], sorted[2], sorted[1]];
  let cwTopLeft = 0;
  let cwBest = Infinity;
  for (let i = 0; i < 4; i++) {
    const score = cw[i].x - cw[i].y * 0.5;
    if (score < cwBest) {
      cwBest = score;
      cwTopLeft = i;
    }
  }
  void topLeftIdx;
  const rotated = [
    cw[cwTopLeft],
    cw[(cwTopLeft + 1) % 4],
    cw[(cwTopLeft + 2) % 4],
    cw[(cwTopLeft + 3) % 4],
  ];
  return [rotated[0].c, rotated[1].c, rotated[2].c, rotated[3].c];
}

export function computeBacksplashMetrics(
  corners: readonly BacksplashCorner[],
  wallLenMm: number
): {
  minU: number;
  maxU: number;
  minZMm: number;
  maxZMm: number;
  widthMm: number;
  heightMm: number;
  centerU: number;
  centerZMm: number;
  areaM2: number;
} {
  if (corners.length === 0) {
    return {
      minU: 0,
      maxU: 0,
      minZMm: 0,
      maxZMm: 0,
      widthMm: 0,
      heightMm: 0,
      centerU: 0.5,
      centerZMm: 0,
      areaM2: 0,
    };
  }
  let minU = Infinity;
  let maxU = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const c of corners) {
    if (c.u < minU) minU = c.u;
    if (c.u > maxU) maxU = c.u;
    if (c.zMm < minZ) minZ = c.zMm;
    if (c.zMm > maxZ) maxZ = c.zMm;
  }
  let twiceArea = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const ax = a.u * wallLenMm;
    const bx = b.u * wallLenMm;
    twiceArea += ax * b.zMm - bx * a.zMm;
  }
  return {
    minU,
    maxU,
    minZMm: minZ,
    maxZMm: maxZ,
    widthMm: Math.round((maxU - minU) * wallLenMm),
    heightMm: Math.round(maxZ - minZ),
    centerU: (minU + maxU) / 2,
    centerZMm: (minZ + maxZ) / 2,
    areaM2: Math.round((Math.abs(twiceArea) / 2_000_000) * 100) / 100,
  };
}

export function translateBacksplashCorners(
  corners: [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner],
  deltaU: number,
  deltaZMm: number,
  wallHeightMm: number
): [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner] {
  const minU = Math.min(...corners.map((c) => c.u));
  const maxU = Math.max(...corners.map((c) => c.u));
  const minZ = Math.min(...corners.map((c) => c.zMm));
  const maxZ = Math.max(...corners.map((c) => c.zMm));

  const clampedDU = clampNum(deltaU, -minU, 1 - maxU);
  const clampedDZ = clampNum(deltaZMm, -minZ, Math.max(100, wallHeightMm) - maxZ);

  return [
    { u: corners[0].u + clampedDU, zMm: Math.round(corners[0].zMm + clampedDZ) },
    { u: corners[1].u + clampedDU, zMm: Math.round(corners[1].zMm + clampedDZ) },
    { u: corners[2].u + clampedDU, zMm: Math.round(corners[2].zMm + clampedDZ) },
    { u: corners[3].u + clampedDU, zMm: Math.round(corners[3].zMm + clampedDZ) },
  ];
}

function computeTwiceSignedAreaMm2(
  corners: readonly BacksplashCorner[],
  wallLenMm: number
): number {
  let twiceArea = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    twiceArea += a.u * wallLenMm * b.zMm - b.u * wallLenMm * a.zMm;
  }
  return twiceArea;
}

function isBacksplashValidSize(
  corners: readonly BacksplashCorner[],
  wallLenMm: number
): boolean {
  const metrics = computeBacksplashMetrics(corners, wallLenMm);
  const twiceArea = Math.abs(computeTwiceSignedAreaMm2(corners, wallLenMm));
  return metrics.widthMm >= 50 && metrics.heightMm >= 50 && twiceArea >= 500;
}

/**
 * Moves all backsplashes hosted on `wallId` to the opposite physical face
 * ('left' <-> 'right') and mirrors horizontal wall-local `u` coordinates (1 - u).
 */
export function flipWallBacksplashes(
  backsplashes: readonly WallBacksplash[],
  wallId: string,
  wallLenMm = 3000
): WallBacksplash[] {
  const safeLen = Math.max(10, wallLenMm);
  return backsplashes.map((bs) => {
    if (bs.wallId !== wallId) return bs;
    const mirrored = bs.corners.map((c) => ({
      u: clampNum(1 - c.u, 0, 1),
      zMm: c.zMm,
    })) as [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];
    return {
      ...bs,
      face: bs.face === 'left' ? 'right' : 'left',
      corners: ensureNonCrossingQuadCorners(mirrored, safeLen),
    };
  });
}

/**
 * Clips and remaps wall-attached backsplashes when walls are stretched, shortened,
 * resized vertically, or deleted. Keeps metric wall-local positions anchored from
 * the stationary endpoint, clamps to updated wall bounds, and drops any backsplash
 * with less than 50 mm remaining in width or height.
 */
export function remapBacksplashesOnWallResize(
  backsplashes: readonly WallBacksplash[],
  oldWalls: readonly Wall[],
  newWalls: readonly Wall[]
): WallBacksplash[] {
  if (backsplashes.length === 0) return [];
  const oldMap = new Map(oldWalls.map((w) => [w.id, w]));
  const newMap = new Map(newWalls.map((w) => [w.id, w]));
  const out: WallBacksplash[] = [];

  for (const bs of backsplashes) {
    const newW = newMap.get(bs.wallId);
    if (!newW) continue;
    const oldW = oldMap.get(bs.wallId);
    const newLen = Math.max(10, getWallArcLength(newW));
    const newH = Math.max(100, newW.heightMm);

    if (!oldW) {
      const clamped = ensureNonCrossingQuadCorners(
        bs.corners.map((c) => clampBacksplashCorner(c, newH)) as WallBacksplash['corners'],
        newLen
      ).map((c) => clampBacksplashCorner(c, newH)) as WallBacksplash['corners'];
      if (isBacksplashValidSize(clamped, newLen)) {
        out.push({ ...bs, corners: clamped });
      }
      continue;
    }

    const oldLen = Math.max(10, getWallArcLength(oldW));
    const oldH = Math.max(100, oldW.heightMm);
    const movedStart = Math.hypot(newW.start.x - oldW.start.x, newW.start.y - oldW.start.y) > 0.5;
    const movedEnd = Math.hypot(newW.end.x - oldW.end.x, newW.end.y - oldW.end.y) > 0.5;
    const lenChanged = Math.abs(newLen - oldLen) >= 0.5;
    const heightChanged = Math.abs(newH - oldH) >= 0.5;

    if (!lenChanged && !heightChanged) {
      out.push(bs);
      continue;
    }

    const mapOldSToNewS = (oldS: number): number => {
      if (!lenChanged) return (oldS / oldLen) * newLen;
      if (!movedStart && movedEnd) return oldS;
      if (movedStart && !movedEnd) return newLen - (oldLen - oldS);
      if (movedStart && movedEnd) return newLen / 2 + (oldS - oldLen / 2);
      return (oldS / oldLen) * newLen;
    };

    const mappedPoly: RunPt[] = bs.corners.map((c) => ({
      s: mapOldSToNewS(clampNum(c.u, 0, 1) * oldLen),
      z: clampNum(c.zMm, 0, newH),
    }));

    const clipMin = clipPolyAgainstHalfPlaneS(mappedPoly, 0, true);
    const clipMax = clipPolyAgainstHalfPlaneS(clipMin, newLen, false);
    const quad = reducePolygonToQuad(clipMax);
    if (!quad) continue;

    const rawCorners = quad.map((pt) =>
      clampBacksplashCorner(
        { u: clampNum(pt.s / newLen, 0, 1), zMm: pt.z },
        newH
      )
    ) as WallBacksplash['corners'];
    const normalized = ensureNonCrossingQuadCorners(rawCorners, newLen).map((c) =>
      clampBacksplashCorner(c, newH)
    ) as WallBacksplash['corners'];

    if (!isBacksplashValidSize(normalized, newLen)) continue;
    out.push({ ...bs, corners: normalized });
  }

  return out;
}

/**
 * Remaps wall-attached backsplashes when a wall is split at parametric `tSplit` into w1 and w2.
 * Backsplashes wholly on w1 or w2 stay attached with re-normalized [0..1] `u`; any backsplash
 * straddling the split point is split cleanly across both segments (discarding pieces < 50 mm).
 */
export function remapBacksplashesOnWallSplit(
  backsplashes: WallBacksplash[],
  oldWallId: string,
  w1Id: string,
  w2Id: string,
  tSplit: number,
  oldWallLenMm = 3000,
  oldWallHeightMm = 2800
): WallBacksplash[] {
  const safeOldLen = Math.max(20, oldWallLenMm);
  const safeMaxH = Math.max(100, oldWallHeightMm);
  const clampedT = clampNum(tSplit, 0.01, 0.99);
  const splitS = clampedT * safeOldLen;
  const len1 = Math.max(10, splitS);
  const len2 = Math.max(10, safeOldLen - splitS);

  const out: WallBacksplash[] = [];
  for (const bs of backsplashes) {
    if (bs.wallId !== oldWallId) {
      out.push(bs);
      continue;
    }

    const basePoly: RunPt[] = bs.corners.map((c) => ({
      s: clampNum(c.u, 0, 1) * safeOldLen,
      z: clampNum(c.zMm, 0, safeMaxH),
    }));

    const buildPiece = (clipped: RunPt[], segStartS: number, segLen: number) => {
      const quad = reducePolygonToQuad(clipped);
      if (!quad) return null;
      const rawCorners = quad.map((pt) =>
        clampBacksplashCorner(
          { u: clampNum((pt.s - segStartS) / segLen, 0, 1), zMm: pt.z },
          safeMaxH
        )
      ) as WallBacksplash['corners'];
      const normalized = ensureNonCrossingQuadCorners(rawCorners, segLen).map((c) =>
        clampBacksplashCorner(c, safeMaxH)
      ) as WallBacksplash['corners'];
      return isBacksplashValidSize(normalized, segLen) ? normalized : null;
    };

    const leftClipped = clipPolyAgainstHalfPlaneS(basePoly, splitS, false);
    const leftCorners = buildPiece(leftClipped, 0, len1);

    const rightClipped = clipPolyAgainstHalfPlaneS(basePoly, splitS, true);
    const rightCorners = buildPiece(rightClipped, splitS, len2);

    if (leftCorners) {
      out.push({
        ...bs,
        wallId: w1Id,
        corners: leftCorners,
        settings: bs.settings ? { ...bs.settings } : undefined,
        patternOffsetMm: bs.patternOffsetMm ? { ...bs.patternOffsetMm } : undefined,
      });
    }
    if (rightCorners) {
      out.push({
        ...bs,
        id: leftCorners ? uid('bs') : bs.id,
        wallId: w2Id,
        corners: rightCorners,
        settings: bs.settings ? { ...bs.settings } : undefined,
        patternOffsetMm: bs.patternOffsetMm ? { ...bs.patternOffsetMm } : undefined,
      });
    }
  }
  return out;
}

export interface BacksplashElevPtMm {
  xMm: number;
  zMm: number;
}

function orient2dMm(a: BacksplashElevPtMm, b: BacksplashElevPtMm, c: BacksplashElevPtMm): number {
  return (b.xMm - a.xMm) * (c.zMm - a.zMm) - (b.zMm - a.zMm) * (c.xMm - a.xMm);
}

function onSegment2dMm(a: BacksplashElevPtMm, b: BacksplashElevPtMm, p: BacksplashElevPtMm): boolean {
  const eps = 1e-3;
  return (
    p.xMm >= Math.min(a.xMm, b.xMm) - eps &&
    p.xMm <= Math.max(a.xMm, b.xMm) + eps &&
    p.zMm >= Math.min(a.zMm, b.zMm) - eps &&
    p.zMm <= Math.max(a.zMm, b.zMm) + eps
  );
}

function segmentsIntersect2dMm(
  a: BacksplashElevPtMm,
  b: BacksplashElevPtMm,
  c: BacksplashElevPtMm,
  d: BacksplashElevPtMm
): boolean {
  const o1 = orient2dMm(a, b, c);
  const o2 = orient2dMm(a, b, d);
  const o3 = orient2dMm(c, d, a);
  const o4 = orient2dMm(c, d, b);
  const eps = 1e-3;

  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) {
    return true;
  }
  if (Math.abs(o1) <= eps && onSegment2dMm(a, b, c)) return true;
  if (Math.abs(o2) <= eps && onSegment2dMm(a, b, d)) return true;
  if (Math.abs(o3) <= eps && onSegment2dMm(c, d, a)) return true;
  if (Math.abs(o4) <= eps && onSegment2dMm(c, d, b)) return true;
  return false;
}

export function validateAndNormalizeBacksplashQuad(
  points: readonly BacksplashElevPtMm[],
  wallLenMm: number,
  wallHeightMm: number
):
  | {
      ok: true;
      corners: [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];
      metrics: ReturnType<typeof computeBacksplashMetrics>;
    }
  | { ok: false; error: string } {
  if (points.length !== 4 || wallLenMm <= 0 || wallHeightMm <= 0) {
    return { ok: false, error: 'Place 4 corners (A, B, C, D) inside the wall bounds.' };
  }
  const maxH = Math.max(100, wallHeightMm);
  const clamped = points.map((p) => ({
    xMm: clampNum(p.xMm, 0, wallLenMm),
    zMm: Math.round(clampNum(p.zMm, 0, maxH)),
  }));

  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      if (Math.hypot(clamped[i].xMm - clamped[j].xMm, clamped[i].zMm - clamped[j].zMm) < 8) {
        return { ok: false, error: 'Backsplash corners must be distinct points.' };
      }
    }
  }

  // Reject bow-tie / self-intersecting click order where opposite edges cross
  if (
    segmentsIntersect2dMm(clamped[0], clamped[1], clamped[2], clamped[3]) ||
    segmentsIntersect2dMm(clamped[1], clamped[2], clamped[3], clamped[0])
  ) {
    return { ok: false, error: 'Backsplash corners cannot cross or self-intersect.' };
  }

  const rawCorners = clamped.map((p) =>
    clampBacksplashCorner(
      { u: clampNum(p.xMm / wallLenMm, 0, 1), zMm: p.zMm },
      maxH
    )
  ) as [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];

  const normalized = ensureNonCrossingQuadCorners(rawCorners, wallLenMm).map((c) =>
    clampBacksplashCorner(c, maxH)
  ) as [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];

  const metrics = computeBacksplashMetrics(normalized, wallLenMm);
  let twiceArea = 0;
  for (let i = 0; i < normalized.length; i++) {
    const a = normalized[i];
    const b = normalized[(i + 1) % normalized.length];
    twiceArea += a.u * wallLenMm * b.zMm - b.u * wallLenMm * a.zMm;
  }
  if (metrics.widthMm < 50 || metrics.heightMm < 50 || Math.abs(twiceArea) < 500) {
    return { ok: false, error: 'Backsplash must span at least 50 mm in both width and height.' };
  }

  return { ok: true, corners: normalized, metrics };
}

export interface BacksplashConsolidatedSegmentInput {
  wallId: string;
  face: 'left' | 'right';
  startRunS: number;
  endRunS: number;
  lengthMm: number;
  wallHeightMm: number;
  wallArcLenMm: number;
  sameDir: boolean;
}

interface RunPt {
  s: number;
  z: number;
}

function clipPolyAgainstHalfPlaneS(
  poly: readonly RunPt[],
  boundaryS: number,
  keepGreaterEqual: boolean
): RunPt[] {
  if (poly.length === 0) return [];
  const inside = (p: RunPt) => (keepGreaterEqual ? p.s >= boundaryS - 1e-4 : p.s <= boundaryS + 1e-4);
  const intersect = (a: RunPt, b: RunPt): RunPt => {
    const ds = b.s - a.s;
    const t = Math.abs(ds) < 1e-6 ? 0.5 : clampNum((boundaryS - a.s) / ds, 0, 1);
    return { s: boundaryS, z: a.z + (b.z - a.z) * t };
  };
  const out: RunPt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const currIn = inside(curr);
    const prevIn = inside(prev);
    if (currIn) {
      if (!prevIn) out.push(intersect(prev, curr));
      out.push(curr);
    } else if (prevIn) {
      out.push(intersect(prev, curr));
    }
  }
  const deduped: RunPt[] = [];
  for (const pt of out) {
    const last = deduped[deduped.length - 1];
    if (!last || Math.hypot(pt.s - last.s, pt.z - last.z) > 0.5) {
      deduped.push(pt);
    }
  }
  if (
    deduped.length > 1 &&
    Math.hypot(deduped[0].s - deduped[deduped.length - 1].s, deduped[0].z - deduped[deduped.length - 1].z) <= 0.5
  ) {
    deduped.pop();
  }
  return deduped;
}

function reducePolygonToQuad(poly: readonly RunPt[]): [RunPt, RunPt, RunPt, RunPt] | null {
  if (poly.length < 3) return null;
  const pts = poly.map((p) => ({ ...p }));
  while (pts.length > 4) {
    let minArea = Infinity;
    let dropIdx = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      const twice = Math.abs((b.s - a.s) * (c.z - a.z) - (b.z - a.z) * (c.s - a.s));
      if (twice < minArea) {
        minArea = twice;
        dropIdx = i;
      }
    }
    pts.splice(dropIdx, 1);
  }
  if (pts.length === 3) {
    let bestIdx = 0;
    let bestLen = -1;
    for (let i = 0; i < 3; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 3];
      const len = Math.hypot(b.s - a.s, b.z - a.z);
      if (len > bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    }
    const a = pts[bestIdx];
    const b = pts[(bestIdx + 1) % 3];
    pts.splice(bestIdx + 1, 0, { s: (a.s + b.s) / 2, z: (a.z + b.z) / 2 });
  }
  return [pts[0], pts[1], pts[2], pts[3]];
}

export function splitBacksplashAcrossConsolidatedSegments(
  runCorners: readonly { sMm: number; zMm: number }[],
  segments: readonly BacksplashConsolidatedSegmentInput[]
): Array<{
  wallId: string;
  face: 'left' | 'right';
  corners: [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];
}> {
  if (runCorners.length !== 4) return [];
  const basePoly: RunPt[] = runCorners.map((c) => ({ s: c.sMm, z: c.zMm }));
  const result: Array<{
    wallId: string;
    face: 'left' | 'right';
    corners: [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];
  }> = [];

  for (const seg of segments) {
    const clipLeft = clipPolyAgainstHalfPlaneS(basePoly, seg.startRunS, true);
    const clipBoth = clipPolyAgainstHalfPlaneS(clipLeft, seg.endRunS, false);
    const quad = reducePolygonToQuad(clipBoth);
    if (!quad) continue;

    const segH = Math.max(100, seg.wallHeightMm);
    const segArc = Math.max(10, seg.wallArcLenMm);
    const segCorners = quad.map((pt) => {
      const localS = seg.sameDir ? pt.s - seg.startRunS : seg.endRunS - pt.s;
      return clampBacksplashCorner(
        {
          u: clampNum(localS / segArc, 0, 1),
          zMm: clampNum(pt.z, 0, segH),
        },
        segH
      );
    }) as [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];

    const normalized = ensureNonCrossingQuadCorners(segCorners, seg.lengthMm).map((c) =>
      clampBacksplashCorner(c, segH)
    ) as [BacksplashCorner, BacksplashCorner, BacksplashCorner, BacksplashCorner];

    const metrics = computeBacksplashMetrics(normalized, seg.lengthMm);
    if (metrics.widthMm < 50 || metrics.heightMm < 50 || metrics.areaM2 <= 0) continue;

    result.push({
      wallId: seg.wallId,
      face: seg.face,
      corners: normalized,
    });
  }

  return result;
}
