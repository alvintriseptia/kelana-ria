import { MapArt, Stamp } from "./BlokMap";
import { useState, useEffect } from "preact/hooks";
import { Gultik } from "./Gultik";
import { Tokyo } from "./Tokyo";
import { Soundtrack } from "./Soundtrack";
import "./journey.css";
import { Postcard, lines, times, type Result } from "./Postcard";
export type { Result } from "./Postcard";

export type StopProps = {
  exit: () => void;
  complete?: (result: Result) => void;
};
const stops = [
  {
    name: "Melawai",
    game: Tokyo,
    action: "Gambar kedai di Little Tokyo",
    stamp: "Lampion",
  },
  {
    name: "Blok M Square",
    game: Soundtrack,
    action: "Berburu buku dan album",
    stamp: "Vinyl",
  },
  {
    name: "Bulungan",
    game: Gultik,
    action: "Takar dua porsi gultik",
    stamp: "Gultik",
  },
];
function transition(results: Result[]) {
  const last = results.at(-1);
  if (last?.kind === "sketch")
    return (
      (last.win
        ? "“Kok bisa tahu itu kedainya?”"
        : "“Lho, lampionnya di sebelah mana tadi?”") +
      " Sambil bahas gambarnya, kalian turun ke basement Blok M Square. Di antara buku bekas dan piringan hitam, cari dua judul yang nyambung."
    );
  if (last?.kind === "album")
    return (
      (last.expired
        ? "Waktu habis di tengah bongkar peti."
        : last.win
          ? "Kalau sore ini punya soundtrack, judulnya “" + last.album + "”."
          : "Ternyata pasangan bukunya “" + last.answer + "”.") +
      " Perut mulai bunyi. Di tikungan Bulungan, coba takar dua porsi gultik."
    );
  return "“Katanya mau cari makan?” “Iya, tapi coba tebak dulu kedai yang gue gambar.” Di antara lampion Melawai, kalian mulai main.";
}

export function Journey({
  exit,
  results,
  record,
}: {
  exit: () => void;
  results: Result[];
  record: (items: Result[]) => void;
}) {
  const [playing, play] = useState(false);
  const next = stops[results.length],
    score = results.filter((r) => r.win).length;
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [playing, results]);
  if (playing && next) {
    const Game = next.game;
    return (
      <Game
        exit={() => play(false)}
        complete={(result) => {
          record([...results, result]);
          play(false);
        }}
      />
    );
  }
  return (
    <main class="lt trip passport">
      <div class="lt-head">
        <strong>Kelana Ria</strong>
        <button onClick={exit}>Menu demo →</button>
      </div>
      <section>
        <div class="lt-line">
          <b>2 pemain · 1 layar</b>
          <strong>{score}/3 cap</strong>
        </div>
        <h1 tabIndex={-1}>{next ? "Sore di Blok M" : "Cerita sore kalian"}</h1>
        <MapArt results={results} />
        <small class="cartography">
          Peta dan jam ilustrasi · Bukan panduan jalan
        </small>
        {next ? (
          <>
            <p class="next-stop">
              <b>
                {times[results.length]} · {next.name}
              </b>
              <br />
              {transition(results)}
            </p>
            <button class="cta" onClick={() => play(true)}>
              {next.action} →
            </button>
            <p class="tip">
              Satu cap tiap misi yang berhasil. Tetap lanjut kalau meleset. Di
              akhir, simpan cerita kalian sebagai kartu PNG.
            </p>
          </>
        ) : (
          <p>
            <b>{score} dari 3 misi berhasil.</b> Tadinya cuma mau cari makan.
            Sekarang kalian punya sketsa kedai, pasangan judul dan cerita soal
            dua porsi gulai.
          </p>
        )}
        {!next && <Postcard results={results} />}
        {results.map((result, i) => (
          <aside key={i} class={result.win ? "earned" : "missed"}>
            <Stamp id={i} won={result.win} />
            <div>
              <b>
                {stops[i].name} ·{" "}
                {result.win ? "✓ Cap " + stops[i].stamp : "Belum berhasil"}
              </b>
              <p>{lines(result).join(" ")}</p>
            </div>
          </aside>
        ))}
        {!next && (
          <>
            <blockquote class="discussion">
              Kalau perjalanan seperti ini dibuat dari cerita dan rute komunitas
              kalian, pengalaman seperti apa yang ingin kalian ciptakan?
            </blockquote>
            <button class="alt" onClick={() => record([])}>
              Mulai perjalanan baru
            </button>
          </>
        )}
      </section>
      <small>
        Simulasi · Hasil hilang saat halaman dimuat ulang atau perjalanan baru
        dimulai.
      </small>
    </main>
  );
}
