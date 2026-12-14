import type { Result } from "./Journey";

const navy = "#122b48",
  yellow = "#ffcf43",
  red = "#ed5939",
  ivory = "#fff6d9",
  green = "#007461";
const stops = [
  ["Melawai", 74, 192],
  ["Blok M Square", 210, 129],
  ["Bulungan", 346, 192],
] as const;
const colors = ["#ae3321", "#493586", "#006451"];

function Shop({ id }: { id: number }) {
  return (
    <g
      stroke={navy}
      stroke-width="3"
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      <ellipse
        cy="4"
        rx="56"
        ry="10"
        fill="#163f42"
        opacity=".2"
        stroke="none"
      />
      {id === 0 ? (
        <g>
          <path d="M-42 0V-65H42V0Z" fill="#bf5731" />
          <path d="M-34 0V-42H34V0Z" fill="#ffcd60" />
          <path d="M-29-17H29M-20 0V-35M0 0V-35M20 0V-35" />
          <path d="M-51-45L-41-66H41L51-45Z" fill="#32526a" />
          <path d="M-28-55H28V-84H-28Z" fill={ivory} />
          <path
            d="M-15-69Q-3-82 8-73L15-78V-61L8-66Q-3-56-15-69Z"
            fill={red}
            stroke="none"
          />
          <path d="M-31-43H31V-24H-31Z" fill={green} />
          <path d="M-10-41V-23M10-41V-23" stroke={ivory} stroke-width="2" />
          {[-39, 39].map((x) => (
            <g key={x} transform={`translate(${x} -27)`}>
              <path d="M0-18V17" stroke-width="7" />
              <rect x="-10" y="-14" width="20" height="28" rx="9" fill={red} />
              <path
                d="M-6-5H6M-7 1H7M-6 7H6"
                stroke={yellow}
                stroke-width="2"
              />
            </g>
          ))}
        </g>
      ) : id === 1 ? (
        <g>
          <path d="M-46 0V-54H46V0Z" fill="#65448d" />
          <path d="M-51-52L-44-66H44L51-52Z" fill={yellow} />
          <rect x="-39" y="-45" width="78" height="37" fill={navy} />
          {Array.from({ length: 10 }, (_, i) => (
            <rect
              key={i}
              x={-36 + i * 7.3}
              y={-35 + (i % 3) * 4}
              width="6"
              height={24 - (i % 3) * 4}
              fill={[red, yellow, ivory, "#5bd0b0"][i % 4]}
              stroke="none"
            />
          ))}
          <circle cy="-63" r="28" fill={navy} stroke={ivory} />
          <path
            d="M-19-63a19 19 0 0 1 19-19M19-63a19 19 0 0 1-19 19"
            stroke="#6a819b"
            fill="none"
          />
          <circle cy="-63" r="10" fill={red} stroke="none" />
          <circle cy="-63" r="3" fill={ivory} stroke="none" />
        </g>
      ) : (
        <g>
          <path d="M-38 0V-60M38 0V-60" stroke-width="6" />
          <path d="M-48-31H48V-2H-48Z" fill="#f9ae54" />
          <rect x="-16" y="-25" width="32" height="17" rx="3" fill={ivory} />
          <path d="M-10-20H10M-10-14H5" stroke-width="2" />
          <circle cx="-32" r="9" fill={navy} />
          <circle cx="32" r="9" fill={navy} />
          <path d="M-54-59Q-36-85 0-85T54-59Z" fill={red} />
          {Array.from({ length: 6 }, (_, i) => (
            <path
              key={i}
              d={`M${-54 + i * 18}-59h18v6q-9 10-18 0Z`}
              fill={i % 2 ? ivory : red}
              stroke-width="2"
            />
          ))}
          <path d="M-31-44H1V-31H-31ZM-33-45H3M-17-49H-12" fill="#a5ccd0" />
          <path d="M11-41H32Q29-29 21-31Q13-31 11-41Z" fill={ivory} />
        </g>
      )}
    </g>
  );
}

export function Stamp({ id, won }: { id: number; won: boolean }) {
  return (
    <svg class="souvenir" viewBox="-62 -62 124 124" aria-hidden="true">
      <circle
        r="57"
        fill={ivory}
        stroke={won ? colors[id] : "#68727a"}
        stroke-width="6"
      />
      <circle
        r="49"
        fill="none"
        stroke={navy}
        stroke-width="2"
        stroke-dasharray="3 5"
      />
      <g transform="translate(0 30) scale(.7)">
        <Shop id={id} />
      </g>
    </svg>
  );
}

export function MapArt({ results }: { results: Result[] }) {
  const current = results.length;
  return (
    <svg
      class="blok-map"
      role="img"
      aria-label="Peta ilustrasi dari Melawai ke Blok M Square lalu Bulungan"
      viewBox="0 0 420 258"
    >
      <defs>
        <linearGradient id="dusk" x2="0" y2="1">
          <stop stop-color="#ff9766" />
          <stop offset="1" stop-color="#fff0ae" />
        </linearGradient>
        <pattern
          id="windows"
          width="8"
          height="10"
          patternUnits="userSpaceOnUse"
        >
          <rect width="4" height="6" fill="#f6c386" />
        </pattern>
      </defs>
      <rect width="420" height="116" fill="url(#dusk)" />
      <circle cx="332" cy="48" r="36" fill="#ffe88d" />
      <path
        d="M9 27H89M40 19H64M262 23H293M347 36H395"
        stroke={ivory}
        stroke-width="5"
        stroke-linecap="round"
      />
      {[
        47, 35, 62, 51, 24, 43, 58, 33, 53, 43, 61, 36, 51, 39, 63, 32, 51, 24,
      ].map((y, i) => (
        <g key={i} transform={`translate(${i * 24} ${y})`}>
          <rect width="22" height="68" fill={i % 2 ? "#9d6670" : "#776584"} />
          <rect x="3" y="4" width="16" height="53" fill="url(#windows)" />
        </g>
      ))}
      <g transform="rotate(-4 0 85)">
        <path d="M0 87H430" stroke="#233c56" stroke-width="10" />
        <path
          d="M13 86v36M130 86v34M296 86v50M404 86v45"
          stroke="#253e57"
          stroke-width="13"
        />
        <path
          d="M-3 80V50H137Q149 50 154 66L156 80Z"
          fill={ivory}
          stroke={navy}
          stroke-width="3"
        />
        <path d="M0 74H153" stroke="#299ca9" stroke-width="5" />
        {Array.from({ length: 8 }, (_, i) => (
          <rect
            key={i}
            x={i * 16}
            y="55"
            width="12"
            height="12"
            rx="2"
            fill={navy}
          />
        ))}
        <path d="M132 55H146L151 67H132Z" fill={navy} />
      </g>
      <path d="M0 94L420 72V258H0Z" fill="#adcfac" />
      <path
        d="M0 135L420 91M102 84L0 251M304 84L420 251M0 183L420 249M0 244L420 174M201 94L217 258"
        stroke="#f6e6b9"
        stroke-width="22"
      />
      {[13, 121, 295, 401, 162, 253, 8, 409].map((x, i) => (
        <g
          key={x}
          transform={`translate(${x} ${[112, 112, 104, 98, 225, 229, 220, 194][i]})`}
        >
          <path d="M0 0v20" stroke={navy} stroke-width="4" />
          <circle r="13" fill={green} />
          <circle cx="-4" cy="-6" r="9" fill="#57a76b" />
        </g>
      ))}
      <path
        d="M74 197Q144 209 155 147Q159 122 210 126Q269 121 274 155Q288 207 346 197"
        fill="none"
        stroke={navy}
        stroke-width="10"
      />
      <path
        d="M74 197Q144 209 155 147Q159 122 210 126Q269 121 274 155Q288 207 346 197"
        fill="none"
        stroke={yellow}
        stroke-width="4"
        stroke-dasharray="7 6"
      />
      {stops.map(([name, x, y], id) => {
        const done = results[id],
          active = current === id,
          w = id === 1 ? 146 : 120;
        return (
          <g
            key={name}
            transform={`translate(${x} ${y})`}
            text-anchor="middle"
            font-weight="900"
          >
            {active && (
              <circle
                cy="-40"
                r="59"
                fill="#fff4c0"
                stroke={yellow}
                stroke-width="5"
              />
            )}
            <Shop id={id} />
            <rect
              x={-w / 2}
              width={w}
              y="13"
              height="32"
              rx="9"
              stroke={navy}
              stroke-width="3"
              fill={active ? yellow : navy}
            />
            <text y="35" font-size="17" fill={active ? navy : ivory}>
              {name}
            </text>
            <circle
              cx="-42"
              cy="-73"
              r="16"
              stroke={navy}
              stroke-width="3"
              fill={done?.win ? green : active ? yellow : ivory}
            />
            <text
              x="-42"
              y="-67"
              font-size="18"
              fill={done?.win ? ivory : navy}
            >
              {done ? (done.win ? "✓" : "×") : id + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
