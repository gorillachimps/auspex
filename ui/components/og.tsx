// Pieces shared by the generated images (link previews and app icons). They are
// drawn by satori, which needs inline styles and explicit flex containers.

/** The logo, as in app/icon.svg. */
export function OgMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64">
      <rect width="64" height="64" rx="14" fill="#0d0f14" />
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="12"
        fill="none"
        stroke="#a78bfa"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
      <path
        d="M32 16 L36 28 L48 32 L36 36 L32 48 L28 36 L16 32 L28 28 Z"
        fill="#a78bfa"
      />
      <circle cx="32" cy="32" r="4" fill="#0d0f14" />
    </svg>
  );
}

export function OgStat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <span
        style={{
          fontSize: 14,
          textTransform: "uppercase",
          letterSpacing: 2,
          color: "#8a91a3",
          fontWeight: 600,
        }}
      >
        {label}
      </span>
      <span
        style={{
          marginTop: 4,
          fontSize: 36,
          fontWeight: 700,
          color: "#e6e8ee",
        }}
      >
        {value}
      </span>
    </div>
  );
}
