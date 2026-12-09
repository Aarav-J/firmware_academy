/**
 * SVG hardware symbol components for use in explainers.
 * These look like real through-hole components.
 */

/** A through-hole LED with dome, legs, and on/off state. */
export function LedSymbol({ on, color = '#ef4444', size = 48 }: { on: boolean; color?: string; size?: number }) {
  const scale = size / 48;
  return (
    <svg
      width={size}
      height={size * 1.5}
      viewBox="0 0 48 72"
      className="hw-led"
      aria-label={`LED ${on ? 'on' : 'off'}`}
      role="img"
    >
      {/* Legs */}
      <line x1="18" y1="42" x2="18" y2="70" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      <line x1="30" y1="42" x2="30" y2="64" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      {/* Cathode flat edge marker */}
      <line x1="27" y1="64" x2="33" y2="64" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      {/* Body/lens */}
      <ellipse
        cx="24"
        cy="26"
        rx="18"
        ry="20"
        fill={on ? color : 'var(--surface-sunken)'}
        stroke={on ? color : 'var(--border-strong)'}
        strokeWidth="2"
        style={{ transition: 'fill 150ms ease' }}
      />
      {/* Dome highlight */}
      <ellipse
        cx="20"
        cy="20"
        rx="6"
        ry="8"
        fill={on ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.1)'}
      />
      {/* Glow when on */}
      {on && (
        <ellipse
          cx="24"
          cy="26"
          rx="22"
          ry="24"
          fill={color}
          opacity="0.25"
          style={{ filter: 'blur(4px)' }}
        />
      )}
      {/* Labels */}
      <text x="12" y="70" fontSize="8" fill="var(--muted)" fontFamily="var(--code-font)">A</text>
      <text x="34" y="64" fontSize="8" fill="var(--muted)" fontFamily="var(--code-font)">K</text>
    </svg>
  );
}

/** A tactile push-button switch with 4 pins. */
export function ButtonSymbol({ pressed, size = 44 }: { pressed: boolean; size?: number }) {
  const scale = size / 44;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 44 44"
      className="hw-button"
      aria-label={`Button ${pressed ? 'pressed' : 'released'}`}
      role="img"
    >
      {/* Body */}
      <rect
        x="8"
        y="8"
        width="28"
        height="28"
        rx="3"
        fill="var(--surface-sunken)"
        stroke="var(--border-strong)"
        strokeWidth="1.5"
      />
      {/* Pins - 2 on each side */}
      <line x1="12" y1="8" x2="12" y2="2" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      <line x1="32" y1="8" x2="32" y2="2" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      <line x1="12" y1="36" x2="12" y2="42" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      <line x1="32" y1="36" x2="32" y2="42" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      {/* Actuator circle */}
      <circle
        cx="22"
        cy="22"
        r="10"
        fill={pressed ? 'var(--accent)' : 'var(--surface)'}
        stroke={pressed ? 'var(--accent)' : 'var(--border-strong)'}
        strokeWidth="1.5"
        style={{ 
          transition: 'fill 100ms ease, transform 100ms ease',
          transform: pressed ? 'translateY(1px)' : 'none',
          transformOrigin: 'center',
        }}
      />
      {/* Press indicator dot */}
      <circle
        cx="22"
        cy="22"
        r="3"
        fill={pressed ? 'var(--on-accent)' : 'var(--muted)'}
        style={{ transition: 'fill 100ms ease' }}
      />
    </svg>
  );
}

/** Brightness indicator bar that fills based on a 0-1 value. */
export function BrightnessBar({ value, height = 60 }: { value: number; height?: number }) {
  const fillHeight = Math.max(0, Math.min(1, value)) * (height - 4);
  return (
    <svg
      width="20"
      height={height}
      viewBox={`0 0 20 ${height}`}
      className="hw-brightness"
      aria-label={`Brightness ${Math.round(value * 100)}%`}
      role="img"
    >
      {/* Background track */}
      <rect
        x="2"
        y="2"
        width="16"
        height={height - 4}
        rx="4"
        fill="var(--surface-sunken)"
        stroke="var(--border)"
        strokeWidth="1"
      />
      {/* Fill from bottom */}
      <rect
        x="4"
        y={height - 2 - fillHeight}
        width="12"
        height={fillHeight}
        rx="3"
        fill="var(--accent)"
        style={{ transition: 'height 150ms ease, y 150ms ease' }}
      />
    </svg>
  );
}
