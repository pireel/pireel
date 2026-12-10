"use client";
import { useEffect, useState } from "react";
import { confirm } from "@pireel/ui/confirm";
import { editorRequest } from '@pireel/studio-ui/host-request';
import { studioLocale, t } from './i18n';
import { siteUrl } from './site-origin';
import type { CreditCost } from './credit-cost';

export interface CurrentUser {
  user_id: string;
  auth_method: "api_key" | "session" | "anon";
  email: string | null;
  name: string | null;
  role?: string;
  balance?: number;
  member?: boolean;
  export_max_res?: number;
  upgrade_path?: string;
}

export interface CurrentUserBalance {
  user_id: string;
  balance: number;
  buckets: {
    paid: number;
    subscription: number;
    subscription_period_end: string | null;
  };
  unit: "token";
}

let cached: CurrentUser | null | undefined;
let pending: Promise<CurrentUser | null> | null = null;
let balancePending: Promise<CurrentUserBalance | null> | null = null;
let generation = 0;

export function loadCurrentUser(): Promise<CurrentUser | null> {
  if (cached !== undefined) return Promise.resolve(cached);
  if (pending) return pending;

  const requestGeneration = generation;
  const request = editorRequest("/api/me")
    .then(async (response) => {
      if (!response.ok && response.status !== 401)
        throw new Error(`Current user request failed: ${response.status}`);
      const value = response.ok
        ? ((await response.json()) as CurrentUser)
        : null;
      if (generation === requestGeneration) cached = value;
      return value;
    })
    .finally(() => {
      if (pending === request) pending = null;
    });
  pending = request;
  return request;
}

export function loadCurrentUserBalance(): Promise<CurrentUserBalance | null> {
  if (balancePending) return balancePending;

  const request = editorRequest("/api/me/balance")
    .then(async (response) =>
      response.ok
        ? ((await response.json()) as CurrentUserBalance)
        : null,
    )
    .finally(() => {
      if (balancePending === request) balancePending = null;
    });
  balancePending = request;
  return request;
}

export function invalidateCurrentUser(): void {
  generation += 1;
  cached = undefined;
  pending = null;
  balancePending = null;
}

export function useMemberFeatures(): boolean {
  const [member, setMember] = useState(() => cached?.member !== false);
  useEffect(() => {
    let alive = true;
    void loadCurrentUser().then((user) => { if (alive) setMember(user?.member !== false); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return member;
}

const exportCapOf = (user: CurrentUser | null | undefined) => typeof user?.export_max_res === 'number' && user.export_max_res > 0 ? user.export_max_res : null;

export async function exportResolutionCap(): Promise<number | null> {
  return exportCapOf(await loadCurrentUser().catch(() => null));
}

export function useExportResolutionCap(): number | null {
  const [cap, setCap] = useState(() => exportCapOf(cached));
  useEffect(() => {
    let alive = true;
    void loadCurrentUser().then((user) => { if (alive) setCap(exportCapOf(user)); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return cap;
}

function upgradeUrl() {
  const path = cached?.upgrade_path;
  return `/${studioLocale()}${typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path : '/billing'}`;
}

export async function offerMembership(feature: string, body?: string): Promise<void> {
  const go = await confirm({ title: t('workbench.memberOnlyTitle', { feature }), description: body ?? t('workbench.memberOnlyBody'), confirmLabel: t(cached?.upgrade_path ? 'workbench.memberOnlyUpgrade' : 'workbench.memberOnlyPlans') });
  if (go) window.open(siteUrl(upgradeUrl()), '_blank', 'noopener');
}

export class CreditsShort extends Error {}

export interface CreditGate {
  short: boolean;
  need: number | null;
  balance: number | null;
  offer(): Promise<void>;
}

export function useCreditGate(cost: CreditCost | null | undefined, refresh?: unknown): CreditGate {
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void loadCurrentUserBalance().then((value) => { if (alive) setBalance(value ? value.balance : null); }).catch(() => {});
    return () => { alive = false; };
  }, [refresh]);
  const need = cost ? ('min' in cost ? cost.min : cost.credits) : null;
  return { short: need !== null && balance !== null && need > balance, need, balance, offer: () => offerCredits(need ?? undefined, balance ?? undefined) };
}

export async function offerCredits(need?: number, balance?: number): Promise<void> {
  const known = need !== undefined && balance !== undefined;
  const go = await confirm({
    title: t('workbench.creditsShortTitle'),
    description: known ? t('workbench.creditsShortBody', { need, balance }) : t('workbench.creditsShortBodyPlain'),
    confirmLabel: t('workbench.memberOnlyPlans'),
  });
  if (go) window.open(siteUrl(`/${studioLocale()}/billing`), '_blank', 'noopener');
}
