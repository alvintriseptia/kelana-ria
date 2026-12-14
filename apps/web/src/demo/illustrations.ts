// Fixed, illustrative scenes in a 900 × 630 coordinate space. No player input.
const repeat = (n: number, fn: (index: number) => string) => Array.from({ length: n }, (_, i) => fn(i)).join("");
const rect = (x: number, y: number, w: number, h: number, c: string, r = 0) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" rx="${r}"/>`;
const oval = (x: number, y: number, w: number, h: number, c: string) =>
  `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${c}"/>`;
const path = (d: string, c: string, s = "none", w = 0) =>
  `<path d="${d}" fill="${c}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const group = (x: number, y: number, body: string, k = 1) =>
  `<g transform="translate(${x} ${y}) scale(${k})">${body}</g>`;
const navy = "#132e45",
  ink = "#123c3d",
  paper = "#fff2c9",
  gold = "#ffca31",
  brick = "#bd4f32";
function tree(x: number, y: number, k = 1, fall = false) {
  const shades = fall ? ["#a9442e", "#ed7438", "#ffb33b"] : ["#15564e", "#288461", "#79af54"];
  return group(
    x,
    y,
    oval(2, 0, 38, 7, "#12314438") +
      path("M-5 0L-3 -79H4L6 0Z", "#75422e") +
      path("M0 -22L-25 -62M0 -37L23 -76", "none", "#75422e", 5) +
      repeat(5, (i) => {
        const a = [-23, 14, -9, 26, 1][i],
          b = [-63, -65, -78, -79, -100][i];
        return (
          oval(a, b, 26, 25, shades[0]) +
          oval(a - 3, b - 6, 25, 22, shades[1]) +
          oval(a - 9, b - 14, 15, 12, shades[2])
        );
      }),
    k,
  );
}
function pot(x: number, y: number, k = 1) {
  return group(
    x,
    y,
    oval(3, 0, 17, 3, "#39211447") +
      repeat(
        5,
        (i) =>
          '<g transform="rotate(' +
          (i * 32 - 64) +
          ' 0 -13)">' +
          oval(0, -25, 5, 14, i % 2 ? "#7ba44c" : "#14644e") +
          "</g>",
      ) +
      path("M-12 -16H12L8 0H-8Z", brick) +
      rect(-14, -20, 28, 6, "#ff9664", 2),
    k,
  );
}
function skyline(city: boolean) {
  const sky = city ? "#ffd6a0" : "#a8e1e4";
  return (
    rect(0, 0, 900, 630, sky) +
    oval(680, 91, 69, 69, "#ffefad") +
    repeat(4, (i) =>
      group(
        i * 263 - 32,
        27 + (i % 2) * 29,
        oval(68, 0, 35, 16, "#fff9dc") + oval(33, 6, 27, 13, "#fff9dc") + rect(0, 9, 144, 9, "#fff9dc", 5),
      ),
    ) +
    repeat(17, (i) => {
      const h = 46 + ((i * 109) % 102),
        c = city ? "#bb8f78" : "#76a8ab";
      return group(
        i * 58 - 15,
        190 - h,
        rect(0, 0, 51, h, c) +
          rect(0, 0, 12, h, city ? "#e8af85" : "#96cbcc") +
          rect(14, -7, 19, 7, c) +
          repeat(Math.floor(h / 14), (j) => rect(20, 8 + j * 14, 24, 5, sky)),
      );
    }) +
    repeat(18, (i) => tree(6 + i * 55, 233, 0.7 + ((i * 31) % 8) * 0.07, i % 7 === 5))
  );
}
function rail() {
  const wagon =
    rect(0, 0, 181, 44, "#fff9e4", 8) +
    rect(0, 27, 181, 8, "#227193") +
    rect(0, 36, 181, 3, "#e48546") +
    repeat(
      7,
      (i) => rect(6 + i * 25, 5, 19, 18, navy, 3) + path("M" + (6 + i * 25) + " 21l13 -16h6l-13 16Z", "#527286"),
    ) +
    rect(47, 3, 4, 39, "#51768a") +
    rect(122, 3, 4, 39, "#51768a");
  return group(
    0,
    93,
    repeat(4, (i) => rect(46 + i * 255, 65, 24, 88, "#58787d") + rect(46 + i * 255, 65, 9, 85, "#aec2b7")) +
      rect(0, 44, 900, 24, "#f7e5bd") +
      rect(0, 53, 900, 15, "#778b8d") +
      rect(0, 63, 900, 7, navy) +
      '<g class="train">' +
      repeat(4, (i) => group(76 + 184 * i, 0, wagon)) +
      "</g>",
  );
}
function seat(x: number, y: number, shirt: string, hat: boolean) {
  return group(
    x,
    y,
    oval(1, 5, 39, 7, "#451e1433") +
      path("M-17 -20H17L19 2H5L0 -12L-4 2H-19Z", navy) +
      rect(-21, 0, 18, 6, "white", 3) +
      rect(4, 0, 18, 6, "white", 3) +
      path("M-16 -47Q0 -55 16 -47L24 -26L12 -22L11 -16H-12L-14 -23L-24 -26Z", shirt, navy, 2) +
      oval(0, -59, 15, 16, navy) +
      oval(0, -55, 12, 13, "#bc6944") +
      oval(-5, -56, 1.6, 2, navy) +
      oval(5, -56, 1.6, 2, navy) +
      path("M-3 -50q3 3 7 0", "none", paper, 1.7) +
      (hat
        ? path("M-14 -61Q-14 -80 1 -79Q14 -78 15 -61Z", "#e3523b", navy, 1.8) + rect(-19, -64, 38, 5, "#ff7652", 2)
        : path("M-14 -61Q-10 -82 10 -70L14 -56L3 -65Q-4 -60 -14 -61Z", navy)) +
      path("M-18 -27L-8 -23M18 -27L8 -23", "none", "#ad5f43", 7) +
      path("M0 -31l-13 -4 2 12 11 4 12 -4 2 -12Z", "#fff9e5", navy, 1.3),
  );
}
export const parkCoords = [
    [150, 256],
    [750, 256],
    [220, 357],
    [680, 357],
    [278, 462],
    [622, 462],
  ],
  shopCoords = Array.from({ length: 5 }, (_, i) => [114 + i * 168, 477]);
export function park() {
  return (
    skyline(false) +
    rail() +
    rect(0, 211, 900, 422, "#92b971") +
    repeat(12, (i) => tree(i * 84, 240 + (i % 2) * 12, 0.76 + (i % 3) * 0.14, i % 5 === 2)) +
    repeat(3, (i) => {
      const y = 225 + i * 103,
        x = i * 68,
        w = 900 - 2 * x;
      return group(
        x,
        y,
        rect(0, 0, w, 99, "#b96039", 13) +
          rect(0, 0, w, 65, "#ffda93", 12) +
          rect(0, 54, w, 9, "#fff0bc") +
          rect(0, 87, w, 12, "#96422c") +
          repeat(12, (j) => rect((j * w) / 12, 66, 3, 21, "#ce7642")) +
          repeat(2, (j) =>
            group(124 + j * (w - 330), -4, rect(0, 0, 79, 43, "#94492e", 4) + rect(-4, 0, 87, 14, "#eb8b41", 4)),
          ),
      );
    }) +
    path("M420 210H480L535 548H365Z", "#b19780") +
    repeat(
      12,
      (i) =>
        rect(417 - i * 4.6, 218 + i * 26, 66 + i * 9.2, 22, "#f8e4c0", 2) +
        rect(417 - i * 4.6, 239 + i * 26, 66 + i * 9.2, 5, "#846455"),
    ) +
    repeat(6, (i) =>
      seat(
        parkCoords[i][0] + (i % 2 ? -52 : 52),
        parkCoords[i][1] + 13,
        [gold, "#66d3df", "#66d3df", gold, gold, "#66d3df"][i],
        i === 0 || i === 3 || i === 5,
      ),
    ) +
    tree(37, 409, 1.44) +
    tree(863, 427, 1.46, true) +
    tree(89, 546, 1.19, true) +
    tree(806, 557, 1.29) +
    oval(450, 636, 382, 106, navy) +
    oval(450, 624, 382, 105, "#227b77") +
    oval(450, 617, 381, 98, "#fbe4b0") +
    oval(450, 624, 362, 96, "#e8b978") +
    group(
      450,
      585,
      '<text text-anchor="middle" font-family="display" font-size="38" letter-spacing="5" fill="#632f28">PANGGUNG</text>',
    ) +
    repeat(2, (i) =>
      group(
        214 + i * 472,
        549,
        rect(-23, 0, 46, 64, navy, 5) +
          oval(0, 43, 15, 15, "#4c6368") +
          oval(0, 43, 9, 9, navy) +
          oval(0, 15, 9, 9, "#4c6368"),
      ),
    ) +
    pot(340, 557, 1.1) +
    pot(560, 557, 1.1)
  );
}
function shop(i: number) {
  const c = ["#fac176", "#86c5b0", "#f8d88c", "#ed9c7c", "#9ac6c3"][i],
    a = i % 2 ? "#186960" : "#cb442b";
  return group(
    30 + i * 168,
    139,
    rect(0, 0, 168, 362, c) +
      rect(0, 0, 12, 362, "#57361c36") +
      path("M-4 12L21 -31H147L172 12Z", brick) +
      repeat(14, (j) => path("M" + (5 + j * 12) + " 12l" + (20 - 3 * j) + " -41", "none", "#e47d46", 3)) +
      rect(-4, 12, 176, 10, "#843133") +
      repeat(2, (j) =>
        group(
          32 + j * 56,
          43,
          rect(0, 0, 47, 78, paper) + rect(5, 5, 37, 69, navy) + rect(22, 5, 3, 67, c) + rect(5, 31, 37, 4, c),
        ),
      ) +
      rect(6, 125, 156, 12, paper) +
      rect(12, 137, 145, 8, "#b47d56") +
      repeat(12, (j) => rect(10 + j * 13, 100, 3, 26, ink)) +
      rect(10, 97, 146, 4, ink) +
      (i === 0 || i === 3 ? pot(83, 125, 1.4) : pot(39, 125, 1.4) + pot(129, 125, 1.4)) +
      rect(17, 183, 134, 174, navy) +
      repeat(2, (j) =>
        group(
          24 + 74 * j,
          222,
          rect(0, 0, 47, 114, "#39656a") + path("M0 0H47V20L0 77Z", "#669394") + rect(0, 54, 47, 4, navy),
        ),
      ) +
      rect(72, 219, 24, 130, "#ac5c36") +
      rect(76, 233, 16, 43, navy) +
      rect(89, 286, 4, 18, gold) +
      repeat(10, (j) =>
        group(
          4 + j * 16,
          156,
          path("M2 0h13l3 40H-1Z", j % 2 ? paper : a) + rect(-1, 39, 19, 15, j % 2 ? "#ffe3b7" : a, 8),
        ),
      ) +
      repeat(i === 0 || i === 1 || i === 4 ? 2 : 1, (j) =>
        group(
          [2, 2, 1, 1, 2][i] === 1 ? 84 : 46 + j * 76,
          208,
          rect(-2, 0, 4, 15, navy) + oval(0, 22, 10, 11, "#fff4b5") + rect(-9, 9, 18, 5, navy, 2),
        ),
      ) +
      rect(0, 354, 168, 12, "#ffe2a1") +
      rect(0, 366, 168, 8, "#967968") +
      pot(12, 352, 1.5),
  );
}
export function bloc() {
  return (
    skyline(true) +
    rect(0, 473, 900, 157, "#f6dcac") +
    repeat(5, shop) +
    repeat(10, (i) => path("M" + i * 95 + " 515l" + (i * 14 - 70) + " 115", "none", "#dbb584", 2)) +
    tree(4, 484, 1.12) +
    tree(897, 482, 1.1, true) +
    rect(0, 535, 900, 12, "#98735e") +
    rect(0, 547, 900, 83, "#456068") +
    repeat(9, (i) => rect(i * 112, 603, 56, 5, paper)) +
    group(
      80,
      530,
      rect(0, 0, 207, 46, "#1b454e", 12) +
        rect(36, -28, 143, 53, gold, 17) +
        rect(47, -22, 55, 26, "#499698", 8) +
        rect(109, -22, 52, 26, "#499698", 8) +
        rect(-4, 6, 216, 34, gold, 8) +
        repeat(2, (i) => oval(34 + 136 * i, 39, 18, 18, navy) + oval(34 + 136 * i, 39, 9, 9, paper)),
    ) +
    repeat(6, (i) => path("M" + (616 + i * 37) + " 552h23l32 69h-29Z", "#ebe3cf"))
  );
}
