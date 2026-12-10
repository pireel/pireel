export type EditorialCandidateRole = 'hook' | 'momentum' | 'proof' | 'reflection' | 'ending' | 'versatile';

export type EditorialContentRole = 'person-primary' | 'environment' | 'detail' | 'transition' | 'mixed' | 'other';

export type EditorialFacing = 'frontal' | 'near_frontal' | 'profile' | 'back' | 'no_person';

export type EditorialCandidateIssue =
  | 'incomplete-action'
  | 'weak-presence'
  | 'awkward-expression'
  | 'open-mouth'
  | 'multiple-people'
  | 'poor-composition'
  | 'subject-crop'
  | 'obstruction'
  | 'setup-artifact'
  | 'technical-risk'
  | 'style-mismatch'
  | 'near-duplicate';

export interface EditorialRoleFit {
  role: EditorialCandidateRole;
  score: number;
}

export type EditorialActionPhase = 'setup' | 'transition' | 'performance' | 'hold' | 'exit-reset';

export interface EditorialActionPhaseRange {
  phase: EditorialActionPhase;
  startSec: number;
  endSec: number;
  note: string;
}

export interface EditorialRejectedRange {
  startSec: number;
  endSec: number;
  reason: string;
}

export interface EditorialScoreBreakdown {
  subjectClarity: number;
  aestheticFit: number;
  composition: number;
  temporalCompleteness: number;
  editability: number;
}

export interface EditorialCutOption {
  durationSec: number;
  startSec: number;
  endSec: number;
  score: number;
  reason: string;
}

export type EditorialShotSize = 'wide' | 'medium' | 'close-up' | 'extreme-close-up' | 'mixed';

export type EditorialCameraMove = 'static' | 'handheld' | 'pan' | 'tilt' | 'dolly' | 'zoom' | 'mixed';

export interface EditorialShotLog {
  subject: string;
  wardrobe: string;
  setting: string;
  props: string;
  shotSize: EditorialShotSize;
  camera: EditorialCameraMove;
  lighting: string;
}

export interface EditorialCandidateReview {
  candidateId: string;
  startSec: number;
  endSec: number;
  rank: number;
  verdict: 'strong' | 'usable' | 'reject' | 'unreviewed';
  score: number;
  aestheticVerdict?: 'strong' | 'usable' | 'reject' | 'unreviewed';
  aestheticScore?: number;
  localCompliance?: 'passed' | 'trimmed' | 'rejected' | 'unverified';
  contentRole: EditorialContentRole;
  facing?: EditorialFacing;
  log?: EditorialShotLog;
  action: string;
  rationale: string;
  suggestedStartSec?: number;
  suggestedEndSec?: number;
  peakSec?: number;
  openingFrameScore: number;
  openingFrameSec?: number;
  openingFrameState: string;
  roleFit: EditorialRoleFit[];
  issues: EditorialCandidateIssue[];
  scoreBreakdown: EditorialScoreBreakdown;
  actionPhases: EditorialActionPhaseRange[];
  rejectedRanges: EditorialRejectedRange[];
  entryState: string;
  exitState: string;
  cameraMotion: string;
  subjectPlacement: string;
  bestUse: string;
  cutOptions: EditorialCutOption[];
  reserve?: boolean;
}
