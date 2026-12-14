// Fictional storefronts. Repeated motifs make the second detail matter.
const ink = "#172940",
  paper = "#ffedbc";
const marks = [
  '<path d="M-32 0Q-16-23 13-9L30-19V19L13 9Q-16 23-32 0" fill="currentColor"/><circle cx="-16" cy="-2" r="3" fill="#ffedbc"/>',
  '<path d="M-33 16L-9-18L4 2L14-10L33 16Z" fill="currentColor"/><circle cx="17" cy="-15" r="5" fill="currentColor"/>',
  '<path d="M-29-2H29Q23 21 0 21Q-23 21-29-2" fill="currentColor"/><path d="M-12-8q6-6 0-13M0-8q6-6 0-13M12-8q6-6 0-13" fill="none" stroke="currentColor" stroke-width="4"/>',
];
const repeat = (n: number, draw: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => draw(i)).join("");
function front(mark: number, left: boolean, cloth: string) {
  const x = left ? 44 : 276;
  return (
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 256">
 <defs><linearGradient id="wood" x2="0" y2="1"><stop stop-color="#713932"/><stop offset="1" stop-color="#cd7548"/></linearGradient>
 <linearGradient id="lit" x2="0" y2="1"><stop stop-color="#fb8d41"/><stop offset="1" stop-color="#ffe89c"/></linearGradient>
 <radialGradient id="red"><stop stop-color="#ffbb57"/><stop offset="1" stop-color="#ee432e"/></radialGradient></defs>
 <rect width="320" height="256" fill="${ink}"/>
 <rect x="5" width="310" height="238" fill="url(#wood)"/>
 ${repeat(26, (i) => `<path d="M${6 + i * 12} 0v238" stroke="#4b2529" stroke-width="3"/>`)}
 <path d="M0 4Q120 37 320 4M0 8Q200 45 320 8" stroke="${ink}" fill="none" stroke-width="3"/>
 <rect x="0" y="57" width="320" height="23" fill="${ink}"/>
 ${repeat(20, (i) => `<path d="M${i * 16} 57h14l-2 12h-14Z" fill="#436072"/>`)}
 <g stroke="${ink}" stroke-width="4">
 <rect x="61" y="10" width="198" height="58" rx="7" fill="${paper}"/>
 <path d="M76 32h40m-40 11h40M204 32h40m-40 11h40" stroke="${cloth}"/>
 <rect x="16" y="97" width="288" height="129" fill="url(#lit)"/>
 <path d="M16 143h288M16 192h288M16 205h288" />
 ${repeat(13, (i) => `<path d="M${16 + i * 24} 98v128"/>`)}
 <rect x="84" y="95" width="152" height="139" fill="#362939"/>
 <rect x="96" y="118" width="128" height="108" fill="url(#lit)"/>
 <path d="M160 118v108M96 191h128M96 169h128" stroke-width="7"/>
 ${repeat(4, (i) => `<path d="M${78 + i * 41} 84h41v48q-20 9-41 0Z" fill="${cloth}"/><circle cx="${98 + i * 41}" cy="112" r="7" fill="none" stroke="${paper}" stroke-width="2"/>`)}
 <path d="M${x} 74v30"/><rect x="${x - 11}" y="96" width="22" height="70" rx="4"/>
 <rect x="${x - 23}" y="100" width="46" height="61" rx="20" fill="url(#red)"/>
 </g>
 ${repeat(6, (i) => `<path d="M${x - 19} ${111 + i * 8}h38" stroke="#902629" opacity=".55"/>`)}
 <g transform="translate(160 39)" color="${ink}">${marks[mark]}</g>
 <path d="M0 239h320v17H0Z" fill="#69748a"/><path d="M0 248h320M56 239l-8 17M264 239l8 17" stroke="${ink}" stroke-width="2"/>
 <path d="M83 230h154l12 12H71Z" fill="#e3a96f" stroke="${ink}" stroke-width="3"/>
 <g transform="translate(${320 - x} 201)">
 ${repeat(7, (i) => `<ellipse transform="rotate(${i * 23 - 69})" cy="-14" rx="7" ry="21" fill="${i % 2 ? "#257460" : "#75af72"}" stroke="${ink}" stroke-width="2"/>`)}
 <path d="M-20 0h40l-5 30h-30Z" fill="#d0603e" stroke="${ink}" stroke-width="4"/></g></svg>`)
  );
}
export const shops = [0, 1, 2, 0, 2, 1].map((m, i) => {
  const left = i % 2 === 0,
    teal = [0, 1, 4].includes(i);
  return {
    src: front(m, left, teal ? "#006554" : "#a82f39"),
    detail: `Papan ${["ikan", "gunung", "mangkuk"][m]}, lampion di ${left ? "kiri" : "kanan"}, tirai ${teal ? "hijau" : "merah"}`,
  };
});
