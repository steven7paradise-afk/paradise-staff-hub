import { useId } from "react";

// The two edges meet and switch sides where the silk twists.
function fold(t: number) {
  return `M288 ${190 + 44*t}
    C462 ${224 - 66*t} 562 ${128 - 186*t} 704 ${62 - 8*t}
    S932 ${174 + 77*t} 1100 ${54 + 34*t}
    Q1220 ${-31 + 16*t} 1320 ${-67 - 40*t}`;
}

export function CashArtwork() {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 1200 144"
      preserveAspectRatio="none"
    >
      <defs>
        <radialGradient id={id + "-sky"} cx="68%" cy="80%" r="46%">
          <stop stopColor="#854059" />
          <stop offset=".58" stopColor="#592942" />
          <stop offset="1" stopColor="#361e32" />
        </radialGradient>
        <linearGradient id={id + "-silk"} gradientUnits="userSpaceOnUse" x1="400" y1="170" x2="1090" y2="10">
          <stop stopColor="#6b354f" stopOpacity="0" />
          <stop offset=".22" stopColor="#a55770" />
          <stop offset=".33" stopColor="#f4b4aa" />
          <stop offset=".42" stopColor="#b26075" />
          <stop offset=".51" stopColor="#60233f" />
          <stop offset=".68" stopColor="#d88392" />
          <stop offset=".76" stopColor="#ffc8b9" />
          <stop offset=".89" stopColor="#914359" />
          <stop offset="1" stopColor="#482239" />
        </linearGradient>
        <linearGradient id={id + "-thread"}>
          <stop stopColor="#dba2a2" stopOpacity="0" />
          <stop offset=".25" stopColor="#ffdebb" />
          <stop offset=".52" stopColor="#f6afac" stopOpacity=".48" />
          <stop offset=".7" stopColor="#fff0cc" />
          <stop offset="1" stopColor="#dba2a2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="1200" height="144" fill={`url(#${id}-sky)`} />
      <path d="M470 175 C674 135 719 -112 1010 12 S1210 94 1310 80 V190 H470Z"
        fill={`url(#${id}-silk)`} opacity=".24" />
      <g fill="none" stroke={`url(#${id}-thread)`} strokeWidth=".6" opacity=".46">
        {Array.from({ length: 14 }, (_, i) => (
          <path key={i} d={`M334 ${172+i*2} C604 ${210-i*8} 637 ${-140+i*6} 942 ${-18+i*5} S1124 136 1310 38`} />
        ))}
      </g>
      <g className="cash-silk">
        <path d={`${fold(0)} V-107 Q1220 -15 1100 88 C932 251 846 166 704 54 C562 -58 462 158 288 234 Z`}
          fill={`url(#${id}-silk)`} />
        <g fill="none" stroke={`url(#${id}-thread)`}>
          {Array.from({ length: 25 }, (_, i) => (
            <path key={i} d={fold(i / 24)} strokeWidth={i % 24 === 0 ? 1.2 : .52}
              opacity={i % 24 === 0 ? 1 : .44} />
          ))}
          <path d="M335 191 C507 185 552 4 677 41 S937 254 1108 80 Q1200 -15 1320 -30" />
          <path d="M350 164 C590 173 696 4 819 39 S1072 160 1270 -55" strokeWidth=".75" />
        </g>
      </g>
    </svg>
  );
}
