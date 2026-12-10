import type { Block } from './composition-core';

export const COMPONENT_SETTLE_SEC = 2.2;

export function componentSettledLocalSec(block: Pick<Block, 'durationSec' | 'motion'>): number {
  const last = Math.max(0, block.durationSec - 0.05) * 0.9;
  if (block.motion?.off) return Math.min(COMPONENT_SETTLE_SEC, last);
  const speed = block.motion?.speed && block.motion.speed > 0 ? block.motion.speed : 1;
  return Math.min((block.motion?.delaySec ?? 0) + COMPONENT_SETTLE_SEC / speed, last);
}

export function componentSettledAtSec(block: Pick<Block, 'startSec' | 'durationSec' | 'motion'>): number {
  return Math.round((block.startSec + componentSettledLocalSec(block)) * 100) / 100;
}
