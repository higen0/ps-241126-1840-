# AI_HANDOFF.md

> Read this file only; open `docs/HANDOFF_ARCHIVE.md` only when you need history. Append `#N` entries under `## Change Ledger` (never overwrite prior entries).

## Scope Lock
- Do NOT change layout, tabs (`2D Plan`/`Wall View`/`3D View`), panels, toolbars, inspector, colors, or `Viewport3D.tsx` (view-only).
- Editing stays in `Canvas2D.tsx`, `WallCutThroughViewer.tsx`, `PropertiesInspector.tsx`. Do only the named milestone, then stop.

## Performance Work Rules
- Performance work must produce identical visuals, behavior, snapping results and save format. No new features, no UI changes.
- Do not write new tests and do not run the test suite. Run `npm run lint` once at the end of the milestone and nothing else.
- Never open a large source file in full. Use grep to find the relevant lines and view only those ranges (`Canvas2D.tsx`, `PropertiesInspector.tsx`, `WallCutThroughViewer.tsx`, `Viewport3D.tsx` and `geometry.ts` are each 200–350 KB).
- Do only the named milestone, then stop.
- Final report: max 8 lines (what changed, expected effect). Ledger entry: max 5 lines, labeled `PERF P<n>`.

## Coordinates & CRITICAL Transform Order
- **2D**: `mm`, `+X` right, `+Y` down, `elevationMm`/`zMm` up. **3D**: `m=mm/1000`, `+X=xMm/1000`, `+Y=zMm/1000`, `+Z=yMm/1000`, `rotation.y=-rotationDeg*PI/180`.
- **CRITICAL Furniture Transform Order**: `mirror(scale(mx,1,my)) -> tilt(YXZ: X=rotationXDeg, Y=rotationYDeg) -> grounding zShift -> Z-rotation(rotationDeg) -> translation(xMm,elevationMm,yMm)` across `geometry.ts`, `furniture3d.ts`, `Viewport3D.tsx`, `export3d.ts`, `Canvas2D.tsx`.
- **Wall-Local Backsplashes**: Stored in `Level.backsplashes` as `corners: [{ u, zMm }]` (`0..1` along wall, `mm` up) + `face: 'left' | 'right'`; resize/split clamps/clips and drops pieces `< 50 mm`, flip mirrors `face` and `1 - u`. Keybinds: `B` = Backsplash, `J` = Chimney.

## Module Map
- `src/types/plan.ts`: `Wall`, `Room`, `Opening`, `FurnitureInstance`, `ArchElement`, `Level`, `Project`.
- `src/hooks/usePlanState.ts`: Undo/redo state, persistence, graphics prefs.
- `src/utils/geometry.ts`: Walls, rooms, faces, OBB, snap/collision, hierarchy.
- `src/utils/dragErgonomics.ts`: Snap tolerances, hysteresis, dwell, tween.
- `src/utils/selectionNav.ts`: Marquee hit-test, stack cycle, zoom/pan.
- `src/utils/stackVisualization.ts`: Overlap contours, shadows, hairlines.
- `src/utils/wallConsolidation.ts`: Consolidated runs & room Wall View nav.
- `src/utils/wallViewFurniture.ts`: Wall View drag, clearances, group delta.
- `src/utils/wallViewMeasurements.ts`: Elevation ruler & de-overlapped dims.
- `src/utils/wallViewProjection.ts`: Occlusion & cached 360-deg SVG views.
- `src/utils/svgProjection.ts`: 5-view orthographic SVG extractor.
- `src/utils/svgRepresentationRenderer.tsx`: Vector SVG & B&W renderer.
- `src/utils/textures3d.ts`: PBR textures & LRU cache.
- `src/utils/materialPattern.ts`: Unified pattern metrics, backsplash quad/split/resize/flip helpers.
- `src/utils/materialPatternSvg.tsx`: Vector SVG surface pattern definitions.
- `src/utils/wall3d.ts`: 3D wall & cutout-clipped backsplash builder (`Viewport3D`, `export3d`).
- `src/utils/furniture3d.ts`: Procedural furniture (`fGroup->tilt->mirror`).
- `src/components/Canvas2D.tsx`: 2D SVG editor (drag/snap/stack/B&W/backsplash indicators).
- `src/components/WallCutThroughViewer.tsx`: Elevation Wall View (backsplash draw/edit/snap).
- `src/components/Viewport3D.tsx`: View-only Three.js renderer.
- `src/components/PropertiesInspector.tsx`: Contextual property inspector.
- `src/components/inspector/BacksplashInspectorSection.tsx`: Backsplash material, origin, and corner controls.
- `src/App.tsx`: Top bar, mode switch, keybinds, placement.

## Verification Commands
- `npm run lint` only (once at milestone end; no test runs or new tests).

## Known Upstream Baseline Note
- Pre-existing `geometry.test.ts` (`sofa_3seat` vs `sofa_straight_3`) is out of scope; tests skipped (lint only).

## Change Ledger
- `#1–#12`: Core geometry, walls, 2D SVGs, mounting, lighting/bloom, 3D fixes, graphics, railings, checker, UI overhaul.
- `#13–#20`: Elevation stacking, clash/surface snapping, local zOrders, Scope Lock.
- `#21–#27`: Drag ergonomics, snap glide, stack viz, 2D/3D parity, Wall View 360/drag/dims.
- `#28–#32`: Consolidated walls, room-first Wall View, 2D rotation/toolbars, print B&W.

### #33 — PERF P0: AI_HANDOFF Token Diet & Archive Split
- Moved `#1–#32` ledger verbatim to `docs/HANDOFF_ARCHIVE.md`.
- Shrunk `AI_HANDOFF.md` < 4 KB with Scope Lock, invariants, module map, and `Performance Work Rules` (lint only).

### #34 — PERF P1: Dependencies & Server Basics
- Removed unused `@google/genai` and `motion` from `package.json`; moved `drizzle-kit` to `devDependencies`; added `compression`.
- `server.ts`: enabled gzip `compression()`, immutable 1y caching for `dist/assets` and `no-cache` for `index.html`, 5-min TTL `getOrCreateUser` cache, and 4-wide `Promise.all` chunks in `/api/models/batch`.

### #35 — PERF P2: Code Splitting & Manual Chunks
- Converted `Viewport3D`, `WallCutThroughViewer`, `ImporterModal`, `SvgRepresentationEditorModal`, `CustomFurnitureModal`, `SettingsModal`, `GraphicsSettingsPanel`, `UnifiedLightingEditor`, `LightingEditorModal`, and `InteractiveGlbPreview3D` to `React.lazy` + `Suspense` (modals mounted only when open; matching-size/bg fallbacks for viewers).
- Added post-first-paint `requestIdleCallback` (2 s timeout) prefetch in `App.tsx` for `Viewport3D` and `WallCutThroughViewer`.
- `vite.config.ts`: added `build.rollupOptions.output.manualChunks` splitting `three` and `firebase` into dedicated chunks while keeping `copy-unbundled-src-assets` intact.

### #36 — PERF P3: Local Save Path Optimization
- `usePlanState.ts`: skipped local persistence and remote dirty-marking while `previewProject !== null`; stopped rewriting `LEGACY_STORAGE_KEY` (kept read fallback); added `WeakMap<Project, string>` JSON cache joined on save; raised debounce to 500 ms and ran writes inside `requestIdleCallback` (1000 ms timeout).
- `assetStore.ts`: fast-pathed `stripInlineGlbForStorage` to avoid cloning arrays/levels when no inline `glbDataUrl` or `embeddedAssets` exist.

### #37 — M12 Foundation: Surface Pattern System & Backsplash Data/3D Plumbing
- Added `WallBacksplash`, `BacksplashCorner`, `SurfaceMaterialSettings`, `Level.backsplashes`, and `backsplash` selection target in `plan.ts`, plus `materials.ts` capability metadata (`subway_tile`, `penny_tile`, `encaustic_tile`, `pinwheel_tile`, etc.).
- Implemented unified `resolvePatternMetrics` + `applyPlanarUVTransform`, backsplash geometry/split helpers in `materialPattern.ts`, `VectorSurfacePatternDef` in `materialPatternSvg.tsx`, 3D backsplash meshes in `wall3d.ts`, and `usePlanState` persistence/split remapping.

### #38 — MILESTONE 12A: Backsplash Drawing Tool & Rendering in Wall View
- Added `'backsplash'` to `EditorTool` (`plan.ts`), `'b'` keybind for Backsplash (moving Chimney to `'j'` in `keybinds.ts`), and Wall View shortcut/Backspace/mode-switch wiring in `App.tsx`.
- Added Wall View toolbar `Backsplash` button (`WallCutThroughViewer.tsx`) with 4-corner A–D placement, live rubber-band polygon, snap to wall/opening/furniture edges (`wallViewSnapGeom`) + ortho guides (`Shift` free, `Backspace` undo, `Esc` cancel).
- Added bow-tie & >=50 mm span validation (`validateAndNormalizeBacksplashQuad`) with `onConstraintError`, clean splitting across consolidated wall segments (`splitBacksplashAcrossConsolidatedSegments`), auto-selection & return to `select`.
- Rendered Wall View backsplashes via `VectorSurfacePatternDef` at mm scale (B&W outline-only), clipped around all rectangular and arched openings via `clipRule="evenodd"` between wall fill and openings.

### #39 — MILESTONE 12B: Backsplash Selection & Editing in Wall View
- `WallCutThroughViewer.tsx`: added click selection (`'backsplash'`), Alt-click overlap cycling beneath furniture/openings, and hidden (`visible: false`) filtering; app-level selection syncs via `onSelect`.
- Added 4 draggable corner handles (`A–D`) and body drag (`bs_corner`, `bs_move`) with Wall View snap targets/ortho guides, live dimension feedback (`formatSmartMetric` + `CursorHintChip`), `clampBacksplashCorner` + `ensureNonCrossingQuadCorners`, and 1-undo preview/commit flow.
- Enabled context-menu `Duplicate` and `Lock/Unlock` for `'backsplash'` (plus `Delete`/keyboard shortcuts, ignoring locked backsplashes/walls during drags), and fixed raw mm² min-area check in `materialPattern.ts`.

### #40 — MILESTONE 12C: Backsplash Inspector Section & Material Controls
- Added `patternOrigin?: 'bottom' | 'top' | 'corner_a' | 'center'` and `patternOffsetMm?: { x: number; y: number }` to `WallBacksplash` (`plan.ts`); wired shared `resolveBacksplashPatternOriginMm` + `applyPlanarUVTransform` origin/mirror alignment across `WallCutThroughViewer.tsx` (SVG), `wall3d.ts` (`Viewport3D` + `export3d` 3D).
- Extended `ColorMaterialPicker.tsx` with `prioritizeBacksplash` preset grouping, general `supportsSecondaryColor` grout/accent picker, `0°/45°/90°` quick rotation buttons, and capability-driven tile width/length, grout width, stagger, roughness, and reflectivity controls.
- Created `src/components/inspector/BacksplashInspectorSection.tsx` (name, read-only face, area in m², visible/lock toggles, material controls, pattern origin/offset, and `MetricInput` A–D corner editors with `validateBacksplashCornerEdit`) and wired it in `PropertiesInspector.tsx`.

### #41 — MILESTONE 12D: Backsplash Integration & Lifecycle
- `materialPattern.ts`: added `flipWallBacksplashes` (`face` swap + `1 - u` mirror), `remapBacksplashesOnWallResize` (stationary-endpoint metric preservation, horizontal/vertical clip, `< 50 mm` / `< 500 mm²` cull), and upgraded `remapBacksplashesOnWallSplit` with straddling clip + `< 50 mm` cull.
- `usePlanState.ts`: hardened `normalizeProject` defaults for legacy saves; added wall-attached backsplash clone/copy/paste/duplicate with fresh IDs and `updateWalls` resize remapping (wall delete already cascades).
- `wall3d.ts`: clipped straight-wall backsplashes around rectangular/arched openings via vertical X-strip decomposition and curved-wall backsplashes by segment `blockedSpans` aligned to segment chord normals (`1.5 mm` proud of face, `FrontSide`).
- `PropertiesInspector.tsx`, `Canvas2D.tsx`, `WallCutThroughViewer.tsx`: wired wall resize/height/split/reconnect/flip/batch remapping and `wall_vertex` drag orig-snapshot remapping; added backsplash context-menu lock/duplicate in 2D.
- `Canvas2D.tsx`: added lightweight clickable 2D indicator lines/polylines on the resolved wall face (dashed in B&W, hidden/non-hit-tested when `visible: false`).
- Updated `AI_HANDOFF.md` module map, wall-local coordinate rule, and `B`/`J` keybinds.
