import type { SVGProps } from 'react';

export const SKILL_ICON_PATHS: readonly string[] = [
  'M12 7v14',
  'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z',
];

export function SkillIcon({ size = 24, strokeWidth = 2, ...props }: Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> & { size?: number | string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      {SKILL_ICON_PATHS.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
