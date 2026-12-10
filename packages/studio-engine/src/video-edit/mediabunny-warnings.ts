const INSTALLED = Symbol.for('pireel.mediabunny-warning-filter');
const UNSUPPORTED_AUDIO = /^Unsupported audio codec \(sample entry type '([^']+)'\)\.$/;

export function installMediaBunnyWarningFilter(target: { warn: (...args: unknown[]) => void } = console): void {
  const holder = target as typeof target & { [INSTALLED]?: true };
  if (holder[INSTALLED]) return;
  holder[INSTALLED] = true;
  const seen = new Set<string>();
  const original = target.warn.bind(target);
  target.warn = (...args: unknown[]) => {
    const first = args[0];
    const match = typeof first === 'string' ? UNSUPPORTED_AUDIO.exec(first) : null;
    if (match) {
      const codec = match[1]!;
      if (seen.has(codec)) return;
      seen.add(codec);
      original(`${first} That audio track is ignored; further notices for '${codec}' are muted.`);
      return;
    }
    original(...args);
  };
}

installMediaBunnyWarningFilter();
