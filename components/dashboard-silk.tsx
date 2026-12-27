import { useId } from "react";

export function DashboardSilk() {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;

  return (
    <div
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none", containerType: "inline-size" }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 720 210"
        preserveAspectRatio="none"
        style={{
          position: "absolute", right: 0, top: 0, width: "min(68%, 980px)",
          opacity: "clamp(0.42, calc(100cqw / 900px), 1)",
        }}
      >
        <defs>
          <radialGradient id={`${id}-glow`} cx=".72" cy=".6" r=".65">
            <stop stopColor="#c3697f" stopOpacity=".45" />
            <stop offset="1" stopColor="#793850" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${id}-shade`}>
            <stop stopColor="#281528" />
            <stop offset=".18" stopColor="#281528" stopOpacity=".88" />
            <stop offset=".65" stopColor="#281528" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${id}-back`} x1="0" y1=".6" x2="1" y2=".25">
            <stop stopColor="#f5a1aa" />
            <stop offset=".16" stopColor="#a64768" />
            <stop offset=".36" stopColor="#572139" />
            <stop offset=".51" stopColor="#371529" />
            <stop offset=".68" stopColor="#7e3952" />
            <stop offset=".91" stopColor="#ec9a9e" />
            <stop offset="1" stopColor="#ffe8cf" />
          </linearGradient>
          <linearGradient id={`${id}-silk`} x1=".03" y1=".55" x2=".95" y2=".27">
            <stop stopColor="#6d3452" />
            <stop offset=".19" stopColor="#cf7487" />
            <stop offset=".31" stopColor="#ffcbc1" />
            <stop offset=".37" stopColor="#fff0d9" />
            <stop offset=".46" stopColor="#ffc2b3" />
            <stop offset=".6" stopColor="#ce7381" />
            <stop offset=".78" stopColor="#77314d" />
            <stop offset=".91" stopColor="#471732" />
            <stop offset="1" stopColor="#a85169" />
          </linearGradient>
          <linearGradient id={`${id}-hem`} x1=".12" y1=".9" x2=".86" y2=".1">
            <stop stopColor="#843956" />
            <stop offset=".28" stopColor="#4a1f37" />
            <stop offset=".56" stopColor="#d37988" />
            <stop offset=".73" stopColor="#ffe2c9" />
            <stop offset=".81" stopColor="#fbb1ac" />
            <stop offset="1" stopColor="#89394e" />
          </linearGradient>
        </defs>

        <path fill={paint("glow")} d="M0 0H720V210H0z" />
        <path fill={paint("back")} d="M256 268C477 225 351-54 578-38C653-33 707 48 769 56L780 164C609 161 593 4 501 67C443 107 494 258 256 268Z" />
        <path fill={paint("hem")} d="M302 229C460 138 371-66 589-37C397-44 469 179 302 229Z" />
        <path fill={paint("silk")} d="M58 242C237 220 315-70 501 88C611 182 661 179 778 93L788 179C596 352 489 216 395 144C288 62 171 266 58 242Z" />
        <path fill="#ffeed9" opacity=".27" d="M92 235C285 166 321-45 501 88C315-70 237 220 92 235Z" />
        <path fill="#5c1734" opacity=".23" d="M173 207C294 118 323 48 449 147C548 225 634 309 788 179C596 352 489 216 395 144C320 86 237 170 173 207Z" />
        {Array.from({ length: 32 }, (_, i) => {
          const t = (i / 32) ** 1.6;
          return (
            <path
              key={i}
              d={`M58 242C${237 - 66*t} ${220 + 46*t} ${315 - 27*t} ${-70 + 132*t} ${501 - 106*t} ${88 + 56*t}C${611 - 122*t} ${182 + 34*t} ${661 - 65*t} ${179 + 173*t} ${778 + 10*t} ${93 + 86*t}`}
              fill="none"
              stroke="#fff1df"
              strokeWidth={i === 0 ? 1.3 : 0.6}
              opacity={i === 0 ? 0.8 : 0.09 + (i % 3) * 0.035}
            />
          );
        })}
        <path fill={paint("hem")} d="M405 240C586 254 608 68 752 62V163C660 117 609 273 405 240Z" />
        <path fill="none" stroke="#ffe0bf" strokeWidth="1.1" opacity=".85" d="M405 240C586 254 608 68 752 62" />
        <path fill={paint("shade")} d="M0 0H720V210H0z" />
      </svg>
    </div>
  );
}
