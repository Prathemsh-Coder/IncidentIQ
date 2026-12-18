// Decorative contours only. The sign-in screen never displays workspace data.
export function SignalArt() {
  return (
    <svg
      className="signalArt"
      viewBox="0 0 720 400"
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="none"
    >
      <defs>
        <linearGradient id="ribbon">
          <stop stopColor="#68eba8" />
          <stop offset=".4" stopColor="#26c486" />
          <stop offset=".76" stopColor="#98ffbc" />
          <stop offset="1" stopColor="#4be19f" />
        </linearGradient>
        <radialGradient id="halo">
          <stop stopColor="#9bffbd" stopOpacity=".65" />
          <stop offset="1" stopColor="#32ea8f" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g stroke="url(#ribbon)" strokeWidth=".9">
        {Array.from({ length: 45 }, (_, i) => (
          <path
            key={i}
            opacity={0.48 * (1 - i / 45)}
            d={`M-10 ${142 + i * 4} C130 ${142 - i * 1.5} 192 ${325 + i * 3} 362 ${170 + i * 4}
              S598 ${68 + i * 6} 740 ${145 - i * 1.9}`}
          />
        ))}
        {Array.from({ length: 52 }, (_, i) => (
          <path
            key={i}
            opacity={0.78 * (1 - i / 52)}
            d={`M-10 ${266 + i * 1.6} C90 ${268 + i * 4} 134 ${172 + i * 3} 230 ${172 + i * 3}
              S375 ${260 + i * 2} 502 ${177 + i * 3.4} S642 ${46 + i * 6} 740 ${48 + i * 5}`}
          />
        ))}
      </g>
      {[
        [97, 175],
        [317, 192],
        [595, 109],
      ].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <circle r="32" fill="url(#halo)" />
          <circle r="10" stroke="#a4ffca" strokeOpacity=".5" />
          <circle r="4" fill="#cbffda" />
        </g>
      ))}
    </svg>
  );
}
