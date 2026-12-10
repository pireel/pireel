let baseline = '';

export function setVisualCraftBaseline(text: string): void {
  baseline = text.trim();
}

export function visualCraftBaseline(): string {
  return baseline;
}
