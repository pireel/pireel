
export const EASE = {
  out: 'power3.out',
  inOut: 'power2.inOut',
  land: 'back.out(1.4)',
} as const;

export function fadeUp(sel: string, at: number, opts: { y?: number; dur?: number } = {}): string {
  const { y = 14, dur = 0.3 } = opts;
  return `tl.from('${sel}',{autoAlpha:0,y:${y},duration:${dur},ease:'${EASE.out}'},${at});`;
}

export function drawRule(sel: string, at: number, opts: { dur?: number; origin?: 'left' | 'center' } = {}): string {
  const { dur = 0.24, origin = 'left' } = opts;
  return `tl.from('${sel}',{scaleX:0,transformOrigin:'${origin} center',duration:${dur},ease:'${EASE.inOut}'},${at});`;
}

export function staggerUp(sel: string, at: number, opts: { each?: number; y?: number; dur?: number } = {}): string {
  const { each = 0.07, y = 12, dur = 0.26 } = opts;
  return `tl.from('${sel}',{autoAlpha:0,y:${y},duration:${dur},ease:'${EASE.out}',stagger:${each}},${at});`;
}

export function heroLand(sel: string, at: number, opts: { dur?: number; from?: number } = {}): string {
  const { dur = 0.42, from = 0.86 } = opts;
  return `tl.from('${sel}',{autoAlpha:0,scale:${from},duration:${dur},ease:'${EASE.land}'},${at});`;
}

export function countUp(sel: string, final: string, at: number, dur = 0.7): string | null {
  const m = final.match(/^([^0-9-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/);
  if (!m) return null;
  const [, prefix, numRaw, suffix] = m as unknown as [string, string, string, string];
  const grouped = numRaw.includes(',');
  const target = Number(numRaw.replace(/,/g, ''));
  if (!Number.isFinite(target)) return null;
  const decimals = numRaw.includes('.') ? (numRaw.split('.')[1] ?? '').length : 0;
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return (
    `(function(){var o={v:0},el=document.querySelector('${sel}');` +
    `tl.to(o,{v:${target},duration:${dur},ease:'${EASE.out}',onUpdate:function(){` +
    `var n=o.v.toFixed(${decimals});` +
    (grouped ? `n=n.replace(/\\B(?=(\\d{3})+(?!\\d))/g,',');` : '') +
    `if(el)el.textContent='${esc(prefix)}'+n+'${esc(suffix)}';}},${at});})();`
  );
}

export function sweep(sel: string, at: number, dur = 0.3): string {
  return `tl.from('${sel}',{scaleX:0,transformOrigin:'left center',duration:${dur},ease:'${EASE.inOut}'},${at});`;
}
