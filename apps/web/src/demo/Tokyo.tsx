import type { StopProps } from "./Journey";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { shops } from "./melawai";
import "./tokyo.css";
const modes = [
  { title: "Santai", see: 45, draw: 60 },
  { title: "Seru", see: 30, draw: 30 },
  { title: "Nekat", see: 15, draw: 15 },
];
type Phase =
  | "street"
  | "mode"
  | "ready"
  | "see"
  | "draw"
  | "pass"
  | "guess"
  | "reveal"
  | "empty";
type Stroke = [number, number][];
function paint(canvas: HTMLCanvasElement, lines: Stroke[]) {
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fffdf4";
  c.fillRect(0, 0, 800, 640);
  c.strokeStyle = "#122b48";
  c.lineWidth = 10;
  c.lineCap = c.lineJoin = "round";
  for (const line of lines) {
    c.beginPath();
    c.moveTo(...line[0]);
    c.lineTo(line[0][0] + 0.1, line[0][1]);
    for (const p of line) c.lineTo(...p);
    c.stroke();
  }
}
async function download(target: number, sketch: string, win: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 784;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#122b48";
  c.fillRect(0, 0, 1200, 784);
  c.fillStyle = "#ffce3f";
  c.font = "bold 32px sans-serif";
  c.fillText("KELANA RIA    /    MELAWAI    •    SIMULASI", 48, 68);
  c.fillStyle = "white";
  c.font = "bold 64px sans-serif";
  c.fillText("Lost in Little Tokyo", 48, 150);
  for (const [i, src] of [sketch, shops[target].src].entries()) {
    const image = new Image();
    image.src = src;
    await image.decode();
    c.drawImage(image, 48 + i * 564, 194, 540, 432);
  }
  c.font = "bold 30px sans-serif";
  c.fillText("Gambar kami", 48, 676);
  c.fillText("Kedai " + (target + 1) + " · Ilustrasi", 612, 676);
  c.fillStyle = "#ffce3f";
  c.fillText(win ? "Ketebak!" : "Nyaris! Coba lagi?", 48, 744);
  const a = document.createElement("a");
  a.href = canvas.toDataURL();
  a.download = "Kelana-Ria-Melawai.png";
  a.click();
}
export function Tokyo({ exit, complete }: StopProps) {
  const [phase, go] = useState<Phase>("street"),
    [level, setLevel] = useState(1),
    [target, setTarget] = useState(-1),
    [pick, choose] = useState(-1);
  const [left, setLeft] = useState(0),
    [sketch, save] = useState(""),
    [count, setCount] = useState(0),
    [error, setError] = useState(false);
  const [relaxed, relax] = useState(false);
  const pad = useRef<HTMLCanvasElement>(null),
    lines = useRef<Stroke[]>([]),
    pen = useRef(-1),
    deadline = useRef(0),
    heading = useRef<HTMLHeadingElement>(null);
  const mode = modes[level],
    win = target === pick,
    timed = !relaxed && (phase === "see" || phase === "draw");
  function begin(next: "see" | "draw") {
    const duration = mode[next];
    deadline.current = performance.now() + duration * 1000;
    setLeft(duration);
    go(next);
  }
  function start() {
    const pool = shops.map((_, i) => i).filter((i) => i !== target);
    setTarget(pool[Math.floor(Math.random() * pool.length)]);
    choose(-1);
    save("");
    setError(false);
    lines.current = [];
    pen.current = -1;
    setCount(0);
    begin("see");
  }
  function lock() {
    if (!lines.current.length) return go("empty");
    save(pad.current!.toDataURL());
    go("pass");
  }
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    if (phase === "draw") paint(pad.current!, lines.current);
    if (!timed) return;
    const id = window.setInterval(() => {
      const seconds = Math.ceil((deadline.current - performance.now()) / 1000);
      if (seconds > 0) return setLeft(seconds);
      window.clearInterval(id);
      if (phase === "see") begin("draw");
      else lock();
    }, 100);
    return () => window.clearInterval(id);
  }, [phase]);
  function stroke(e: PointerEvent) {
    const canvas = pad.current!;
    if (!relaxed && performance.now() >= deadline.current) return lock();
    if (e.type === "pointerdown" && pen.current === -1) {
      canvas.setPointerCapture(e.pointerId);
      pen.current = e.pointerId;
      lines.current.push([]);
      setCount(lines.current.length);
    }
    if (pen.current !== e.pointerId) return;
    const b = canvas.getBoundingClientRect();
    lines.current
      .at(-1)!
      .push([
        ((e.clientX - b.left) * 800) / b.width,
        ((e.clientY - b.top) * 640) / b.height,
      ]);
    paint(canvas, lines.current);
  }
  const title = {
    street: "Lost in Little Tokyo",
    mode: "Berani secepat apa?",
    ready: "Giliran penggambar",
    see: "Ingat dua cirinya!",
    draw: "Gambar dari ingatan",
    pass: "Oper ke penebak",
    guess: "Kedai yang mana?",
    reveal: win ? "Ketebak!" : "Beda kedai!",
    empty: "Kertas masih kosong",
  }[phase];
  const street = (
    <div class="lt-strip" tabIndex={0} aria-label="Deretan enam kedai">
      {shops.map(({ src, detail }, i) => (
        <button key={i} aria-pressed={i === pick} onClick={() => choose(i)}>
          <img src={src} alt={detail} />
          {pick === i ? "✓ " : ""}Kedai {i + 1}
        </button>
      ))}
    </div>
  );
  return (
    <main class="lt melawai">
      <div class="lt-head">
        <strong>Kelana Ria</strong>
        <button
          onClick={() => {
            if (
              ["street", "reveal", "mode", "empty"].includes(phase) ||
              confirm("Keluar dan hapus ronde ini?")
            ) {
              if (complete && phase === "reveal")
                complete({ kind: "sketch", win, sketch, target, pick });
              else exit();
            }
          }}
        >
          Keluar ×
        </button>
      </div>
      <section>
        <div class="lt-line">
          <b>Melawai · Demo berdua</b>
          {timed && <strong role="timer">{left} dtk</strong>}
        </div>
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {phase === "street" && (
          <>
            <p>
              Geser deretan kedai rekaan ini. Satu orang menggambar dari
              ingatan, satu lagi mencari kedainya di layar yang sama.
            </p>
            {street}
            <p>
              {pick < 0
                ? "Ketuk kedai untuk melihat cirinya."
                : shops[pick].detail}
            </p>
            <button class="cta" onClick={() => go("mode")}>
              Pilih tantangan →
            </button>
          </>
        )}
        {phase === "mode" && (
          <>
            <p>
              Sepakati waktu untuk mengamati dan menggambar.{" "}
              {complete
                ? "Semua tingkat memberi satu cap jika berhasil."
                : "Kartu latihan hanya berlaku di demo ini."}
            </p>
            {modes.map((m, i) => (
              <button
                class="alt"
                key={i}
                onClick={() => {
                  setLevel(i);
                  relax(false);
                  go("ready");
                }}
              >
                <span>
                  {m.title}
                  {!complete && " · " + (i + 1) + " kartu"}
                  <br />
                  <small>
                    Amati {m.see} dtk · Gambar {m.draw} dtk
                  </small>
                </span>
              </button>
            ))}
            <button
              class="lt-link"
              onClick={() => {
                relax(true);
                go("ready");
              }}
            >
              Latihan tanpa waktu
            </button>
          </>
        )}
        {phase === "ready" && (
          <>
            <p>
              Penebak, lihat ke arah lain dulu. Penggambar, rahasiakan layar
              sampai diminta mengopernya.
            </p>
            <p>
              Ingat bentuk papan dan posisi lampion. Setelah kedai hilang,
              gambar tanpa menulis angka atau nama.
            </p>
            <button class="cta" onClick={start}>
              Buka kedai rahasia
              {!relaxed && " · " + mode.see + " dtk"}
            </button>
            <button class="lt-link" onClick={() => go("mode")}>
              Ganti tantangan
            </button>
          </>
        )}
        {phase === "see" && (
          <>
            <img
              class="lt-sign"
              src={shops[target].src}
              alt={shops[target].detail}
            />
            <button class="cta" onClick={() => begin("draw")}>
              Mulai menggambar
              {!relaxed && " · " + mode.draw + " dtk"}
            </button>
          </>
        )}
        {phase === "draw" && (
          <>
            <p>Gunakan jari atau mouse. Tanpa angka atau nama.</p>
            <canvas
              aria-label="Kertas gambar"
              width={800}
              height={640}
              ref={pad}
              onPointerDown={stroke}
              onPointerMove={stroke}
              onLostPointerCapture={(e) => {
                if (pen.current === e.pointerId) pen.current = -1;
              }}
            />
            <button
              class="lt-link"
              disabled={!count}
              onClick={() => {
                if (!relaxed && performance.now() >= deadline.current)
                  return lock();
                pen.current = -1;
                lines.current.pop();
                paint(pad.current!, lines.current);
                setCount(lines.current.length);
              }}
            >
              ↶ Batalkan goresan
            </button>
            <button class="cta" disabled={!count} onClick={lock}>
              Kunci gambar →
            </button>
          </>
        )}
        {phase === "empty" && (
          <>
            <p>Waktu habis sebelum ada goresan. Coba lagi dengan kedai baru.</p>
            <button class="cta" onClick={() => go("mode")}>
              Pilih waktu
            </button>
          </>
        )}
        {phase === "pass" && (
          <>
            <p>
              Kedai rahasia sudah disembunyikan. Serahkan layar ke temanmu tanpa
              memberi petunjuk.
            </p>
            <button class="cta" onClick={() => go("guess")}>
              Aku penebak · Lihat gambar
            </button>
          </>
        )}
        {phase === "guess" && (
          <>
            <img class="lt-sketch" src={sketch} alt="Gambar temanmu" />
            <p>
              Geser dan pilih kedai. Kamu boleh bertanya sekali dengan jawaban
              iya atau tidak.
            </p>
            {street}
            <button
              class="cta"
              disabled={pick < 0}
              onClick={() => go("reveal")}
            >
              {pick < 0 ? "Pilih kedai dulu" : "Kunci kedai " + (pick + 1)}
            </button>
          </>
        )}
        {phase === "reveal" && (
          <>
            <p>
              Tebakanmu {pick + 1} · Jawaban {target + 1}
              {!complete &&
                !relaxed &&
                " · " + (win ? level + 1 : 0) + " kartu latihan"}
            </p>
            <div class="lt-pair">
              <div>
                <img src={sketch} alt="Gambar pemain" />
                Gambar kalian
              </div>
              <div>
                <img src={shops[target].src} alt={shops[target].detail} />
                Kedai rahasia
              </div>
            </div>
            <p>{shops[target].detail}. Detail mana yang paling membantu?</p>
            <aside>
              <b>Di balik lampion Melawai</b>
              <p>
                Komunitas Jepang di Blok M ikut membentuk deretan izakaya,
                tempat berkumpul sepulang kerja. Di Melawai, lampion dan papan
                bercahaya beraksara Jepang menandai banyak kedai.
              </p>
              <a
                href="https://news.detik.com/x/detail/intermeso/20241117/-Yang-Tersayang-Blok-M/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Baca cerita Melawai di detik ↗
              </a>
            </aside>
            <button
              class="cta"
              onClick={() =>
                download(target, sketch, win).catch(() => setError(true))
              }
            >
              Simpan kartu PNG ↓
            </button>
            {error && (
              <p role="alert">
                Gagal menyimpan. Ambil tangkapan layar atau coba lagi.
              </p>
            )}
            {complete ? (
              <button
                class="cta"
                onClick={() =>
                  complete({ kind: "sketch", win, sketch, target, pick })
                }
              >
                Lanjut ke Blok M Square →
              </button>
            ) : (
              <button class="alt" onClick={() => go("mode")}>
                Tukar peran · Main lagi
              </button>
            )}
          </>
        )}
      </section>
      <small>Ilustrasi rekaan · Gambar hanya di perangkat ini</small>
    </main>
  );
}
