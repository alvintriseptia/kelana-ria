import type { StopProps } from "./Journey";
import { useLayoutEffect, useState, useRef } from "preact/hooks";
import "./soundtrack.css";

const catalog = [
  ["Malam di Solo", "Malam Panjang", "Malam Minggu"],
  ["Hujan Pertama", "Selepas Hujan", "Hujan Merah"],
  ["Surat dari Ambon", "Surat Terakhir", "Surat Tanpa Nama"],
  ["Jalan Pulang", "Belum Pulang", "Pulang Sendiri"],
  ["Langit Timur", "Di Bawah Langit", "Langit Kelabu"],
  ["Laut Tenang", "Laut Biru", "Laut Tanpa Tepi"],
];
const distractors = [
  "Semalaman",
  "Kehujanan",
  "Bersurat",
  "Kepulangan",
  "Langitnya",
  "Pelaut",
  "Dari Selatan",
  "Untuk Dua",
  "Yang Hilang",
  "Solois",
  "Terdiam",
  "Terlambat",
];
function shuffle<T>(items: T[]) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function deal() {
  const hits = shuffle(
    catalog.map(([, a, b]) => (Math.random() < 0.5 ? a : b)),
  );
  const extras = shuffle(distractors);
  return [0, 1, 2].map((i) =>
    shuffle([
      ...hits.slice(i * 2, i * 2 + 2),
      ...extras.slice(i * 4, i * 4 + 4),
    ]),
  );
}
const ignored = new Set([
  "yang",
  "dari",
  "pada",
  "untuk",
  "dengan",
  "dalam",
  "atau",
]);
function match(book: number, title: string) {
  const words: string[] = title.toLowerCase().match(/[a-z]+/g) ?? [];
  return catalog[book][0]
    .toLowerCase()
    .split(" ")
    .find((w) => w.length >= 4 && !ignored.has(w) && words.includes(w));
}
function hint(title: string) {
  return title.replace(
    /[A-Za-z]{4,}/g,
    (w) => w.slice(0, 2) + "·".repeat(w.length - 3) + w.slice(-1),
  );
}
type Stage = "intro" | "a" | "b" | "prep" | "peek" | "vote" | "hunt" | "result";
export function Soundtrack({ exit, complete }: StopProps) {
  const [stage, set] = useState<Stage>("intro"),
    [boxes, stock] = useState(deal);
  const [a, setA] = useState(-1),
    [b, setB] = useState(-1),
    [choice, pick] = useState(-1);
  const [opened, open] = useState<number[]>([]),
    [album, select] = useState("");
  const [timed, toggle] = useState(true),
    [left, tick] = useState(0),
    [expired, timeout] = useState(false);
  const end = useRef(0),
    heading = useRef<HTMLHeadingElement>(null);
  const running = timed && (stage === "peek" || stage === "hunt");
  function begin(phase: "peek" | "hunt") {
    const time = phase === "peek" ? 15 : 45;
    tick(time);
    end.current = performance.now() + time * 1000;
    set(phase);
  }
  function finish(late: boolean) {
    timeout(late);
    set("result");
  }
  function overdue() {
    if (timed && performance.now() >= end.current) {
      finish(true);
      return true;
    }
    return false;
  }
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    if (!running) return;
    const id = window.setInterval(() => {
      const n = Math.ceil((end.current - performance.now()) / 1000);
      if (n > 0) return tick(n);
      window.clearInterval(id);
      if (stage === "peek") set("vote");
      else finish(true);
    }, 100);
    return () => window.clearInterval(id);
  }, [stage]);
  function reset() {
    stock(deal());
    setA(-1);
    setB(-1);
    pick(-1);
    open([]);
    select("");
    timeout(false);
    set("a");
  }
  const other = choice === a ? b : a;
  const answer = (id: number) => boxes.flat().find((s) => match(id, s))!;
  const word = choice >= 0 ? match(choice, album) : undefined;
  const title = {
    intro: "Buku ini punya soundtrack?",
    a: "Pilih bukumu, A",
    b: "Giliran B memilih",
    prep: "Siap mengintip?",
    peek: "Ingat nomor petinya!",
    vote: "Bawa satu buku",
    hunt: "Cari albumnya",
    result: expired
      ? "Waktu habis!"
      : word
        ? "Ketemu pasangannya!"
        : "Hampir cocok!",
  }[stage];
  const book = (id: number) => (
    <span class={"st-book st-" + id}>{catalog[id][0]}</span>
  );
  const cover = (name: string, i: number) => (
    <span class={"st-cover st-" + (i % 6)}>
      <i aria-hidden="true" />
      {name}
    </span>
  );
  const rules = (
    <details>
      <summary>Aturan kata yang cocok</summary>Minimal 4 huruf dan harus satu
      kata utuh. Huruf besar dan tanda baca diabaikan. Kata “yang”, “dari”,
      “pada”, “untuk”, “dengan”, “dalam” dan “atau” tidak dihitung.
    </details>
  );
  return (
    <main class="lt st">
      <div class="lt-head">
        <strong>Kelana Ria</strong>
        <button
          onClick={() => {
            if (
              stage === "intro" ||
              stage === "result" ||
              confirm("Keluar dan hapus ronde ini?")
            ) {
              if (complete && stage === "result")
                complete({
                  kind: "album",
                  win: !expired && !!word,
                  book: catalog[choice][0],
                  album,
                  expired,
                  answer: answer(choice),
                });
              else exit();
            }
          }}
        >
          Keluar ×
        </button>
      </div>
      <section>
        <div class="lt-line">
          <b>Blok M Square · Basement</b>
          {running && <strong role="timer">{left} dtk</strong>}
        </div>
        <h1 tabIndex={-1} ref={heading}>
          {title}
        </h1>
        {stage === "intro" && (
          <>
            <div class="st-art" aria-hidden="true">
              <span class="shelf-spines" />
              <div>
                RAK BUKU
                <br />×<br />
                BURSA MUSIK
              </div>
              <i />
            </div>
            <p>
              Di basement Blok M Square ada bursa buku dan sentra musik. Bisakah
              kalian menemukan satu kata yang menghubungkan judul buku dan
              album?
            </p>
            <p>
              <b>2 pemain · 1 layar.</b> Pilih satu buku per orang, intip tiga
              peti, lalu sepakati satu buku. Hanya dua peti boleh dibuka.
            </p>
            {rules}
            <button class="cta" onClick={reset}>
              Masuk ke rak buku →
            </button>
            <button class="lt-link" onClick={() => toggle(!timed)}>
              {timed ? "Main tanpa batas waktu" : "Pakai timer"}
            </button>
          </>
        )}
        {(stage === "a" || stage === "b") && (
          <>
            <p>
              {stage === "a"
                ? "Pilih judul dengan kata yang mungkin ada di album. Sebutkan kata andalanmu."
                : "A membawa “" +
                  catalog[a][0] +
                  "”. Pilih buku berbeda dan sebutkan kata andalanmu."}
            </p>
            <div class="st-grid">
              {catalog.map((item, i) => (
                <button
                  key={i}
                  disabled={stage === "b" && i === a}
                  aria-pressed={i === (stage === "a" ? a : b)}
                  onClick={() => (stage === "a" ? setA(i) : setB(i))}
                >
                  {book(i)}
                  {stage === "b" && a === i
                    ? "Milik A"
                    : (stage === "a" ? a : b) === i
                      ? "✓ Dipilih"
                      : "Pilih"}
                </button>
              ))}
            </div>
            <button
              class="cta"
              disabled={(stage === "a" ? a : b) < 0}
              onClick={() => set(stage === "a" ? "b" : "prep")}
            >
              {stage === "a" ? "Oper ke B →" : "Ke sentra musik →"}
            </button>
          </>
        )}
        {(stage === "prep" || stage === "vote") && (
          <>
            <p>
              {stage === "prep"
                ? "Judul album akan terlihat sebagian" +
                  (timed ? " selama 15 detik" : "") +
                  ". A dan B, ingat peti yang mungkin berisi pasangan buku masing-masing."
                : "Diskusikan peti mana yang kalian ingat. Pilih satu buku. Buku satunya tidak bisa diambil lagi setelah dikunci."}
            </p>
            <div class="st-duo">
              {[a, b].map((id, i) =>
                stage === "prep" ? (
                  <div key={id}>
                    {book(id)}Pemain {i ? "B" : "A"}
                  </div>
                ) : (
                  <button
                    key={id}
                    aria-pressed={choice === id}
                    onClick={() => pick(id)}
                  >
                    {book(id)}
                    {choice === id ? "✓ " : ""}Buku {i ? "B" : "A"}
                  </button>
                ),
              )}
            </div>
            {stage === "prep" ? (
              <button class="cta" onClick={() => begin("peek")}>
                Intip tiga peti →
              </button>
            ) : (
              <button
                class="cta"
                disabled={choice < 0}
                onClick={() => begin("hunt")}
              >
                Kunci buku{timed ? " · Cari 45 detik" : " dan cari"} →
              </button>
            )}
          </>
        )}
        {stage === "peek" && (
          <>
            <p>
              {catalog[a][0]} × {catalog[b][0]}
            </p>
            {boxes.map((box, i) => (
              <div class="st-hints" key={i}>
                <b>Peti {i + 1}</b>
                {box.map((s) => (
                  <span key={s}>{hint(s)}</span>
                ))}
              </div>
            ))}
            <button class="cta" onClick={() => set("vote")}>
              Tutup peti dan diskusi →
            </button>
          </>
        )}
        {stage === "hunt" && (
          <>
            <p>
              Untuk <b>“{catalog[choice][0]}”</b>, temukan satu kata utuh yang
              sama. A cari, B periksa.
            </p>
            <div class="st-lids">
              {boxes.map((_, i) => (
                <button
                  key={i}
                  disabled={opened.includes(i) || opened.length === 2}
                  onClick={() => {
                    if (!overdue()) open([...opened, i]);
                  }}
                >
                  {opened.includes(i) ? "✓" : "Buka"} peti {i + 1}
                </button>
              ))}
            </div>
            <p role="status">
              {2 - opened.length} peti lagi boleh dibuka. Satu tebakan.
            </p>
            <div class="st-grid">
              {opened.flatMap((i) =>
                boxes[i].map((s, j) => (
                  <button
                    key={s}
                    aria-pressed={album === s}
                    onClick={() => {
                      if (!overdue()) select(s);
                    }}
                  >
                    {cover(s, j)}
                  </button>
                )),
              )}
            </div>
            <button
              class="cta st-lock"
              disabled={!album}
              onClick={() => {
                if (!overdue()) finish(false);
              }}
            >
              {album ? "Kunci “" + album + "”" : "Pilih album"}
            </button>
            {rules}
          </>
        )}
        {stage === "result" && (
          <>
            <div class="st-duo">
              <div>{book(choice)}Buku kalian</div>
              <div>{cover(answer(choice), 2)}Pasangan sah</div>
            </div>
            <p>
              {expired ? (
                "Waktu habis sebelum kalian mengunci jawaban."
              ) : word ? (
                <b>Kalian cocok lewat kata “{word}”!</b>
              ) : (
                "“" + album + "” tidak punya kata utuh yang cocok."
              )}{" "}
              Pasangannya ada di peti{" "}
              {boxes.findIndex((box) => box.includes(answer(choice))) + 1}.
            </p>
            <aside>
              <b>Kalau tadi pilih buku satunya?</b>
              <p>
                “{catalog[other][0]}” cocok dengan “{answer(other)}” di peti{" "}
                {boxes.findIndex((box) => box.includes(answer(other))) + 1}.{" "}
                {opened.some((i) => boxes[i].includes(answer(other)))
                  ? "Kalian sempat membuka peti itu!"
                  : "Peti itu tetap tertutup."}
              </p>
            </aside>
            <p>
              Di Blok M Square, kalian bisa berburu buku bekas sekaligus kaset,
              CD dan piringan hitam. Kalau mampir, judul apa yang bakal kalian
              cari?
            </p>
            <a
              href="https://blokmsquare.co.id/pasar-musik/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Kenali Sentra Musik ↗
            </a>
            {complete ? (
              <button
                class="cta"
                onClick={() =>
                  complete({
                    kind: "album",
                    win: !expired && !!word,
                    book: catalog[choice][0],
                    album,
                    expired,
                    answer: answer(choice),
                  })
                }
              >
                Lanjut ke Bulungan →
              </button>
            ) : (
              <button class="cta" onClick={reset}>
                Acak peti · Tukar peran
              </button>
            )}
          </>
        )}
      </section>
      <small>Simulasi berdua · Judul rekaan · Tanpa skor pertandingan</small>
    </main>
  );
}
