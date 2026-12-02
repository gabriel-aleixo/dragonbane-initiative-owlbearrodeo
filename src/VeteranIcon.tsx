import { useId } from "react";

// Medal glyph in a 24x24 box: V ribbon + disc with a round-cornered star knocked out.
// A gap ring (negative space) separates the disc from the ribbon.
const RIBBON = "M6 1h4l2 4.5L14 1h4l-4.7 10h-2.6z";
const STAR =
  "M12 12.9L12.76 14.95L14.95 15.04L13.24 16.4L13.82 18.51L12 17.3L10.18 18.51L10.76 16.4L9.05 15.04L11.24 14.95Z";
const STAR_TRANSFORM = "translate(12 16) scale(1.3) translate(-12 -16)";
// Medal placed inside the encasing circle
const MEDAL_TRANSFORM = "translate(12 12.6) scale(.78) translate(-12 -12)";

const Star = ({ color }: { color: string }) => (
  <path
    d={STAR}
    transform={STAR_TRANSFORM}
    fill={color}
    stroke={color}
    strokeWidth={0.8}
    strokeLinejoin="round"
  />
);

interface VeteranIconProps {
  active: boolean;
  size?: number;
}

/**
 * Veteran heroic ability icon.
 * Off: circle outline + solid medal. On: solid circle with the medal knocked out.
 * Uses currentColor, so it follows the surrounding text color / theme.
 */
export function VeteranIcon({ active, size = 16 }: VeteranIconProps) {
  // Unique mask ids per instance (many rows render this icon)
  const uid = useId().replace(/:/g, "");
  const gapId = `vet-gap-${uid}`;
  const starId = `vet-star-${uid}`;
  const medalId = `vet-medal-${uid}`;

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <mask id={gapId} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="#fff" />
          <circle cx="12" cy="16" r="8.3" fill="#000" />
        </mask>
        <mask id={starId} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="#fff" />
          <Star color="#000" />
        </mask>
        <mask id={medalId} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="#fff" />
          <g transform={MEDAL_TRANSFORM}>
            <path d={RIBBON} fill="#000" />
            <circle cx="12" cy="16" r="8.3" fill="#fff" />
            <circle cx="12" cy="16" r="7" fill="#000" />
            <Star color="#fff" />
          </g>
        </mask>
      </defs>
      {active ? (
        <circle cx="12" cy="12" r="11.75" fill="currentColor" mask={`url(#${medalId})`} />
      ) : (
        <>
          <circle cx="12" cy="12" r="11" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <g transform={MEDAL_TRANSFORM} fill="currentColor">
            <path d={RIBBON} mask={`url(#${gapId})`} />
            <circle cx="12" cy="16" r="7" mask={`url(#${starId})`} />
          </g>
        </>
      )}
    </svg>
  );
}
