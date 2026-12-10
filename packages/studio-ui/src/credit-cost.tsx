import { t } from './i18n';
import { CreditsShort, offerCredits } from './current-user';

export type CreditCost =
  | { credits: number; kind?: 'exact' | 'about' | 'from' | 'upTo' }
  | { min: number; max: number };

export function creditCostText(cost: CreditCost): string {
  if ('min' in cost) return cost.min === cost.max ? creditCostText({ credits: cost.min }) : t('common.creditsRange', { min: cost.min, max: cost.max });
  if (cost.kind === 'about') return t('common.creditsAbout', { n: cost.credits });
  if (cost.kind === 'from') return t('common.creditsFrom', { n: cost.credits });
  if (cost.kind === 'upTo') return t('common.creditsUpTo', { n: cost.credits });
  return t(cost.credits === 1 ? 'common.creditOne' : 'common.credits', { n: cost.credits });
}

export function ButtonCreditCost({ cost }: { cost: CreditCost | null | undefined }) {
  if (!cost) return null;
  return <span className="font-normal tabular-nums opacity-70">· {creditCostText(cost)}</span>;
}

export function creditsShortError(message = t('chatGen.notEnoughCreditsTop')): CreditsShort {
  return new CreditsShort(message);
}

export function offerCreditsFor(error: unknown): boolean {
  if (!(error instanceof CreditsShort)) return false;
  void offerCredits();
  return true;
}
