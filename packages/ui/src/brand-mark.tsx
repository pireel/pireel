interface Props {
  size?: number;
  variant?: 'dark' | 'light' | 'chromatic' | 'adaptive';
  className?: string;
}

export function PiGlyph({
  stroke,
  strokeWidth = 14,
}: {
  stroke: string;
  strokeWidth?: number;
}) {
  return (
    <g
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {}
      <path d="M12 28H88" pathLength={100} />
      <path d="M34 28 30 80" pathLength={100} />
      <path d="M66 28v38q0 14 16 11" pathLength={100} />
    </g>
  );
}

export function BrandMark({
  size = 28,
  variant = 'dark',
  className = '',
}: Props) {
  const shift = 1.8;
  const radius = 22;
  const mainColor = variant === 'adaptive' ? 'currentColor' : variant === 'light' ? '#ffffff' : '#17181b';
  const leadingColor = '#c4f24c';
  const trailingColor = '#e85a2a';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      aria-label="Pireel"
    >
      {variant === 'light' && (
        <rect width="100" height="100" rx={radius} ry={radius} fill="#17181b" />
      )}
      {variant !== 'adaptive' && (
        <>
          <g transform={`translate(${-shift} ${-shift})`}>
            <PiGlyph stroke={leadingColor} />
          </g>
          <g transform={`translate(${shift} ${shift})`}>
            <PiGlyph stroke={trailingColor} />
          </g>
        </>
      )}
      <PiGlyph stroke={mainColor} />
    </svg>
  );
}
