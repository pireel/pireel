import { renderScope, type ScopeKind } from '@pireel/studio-engine/color-measure';

const GAP = 8;
const LABEL_H = 18;

export function scopeSheet(pixels: ImageData, kinds: readonly ScopeKind[], label: string): { dataUrl: string; width: number; height: number } | null {
  if (!kinds.length) return null;
  const scopes = kinds.map((kind) => renderScope(kind, pixels.data, pixels.width, pixels.height));
  const width = scopes.reduce((sum, scope) => sum + scope.width, 0) + GAP * (scopes.length + 1);
  const height = Math.max(...scopes.map((scope) => scope.height)) + LABEL_H + GAP * 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#060607';
  ctx.fillRect(0, 0, width, height);
  ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  let x = GAP;
  for (const scope of scopes) {
    ctx.putImageData(new ImageData(new Uint8ClampedArray(scope.data), scope.width, scope.height), x, GAP + LABEL_H);
    ctx.fillStyle = '#d8d8dc';
    ctx.fillText(`${label} · ${scope.kind}`, x, GAP + LABEL_H / 2);
    if (scope.kind !== 'vectorscope') {
      ctx.fillStyle = '#7a7a80';
      for (const [value, text] of [[255, '255'], [128, '128'], [0, '0']] as const) {
        const y = GAP + LABEL_H + (scope.kind === 'histogram' ? scope.height - 2 : scope.height - 1 - value);
        if (scope.kind !== 'histogram') ctx.fillText(text, x + 2, Math.min(height - 6, Math.max(GAP + LABEL_H + 6, y)));
      }
    }
    x += scope.width + GAP;
  }
  return { dataUrl: canvas.toDataURL('image/png'), width, height };
}
