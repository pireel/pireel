export type DreaminaRegion = 'cn' | 'global';

export const DREAMINA_REGIONS: readonly DreaminaRegion[] = ['cn', 'global'];

export type DreaminaKind = 'image' | 'video' | 'audio';

export type DreaminaAudioKind = 'speech' | 'music';

export interface DreaminaAccount {
  name?: string;
  vip?: boolean;
  vipLevel?: string;
  credits?: string;
}

export type DreaminaStatus = 'off' | 'installing' | 'signing-in' | 'signed-out' | 'connected';

export interface DreaminaState {
  status: DreaminaStatus;
  region?: DreaminaRegion;
  account?: DreaminaAccount;
  failed?: 'install' | 'sign-in';
}

export interface DreaminaModel {
  id: string;
  name: string;
  vip?: boolean;
  modes: string[];
  ratios: string[];
  resolutions: string[];
  durations?: { min: number; max: number; step?: number };
  counts?: { min: number; max: number };
  audio?: DreaminaAudioKind;
  voices?: boolean;
  textMax?: number;
  references?: Record<string, DreaminaReferenceLimits>;
}

export type DreaminaMediaKind = 'image' | 'video' | 'audio';

export interface DreaminaReferenceLimits {
  min: number;
  max: number;
  kinds: Partial<Record<DreaminaMediaKind, { min: number; max: number }>>;
  anyOf?: DreaminaMediaKind[];
}

export interface DreaminaVoice {
  id: string;
  name: string;
}

export interface DreaminaClient {
  icon?: string;
  state(): Promise<DreaminaState>;
  connect(region: DreaminaRegion): Promise<DreaminaState>;
  cancel(): Promise<void>;
  disconnect(): Promise<DreaminaState>;
  models(kind: DreaminaKind): Promise<DreaminaModel[]>;
  voices(model: string): Promise<DreaminaVoice[]>;
  subscribe(listener: (state: DreaminaState) => void): () => void;
}

const PREFIX = 'dreamina:';

export const dreaminaValue = (modelId: string): string => `${PREFIX}${modelId}`;

export function dreaminaModelOf(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.startsWith(PREFIX) && value.length > PREFIX.length ? value.slice(PREFIX.length) : null;
}
