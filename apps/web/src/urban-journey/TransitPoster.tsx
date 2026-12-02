export function TransitPoster() {
  return (
    <svg
      class="uj-transit-art"
      viewBox="0 0 400 210"
      role="img"
      aria-label="Poster grafis Jakarta. Kereta melintas di atas deretan ruko Blok M."
    >
      <defs>
        <pattern
          id="kr-sunlines"
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(30)"
        >
          <path d="M0 0V5" stroke="var(--forest)" stroke-width="1.6" />
        </pattern>
        <g id="kr-car">
          <path
            d="M0 0h56l9 7v16H0z"
            fill="var(--cream)"
            stroke="var(--forest)"
            stroke-width="2.8"
          />
          <path
            d="M5 5h10v8H5zm14 0h10v8H19zm14 0h10v8H33zm14 0h7l7 6v2H47z"
            fill="var(--forest)"
          />
          <path d="M2 18h60" stroke="var(--forest)" stroke-width="2" />
        </g>
      </defs>
      <circle cx="332" cy="55" r="43" fill="var(--gold)" />
      <path d="M289 55a43 43 0 0 0 86 0z" fill="url(#kr-sunlines)" />
      <g fill="var(--forest)">
        <path
          d="M0 162v-42l20-8v44l9-2V96l28-9v60l9-2v-36l33-10v42l8-2v-61l30-8v70zm267-38V83l34-10v52zm43 1V92l29-7v42zm37 2V76l28-8v65z"
          opacity=".22"
        />
        <path d="M0 179v-40h56v42h9v-52h53v56h8v-31h67v39h11v-42h55v45h10v-35h77v39h8v-45h46v55H0z" />
      </g>
      <g fill="var(--cream)">
        <path d="M5 146h40v5H5zm66-10h40v12H71zm64 25h50v5h-50zm76-3h40v5h-40zm68 12h48v5h-48z" />
        <path d="M9 161h6v15H9zm10 0h6v15h-6zm55-7h9v26h-9zm15 0h15v26H89z" />
      </g>
      <g transform="rotate(-13 200 110)">
        <path
          d="M-30 107H430v11H-30zM53 118h10v70H53zm152 0h10v84h-10zm142 0h10v96h-10z"
          fill="var(--forest)"
        />
        <g class="uj-transit-train">
          <use href="#kr-car" x="60" y="81" />
          <use href="#kr-car" x="127" y="81" />
          <use href="#kr-car" x="194" y="81" />
        </g>
      </g>
      <path
        d="M-4 174l72-16h60l56 29h60l57-30h106v60H-4z"
        fill="var(--forest)"
      />
      <path
        class="uj-transit-line"
        stroke-dasharray="1"
        pathLength="1"
        d="M-14 183h79l33-17h52l41 29h65l56-30h99"
        fill="none"
        stroke="var(--lime)"
        stroke-width="5"
      />
      <g class="stop">
        <circle
          cx="312"
          cy="165"
          r="7"
          fill="var(--forest)"
          stroke="var(--lime)"
          stroke-width="4"
        />
        <text
          x="300"
          y="195"
          fill="var(--cream)"
          font-family="DM Sans,Arial,sans-serif"
          font-weight="700"
          font-size="14"
        >
          BLOK M
        </text>
      </g>
    </svg>
  );
}
