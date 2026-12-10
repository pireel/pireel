export type LocalSpeechStatus = 'unsupported' | 'missing' | 'downloading' | 'installed' | 'failed';

export type LocalSpeechFailure = 'offline' | 'unavailable' | 'damaged' | 'disk';

export interface LocalSpeechState {
  status: LocalSpeechStatus;
  bytes: number;
  received?: number;
  failure?: LocalSpeechFailure;
}

export type LocalSpeechDialect = 'beijing' | 'sichuan';

export interface LocalSpeechVoice {
  id: string;
  name: string;
  mine?: boolean;
  language?: LocalSpeechLanguage;
  dialect?: LocalSpeechDialect;
}

export type LocalCloneError = 'too-short' | 'no-sound' | 'not-found' | 'failed';

export type LocalCloneResult = { voice: LocalSpeechVoice } | { error: LocalCloneError };

export interface LocalCloneRequest {
  contentSig: string;
  name: string;
  consent: true;
  startSec?: number;
  endSec?: number;
}

export interface LocalSpeechClient {
  state(): Promise<LocalSpeechState>;
  download(): Promise<LocalSpeechState>;
  cancel(): Promise<LocalSpeechState>;
  remove(): Promise<LocalSpeechState>;
  voices(): Promise<LocalSpeechVoice[]>;
  cloneVoice(request: LocalCloneRequest): Promise<LocalCloneResult>;
  deleteVoice(id: string): Promise<boolean>;
  subscribe(listener: (state: LocalSpeechState) => void): () => void;
}

export const LOCAL_SPEECH_LANGUAGES = ['zh', 'en', 'ja', 'ko', 'de', 'fr', 'ru', 'pt', 'es', 'it'] as const;

export type LocalSpeechLanguage = (typeof LOCAL_SPEECH_LANGUAGES)[number];

export const LOCAL_CLONE_MIN_SEC = 5;
export const LOCAL_CLONE_SAMPLE_SEC = 15;
