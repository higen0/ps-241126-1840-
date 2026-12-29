import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Grid2x2, Lock, RotateCcw, Unlock } from 'lucide-react';
import {
  BacksplashCorner,
  BacksplashPatternOrigin,
  Level,
  ProjectSettings,
  SurfaceMaterialSettings,
  WallBacksplash,
} from '../../types/plan';
import { getMaterialPresetMeta } from '../../data/materials';
import { getWallArcLength, resolveWallFaces } from '../../utils/geometry';
import {
  clampNum,
  computeBacksplashMetrics,
  validateBacksplashCornerEdit,
} from '../../utils/materialPattern';
import { formatAreaM2, formatSmartMetric } from '../../utils/units';
import { ColorMaterialPicker } from '../ColorMaterialPicker';
import { MetricInput } from '../MetricInput';
import {
  ConstraintErrorBanner,
  InspectorHeader,
  InspectorSection,
  LockedBanner,
} from './InspectorPrimitives';

interface BacksplashInspectorSectionProps {
  backsplash: WallBacksplash;
  level: Level;
  settings: ProjectSettings;
  recentColors: string[];
  onUpdateLevel: (
    updater: (lvl: Level) => Level,
    recomputeRooms?: boolean,
    recordHistory?: boolean,
    label?: string,
    coalesceKey?: string
  ) => void;
  onDeleteSelected: () => void;
  onAddRecentColor: (hex: string) => void;
  onActivateEyedropper: (callback: (hex: string) => void) => void;
  onConstraintError?: (message: string) => void;
}

const ORIGIN_OPTIONS: Array<{ id: BacksplashPatternOrigin; label: string; hint: string }> = [
  { id: 'bottom', label: 'Bottom', hint: 'Start tile rows flush at bottom / countertop edge' },
  { id: 'top', label: 'Top', hint: 'Align top tile course flush with top edge' },
  { id: 'corner_a', label: 'Corner A', hint: 'Anchor pattern grid to Corner A' },
  { id: 'center', label: 'Center', hint: 'Center pattern grid on backsplash bounds' },
];

const CORNER_LABELS = ['A', 'B', 'C', 'D'] as const;

export const BacksplashInspectorSection: React.FC<BacksplashInspectorSectionProps> = ({
  backsplash: bs,
  level,
  settings,
  recentColors,
  onUpdateLevel,
  onDeleteSelected,
  onAddRecentColor,
  onActivateEyedropper,
  onConstraintError,
}) => {
  const [constraintError, setConstraintError] = useState<string | null>(null);
  const unit = settings.preferredUnit;

  useEffect(() => {
    setConstraintError(null);
  }, [bs.id]);

  const hostWall = level.walls.find((w) => w.id === bs.wallId);
  const hostLenMm = hostWall ? Math.max(100, getWallArcLength(hostWall)) : 3000;
  const hostHeightMm = hostWall ? Math.max(100, hostWall.heightMm) : Math.max(100, level.ceilingHeightMm);
  const dims = computeBacksplashMetrics(bs.corners, hostLenMm);
  const matMeta = getMaterialPresetMeta(bs.material);
  const isEffectiveLocked = Boolean(bs.locked || hostWall?.locked);

  const reportError = (msg: string) => {
    setConstraintError(msg);
    onConstraintError?.(msg);
  };

  const updateBacksplash = (
    patch: Partial<WallBacksplash>,
    label = 'Edit Backsplash',
    coalesceKey?: string
  ) => {
    const onlyToggleLock =
      Object.keys(patch).length === 1 && 'locked' in patch;
    if (bs.locked && !onlyToggleLock) return;
    if (hostWall?.locked && !onlyToggleLock) {
      reportError('Host wall is locked. Unlock the wall to edit its backsplash.');
      return;
    }
    setConstraintError(null);
    onUpdateLevel(
      (lvl) => ({
        ...lvl,
        backsplashes: (lvl.backsplashes ?? []).map((item) =>
          item.id === bs.id ? { ...item, ...patch } : item
        ),
      }),
      false,
      true,
      label,
      coalesceKey
    );
  };

  let faceLabel = bs.face === 'left' ? 'Left Face' : 'Right Face';
  let wallSubtitle = hostWall?.name?.trim() || 'Wall';
  if (hostWall) {
    const resolved = resolveWallFaces(hostWall, level.rooms);
    const matchedFace =
      resolved.primary.physicalSide === bs.face ? resolved.primary : resolved.secondary;
    faceLabel = `${matchedFace.label} (${bs.face === 'left' ? 'Left' : 'Right'})`;
    wallSubtitle = hostWall.name?.trim()
      ? `${hostWall.name.trim()} · ${matchedFace.subtitle}`
      : matchedFace.subtitle;
  }

  const patternOrigin: BacksplashPatternOrigin = bs.patternOrigin ?? 'bottom';
  const offsetXMm = Number.isFinite(bs.patternOffsetMm?.x) ? (bs.patternOffsetMm!.x as number) : 0;
  const offsetYMm = Number.isFinite(bs.patternOffsetMm?.y) ? (bs.patternOffsetMm!.y as number) : 0;

  const handleCornerEdit = (
    idx: 0 | 1 | 2 | 3,
    nextRaw: Partial<BacksplashCorner>,
    label: string
  ) => {
    const current = bs.corners[idx];
    const nextCorner: BacksplashCorner = {
      u: nextRaw.u !== undefined ? clampNum(nextRaw.u, 0, 1) : current.u,
      zMm: nextRaw.zMm !== undefined ? nextRaw.zMm : current.zMm,
    };
    const res = validateBacksplashCornerEdit(
      bs.corners,
      idx,
      nextCorner,
      hostLenMm,
      hostHeightMm
    );
    if (!res.ok) {
      reportError(res.error);
      return;
    }
    updateBacksplash({ corners: res.corners }, label);
  };

  return (
    <div className="flex flex-col h-full text-xs">
      <InspectorHeader
        title={bs.name || 'Backsplash'}
        subtitle={`${formatSmartMetric(dims.widthMm, unit)} × ${formatSmartMetric(dims.heightMm, unit)} · ${formatAreaM2(dims.areaM2)}`}
        icon={<Grid2x2 className="w-3.5 h-3.5" />}
        locked={bs.locked}
        lockLabel="backsplash"
        onToggleLock={() =>
          updateBacksplash(
            { locked: !bs.locked },
            bs.locked ? 'Unlock Backsplash' : 'Lock Backsplash'
          )
        }
        onDelete={onDeleteSelected}
        deleteLabel="Delete backsplash"
        actions={
          <button
            type="button"
            disabled={isEffectiveLocked}
            onClick={() =>
              updateBacksplash(
                { visible: bs.visible === false },
                bs.visible === false ? 'Show Backsplash' : 'Hide Backsplash'
              )
            }
            title={bs.visible === false ? 'Show backsplash' : 'Hide backsplash'}
            aria-label={bs.visible === false ? 'Show backsplash' : 'Hide backsplash'}
            aria-pressed={bs.visible !== false}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
          >
            {bs.visible === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto px-3 py-1 space-y-2">
        {bs.locked && (
          <div className="pt-1.5">
            <LockedBanner />
          </div>
        )}
        {!bs.locked && hostWall?.locked && (
          <div className="pt-1.5">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-200">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Host wall is locked. Unlock the wall to edit this backsplash.</span>
            </div>
          </div>
        )}
        {constraintError && (
          <div className="pt-1.5">
            <ConstraintErrorBanner
              message={constraintError}
              onDismiss={() => setConstraintError(null)}
            />
          </div>
        )}

        <InspectorSection title="Identity & Geometry" defaultOpen={true}>
          <div
            aria-disabled={isEffectiveLocked}
            className={isEffectiveLocked ? 'opacity-50 pointer-events-none select-none space-y-2.5' : 'space-y-2.5'}
          >
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                Backsplash Name
              </label>
              <input
                type="text"
                disabled={isEffectiveLocked}
                value={bs.name}
                onChange={(e) =>
                  updateBacksplash(
                    { name: e.target.value },
                    'Rename Backsplash',
                    `bs_name_${bs.id}`
                  )
                }
                aria-label="Backsplash Name"
                className="w-full px-2 py-1 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">Wall Face</div>
                <div className="font-medium text-xs text-slate-800 dark:text-slate-200 truncate" title={wallSubtitle}>
                  {faceLabel}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Area</div>
                <div className="font-mono-nums font-semibold text-xs text-slate-800 dark:text-slate-200">
                  {formatAreaM2(dims.areaM2)}
                </div>
              </div>
              <div className="col-span-2 pt-1 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
                <span>Bounding Span</span>
                <span className="font-mono-nums text-slate-700 dark:text-slate-300">
                  {formatSmartMetric(dims.widthMm, unit)} × {formatSmartMetric(dims.heightMm, unit)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={isEffectiveLocked}
              onClick={() =>
                updateBacksplash(
                  { visible: bs.visible === false },
                  bs.visible === false ? 'Show Backsplash' : 'Hide Backsplash'
                )
              }
              aria-pressed={bs.visible !== false}
              className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                bs.visible !== false
                  ? 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-500'
              }`}
            >
              {bs.visible === false ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>{bs.visible === false ? 'Hidden' : 'Visible'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                updateBacksplash(
                  { locked: !bs.locked },
                  bs.locked ? 'Unlock Backsplash' : 'Lock Backsplash'
                )
              }
              aria-pressed={bs.locked}
              className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                bs.locked
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {bs.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{bs.locked ? 'Locked' : 'Unlocked'}</span>
            </button>
          </div>
        </InspectorSection>

        <div
          aria-disabled={isEffectiveLocked}
          className={isEffectiveLocked ? 'opacity-50 pointer-events-none select-none' : ''}
        >
          <InspectorSection
            title="Material & Pattern"
            summary={matMeta.label}
            defaultOpen={true}
          >
            <ColorMaterialPicker
              label="Backsplash Finish"
              color={bs.color}
              secondaryColor={bs.secondaryColor}
              material={bs.material}
              textureScale={bs.textureScale}
              textureScaleMin={0.1}
              textureRotDeg={bs.textureRotDeg}
              surfaceSettings={bs.settings}
              unit={unit}
              prioritizeBacksplash={true}
              recentColors={recentColors}
              onColorChange={(hex) => {
                updateBacksplash({ color: hex }, 'Edit Backsplash Color');
                onAddRecentColor(hex);
              }}
              onSecondaryColorChange={(hex) => {
                updateBacksplash({ secondaryColor: hex }, 'Edit Backsplash Grout / Accent');
                onAddRecentColor(hex);
              }}
              onMaterialChange={(m) => {
                const nextMeta = getMaterialPresetMeta(m);
                updateBacksplash(
                  {
                    material: m,
                    secondaryColor:
                      nextMeta.previewSecondary ?? nextMeta.previewAccent ?? undefined,
                    settings: undefined,
                  },
                  'Change Backsplash Material'
                );
              }}
              onTextureScaleChange={(s) =>
                updateBacksplash(
                  { textureScale: s },
                  'Scale Backsplash Pattern',
                  `bs_scale_${bs.id}`
                )
              }
              onTextureRotChange={(r) =>
                updateBacksplash(
                  { textureRotDeg: r },
                  'Rotate Backsplash Pattern',
                  `bs_rot_${bs.id}`
                )
              }
              onSurfaceSettingsChange={(nextSettings: SurfaceMaterialSettings) =>
                updateBacksplash(
                  { settings: nextSettings },
                  'Adjust Backsplash Surface Settings',
                  `bs_settings_${bs.id}`
                )
              }
              onActivateEyedropper={() =>
                onActivateEyedropper((hex) => updateBacksplash({ color: hex }, 'Pick Backsplash Color'))
              }
              onActivateSecondaryEyedropper={() =>
                onActivateEyedropper((hex) =>
                  updateBacksplash({ secondaryColor: hex }, 'Pick Backsplash Secondary Color')
                )
              }
              onApplyToSimilar={
                (level.backsplashes?.length ?? 0) > 1
                  ? () =>
                      onUpdateLevel(
                        (lvl) => ({
                          ...lvl,
                          backsplashes: (lvl.backsplashes ?? []).map((item) =>
                            item.locked
                              ? item
                              : {
                                  ...item,
                                  material: bs.material,
                                  color: bs.color,
                                  secondaryColor: bs.secondaryColor,
                                  textureScale: bs.textureScale,
                                  textureRotDeg: bs.textureRotDeg,
                                  settings: bs.settings ? { ...bs.settings } : undefined,
                                }
                          ),
                        }),
                        false,
                        true,
                        'Apply Material to All Backsplashes'
                      )
                  : undefined
              }
              applySimilarLabel="Apply to all backsplashes"
            />

            <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Pattern Alignment
                </span>
                {(offsetXMm !== 0 || offsetYMm !== 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      updateBacksplash(
                        { patternOffsetMm: { x: 0, y: 0 } },
                        'Reset Pattern Offset'
                      )
                    }
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Reset offset
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Pattern Origin
                </label>
                <div className="grid grid-cols-4 gap-1 p-0.5 bg-slate-100 dark:bg-slate-900 rounded border border-slate-200/80 dark:border-slate-800">
                  {ORIGIN_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.hint}
                      onClick={() =>
                        updateBacksplash(
                          { patternOrigin: opt.id },
                          'Change Backsplash Pattern Origin'
                        )
                      }
                      className={`py-1 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                        patternOrigin === opt.id
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <MetricInput
                  label="Offset X"
                  valueMm={offsetXMm}
                  unit={unit}
                  minMm={-5000}
                  maxMm={5000}
                  onChangeMm={(mm) =>
                    updateBacksplash(
                      { patternOffsetMm: { x: mm, y: offsetYMm } },
                      'Adjust Pattern Offset X',
                      `bs_offx_${bs.id}`
                    )
                  }
                />
                <MetricInput
                  label="Offset Y"
                  valueMm={offsetYMm}
                  unit={unit}
                  minMm={-5000}
                  maxMm={5000}
                  onChangeMm={(mm) =>
                    updateBacksplash(
                      { patternOffsetMm: { x: offsetXMm, y: mm } },
                      'Adjust Pattern Offset Y',
                      `bs_offy_${bs.id}`
                    )
                  }
                />
              </div>
            </div>
          </InspectorSection>

          <InspectorSection
            title="Corner Coordinates (A–D)"
            summary={`Wall ${formatSmartMetric(hostLenMm, unit)}`}
            defaultOpen={true}
          >
            <div className="space-y-1.5">
              {CORNER_LABELS.map((label, idx) => {
                const cornerIdx = idx as 0 | 1 | 2 | 3;
                const corner = bs.corners[cornerIdx];
                const xAlongMm = Math.round(clampNum(corner.u, 0, 1) * hostLenMm);
                return (
                  <div
                    key={`bs_corner_row_${label}`}
                    className="grid grid-cols-[20px_1fr_1fr] items-end gap-1.5 p-1.5 rounded bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800"
                  >
                    <span className="h-6 flex items-center justify-center rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[11px] font-bold text-blue-700 dark:text-blue-300">
                      {label}
                    </span>
                    <MetricInput
                      label={`Along (${label})`}
                      valueMm={xAlongMm}
                      unit={unit}
                      minMm={0}
                      maxMm={Math.round(hostLenMm)}
                      onChangeMm={(mm) =>
                        handleCornerEdit(
                          cornerIdx,
                          { u: clampNum(mm / Math.max(1, hostLenMm), 0, 1) },
                          `Edit Corner ${label} Position`
                        )
                      }
                    />
                    <MetricInput
                      label={`Height (${label})`}
                      valueMm={Math.round(corner.zMm)}
                      unit={unit}
                      minMm={0}
                      maxMm={Math.round(hostHeightMm)}
                      onChangeMm={(mm) =>
                        handleCornerEdit(
                          cornerIdx,
                          { zMm: mm },
                          `Edit Corner ${label} Elevation`
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>
          </InspectorSection>
        </div>
      </div>
    </div>
  );
};
