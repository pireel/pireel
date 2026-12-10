import type {
  EditorRenderPlan,
  NarrativeTimelineClip,
  VideoShotTimelinePlacement,
} from '@pireel/studio-engine/composition';

export interface NarrativeTimelinePlacement extends VideoShotTimelinePlacement {
  enabled: boolean;
}

export interface PrimaryNarrativeRenderPlan {
  trackId: string;
  hidden: boolean;
  muted: boolean;
  placements: NarrativeTimelinePlacement[];
  activePlacements: VideoShotTimelinePlacement[];
  activeEntries: EditorRenderPlan['narrative'];
}

function spinePlacement(clip: NarrativeTimelineClip): Pick<VideoShotTimelinePlacement, 'box'> {
  return clip.box ? { box: clip.box } : {};
}

export function primaryNarrativeRenderPlan(plan: EditorRenderPlan): PrimaryNarrativeRenderPlan {
  const track = plan.tracks.find((candidate) => candidate.id === plan.primaryNarrativeTrackId);
  const placements = plan.narrative.map((entry): NarrativeTimelinePlacement => ({
    shotId: entry.clipId,
    startSec: entry.startSec,
    endSec: entry.endSec,
    enabled: entry.clip.enabled,
    ...spinePlacement(entry.clip),
  }));
  const activeEntries = plan.narrative.filter((entry) => entry.clip.enabled);
  return {
    trackId: plan.primaryNarrativeTrackId,
    hidden: track?.hidden ?? false,
    muted: track?.muted ?? false,
    placements,
    activePlacements: activeEntries.map((entry) => ({
      shotId: entry.clipId,
      startSec: entry.startSec,
      endSec: entry.endSec,
      ...spinePlacement(entry.clip),
    })),
    activeEntries,
  };
}
