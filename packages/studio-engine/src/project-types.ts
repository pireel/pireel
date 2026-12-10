import type {WordMask} from './word-masks';
import type {WordDecoration} from './build-blocks';
export type {LocalAssetIndexEntry} from './project-context';
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  masks?: Record<string, WordMask>;
  wordDecorations?: Record<string, WordDecoration>;
  lang?: string;
  speaker?: string;
  words?: { text: string; start: number; end: number; emphasis?: boolean; timing?: 'estimated' }[];
  sub?: string;
  cueSubs?: Record<string, string>;
  captionText?: string;
  cueTexts?: Record<string, string>;
  cueEmphasis?: Record<string, { text: string; words: number[] }>;
  cueLayout?: string[];
  scripted?: boolean;
  subLang?: string;
  cue?: boolean;
}
export interface ProjectCloudMediaIndex {
  video?: { sig: string; key: string };
  clips?: Record<string, { key: string }>;
}
