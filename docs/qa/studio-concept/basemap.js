// A fictional city map drawn once. Editor geometry and controls are separate, persistent layers.
export function paintBasemap(canvas) {
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.fillStyle = "#e2e9d8";
  ctx.fillRect(0, 0, width, height);

  const draw = (data, fill, stroke, size = 1) => {
    const shape = new Path2D(data);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(shape);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = size;
      ctx.stroke(shape);
    }
  };

  const parks = [
    "M0 11 132 18 192 95 165 170 79 179 0 143Z",
    "M687 0 900 0 900 139 842 157 761 131 715 53Z",
    "M33 337 121 333 185 399 188 500 0 500 0 387Z",
    "M601 323 694 302 744 350 719 427 630 432 593 382Z",
    "M808 408 905 365 905 500 803 500Z",
  ];
  parks.forEach(park => draw(park, "#c9ddba", "#becfb3"));
  ctx.save();
  ctx.clip(new Path2D(parks.join(" ")));
  ctx.fillStyle = "#a3c299";
  for (let y = 5; y < height; y += 10) {
    for (let x = 7; x < width; x += 12) {
      ctx.beginPath();
      ctx.arc(x + (y % 3) * 2, y, 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  for (let y = 40; y < height; y += 40) {
    for (let x = 60; x < width; x += 45) {
      if ((x * 7 + y) % 11 > 6) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(((x / 45) % 4 - 1.5) * .12);
      ctx.fillStyle = (x + y) % 3 === 0 ? "#e7e3cc" : "#d3dfcd";
      ctx.strokeStyle = "#c3d0bb";
      ctx.fillRect(0, 0, 15 + (x % 12), 8 + y % 11);
      ctx.strokeRect(0, 0, 15 + (x % 12), 8 + y % 11);
      ctx.restore();
    }
  }

  const sideStreets = [
    "M-20 79Q150 96 266 66T528 123T940 75",
    "M-20 206Q150 180 300 221T533 203T931 207",
    "M-20 305Q128 287 276 326T570 323T940 294",
    "M-20 422Q157 398 321 439T633 430T930 419",
    "M104-10Q122 137 193 220T219 514",
    "M292-10Q252 150 318 244T325 510",
    "M610-10Q575 157 628 229T655 515",
    "M808-10Q792 152 838 254T803 521",
    "M15 459 214 264 376 206 507 18",
    "M751 503 777 318 695 198 650 25",
  ];
  sideStreets.forEach(road => draw(road, null, "#f7f7ed", 3));

  const river = "M519-22C467 45 505 130 473 190S440 288 474 341 530 448 500 528";
  draw(river, null, "#b2cecd", 45);
  draw(river, null, "#c6e6eb", 39);
  const arterials = [
    "M-12 151Q195 125 315 149T540 168T922 116",
    "M-20 380Q129 373 258 353T509 365T922 353",
    "M-20 242Q183 265 331 269T557 246T922 262",
    "M381-22Q406 152 366 257T428 525",
    "M705-24Q710 118 711 238T753 526",
  ];
  arterials.forEach(road => {
    draw(road, null, "#c3c8ad", 10);
    draw(road, null, "#fffbea", 7);
  });
  const transit = "M-20 422Q151 351 207 259T323 158Q495 88 640 121T923 80";
  draw(transit, null, "#f7f5e6", 7);
  draw(transit, null, "#957346", 2.6);
  for (const [x, y] of [[122, 348], [222, 235], [338, 153], [570, 117], [761, 117]]) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#fff9e3";
    ctx.fill();
    ctx.stroke();
  }

  ctx.font = '500 13px "DM Sans", sans-serif';
  ctx.fillStyle = "#4f6a60";
  ctx.fillText("TAMAN UTARA", 56, 106);
  ctx.fillText("TERAS PESISIR", 140, 299);
  ctx.fillText("LORONG PASAR", 647, 293);
  ctx.fillText("Sungai Sagara", 480, 303);
  ctx.fillText("Terminal Arunika", 661, 458);
  ctx.font = '500 10px "DM Sans", sans-serif';
  ctx.fillText("Jl. Cemara", 22, 239);
  ctx.fillText("Jl. Sawo", 749, 349);
  ctx.fillText("Jalur Kuning", 532, 102);
}
