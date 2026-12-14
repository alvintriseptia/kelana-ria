import { useEffect, useState } from "preact/hooks";
import { shops } from "./melawai";

export type Result = { win: boolean } & (
  | { kind: "sketch"; sketch: string; target: number; pick: number }
  | {
      kind: "album";
      book: string;
      album: string;
      expired: boolean;
      answer: string;
    }
  | { kind: "bowl"; a: number; b: number; goal: number }
);
export const times = ["16.30", "17.15", "18.00"];
export function lines(r: Result) {
  switch (r.kind) {
    case "sketch":
      return [
        r.win
          ? "Kedai " + (r.target + 1) + " ketebak!"
          : "Tebakan kami kedai " +
            (r.pick + 1) +
            ". Jawabannya kedai " +
            (r.target + 1) +
            ".",
        shops[r.target].detail + ".",
      ];
    case "album":
      return [
        "Buku pilihan kami “" + r.book + "”.",
        r.expired
          ? "Waktu habis sebelum jawaban terkunci."
          : "Album pilihan kami “" + r.album + "”.",
        r.win
          ? "Dua judul, satu kata yang sama."
          : "Pasangannya “" + r.answer + "”.",
      ];
    case "bowl": {
      const diff = r.a + r.b - r.goal * 2;
      return [
        `A menuang ${r.a} g dan B ${r.b} g.`,
        `Total ${r.a + r.b} g dari target ${r.goal * 2} g.`,
        diff === 0
          ? r.win
            ? "Pas sampai gram terakhir!"
            : "Total pas, tapi porsinya timpang."
          : (diff > 0 ? "Kelebihan " : "Kurang ") +
            Math.abs(diff) +
            " g untuk dua porsi.",
      ];
    }
  }
}
async function image(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}
async function createCard(results: Result[], stamps: SVGSVGElement[]) {
  const sketch = results[0];
  if (sketch.kind !== "sketch" || stamps.length !== 3)
    throw Error("Ronde belum lengkap");
  const [drawing, shop, ...badges] = await Promise.all([
    image(sketch.sketch),
    image(shops[sketch.target].src),
    ...stamps.map((s) =>
      image(
        "data:image/svg+xml;charset=utf-8," +
          encodeURIComponent(new XMLSerializer().serializeToString(s)),
      ),
    ),
  ]);
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1620;
  const c = canvas.getContext("2d")!;
  const ink = "#122b48",
    gold = "#ffce3f",
    cream = "#fff8e6";
  function block(
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    r = 0,
  ) {
    c.fillStyle = fill;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function type(
    text: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    display = false,
    max = 930,
  ) {
    c.fillStyle = color;
    c.font = display
      ? size + "px display, sans-serif"
      : "bold " + size + "px dm, sans-serif";
    c.fillText(text, x, y, max);
  }
  block(0, 0, 1080, 1620, ink);
  block(30, 30, 1020, 1560, cream, 38);
  block(30, 30, 1020, 231, gold, 38);
  block(30, 204, 1020, 57, gold);
  type("KELANA RIA   /   JAKARTA SELATAN", 76, 96, 31);
  type("SORE DI BLOK M", 70, 218, 117, ink, true, 710);
  block(795, 110, 205, 107, ink, 54);
  type(
    results.filter((r) => r.win).length + " / 3 CAP",
    834,
    177,
    38,
    cream,
    false,
    142,
  );
  const locations = ["MELAWAI", "BLOK M SQUARE", "BULUNGAN"];
  const accents = ["#ac3221", "#503785", "#006451"];
  results.forEach((r, i) => {
    const top = [300, 930, 1220][i];
    if (i) {
      c.strokeStyle = "#a6987a";
      c.setLineDash([12, 10]);
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(74, top - 28);
      c.lineTo(1006, top - 28);
      c.stroke();
    }
    c.save();
    if (!r.win) c.filter = "grayscale(1)";
    c.drawImage(badges[i], 62, top, 154, 154);
    c.restore();
    const tone = r.win ? accents[i] : "#535b61";
    type(
      times[i] + "   /   " + locations[i],
      238,
      top + 48,
      54,
      tone,
      true,
      505,
    );
    type(
      r.win ? "DAPAT CAP" : "BELUM BERHASIL",
      760,
      top + 42,
      26,
      tone,
      false,
      250,
    );
    lines(r).forEach((line, j) =>
      type(line, 238, top + 109 + j * 52, 36, ink, false, 756),
    );
  });
  for (const [i, source] of [drawing, shop].entries()) {
    const x = 76 + i * 474;
    block(x - 4, 493, 458, 368, ink, 12);
    block(x, 497, 450, 360, "#fffdf4", 9);
    c.drawImage(source, x, 497, 450, 360);
    type(i === 0 ? "SKETSA KAMI" : "KEDAI RAHASIA", x, 889, 24);
  }
  block(30, 1484, 1020, 106, ink, 32);
  type("Tadinya cuma mau cari makan.", 74, 1551, 38, gold);
  type("SIMULASI  /  BLOK M", 721, 1548, 26, cream, false, 276);
  return canvas.toDataURL("image/png");
}
export function Postcard({ results }: { results: Result[] }) {
  const [src, setSrc] = useState(""),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let alive = true;
    createCard(
      results,
      Array.from(
        document.querySelectorAll<SVGSVGElement>(
          ".passport aside svg.souvenir",
        ),
      ),
    )
      .then((url) => {
        if (alive) setSrc(url);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [results, attempt]);
  if (failed)
    return (
      <div role="alert">
        Kartu belum bisa dibuat. Hasil kalian masih ada.
        <button
          class="alt"
          onClick={() => {
            fail(false);
            retry(attempt + 1);
          }}
        >
          Coba buat lagi
        </button>
      </div>
    );
  if (!src) return <p role="status">Menyiapkan kartu kalian…</p>;
  return (
    <div class="postcard">
      <a class="cta" href={src} download="Cerita-Sore-di-Blok-M.png">
        Simpan kenang-kenangan PNG ↓
      </a>
      <details>
        <summary>Lihat kartu kalian</summary>
        <img
          src={src}
          alt="Sketsa kalian di sebelah kedai rahasia, tiga hasil misi dan cap perjalanan."
        />
        <p>Kalau unduhan tidak mulai, tekan lama gambar untuk menyimpan.</p>
      </details>
    </div>
  );
}
