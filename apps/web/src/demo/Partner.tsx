import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { shops } from "./melawai";
import "./partner.css";

type Mission = {
  place: string;
  story: string;
  prompt: string;
  answer: string;
  decoy: string;
  choice: boolean;
  scene: "shops" | "books" | "field";
  tested: boolean;
};
type Stage = "start" | "place" | "write" | "pass" | "play" | "reveal" | "pack";
export type Draft = {
  name: string;
  editingName: string;
  items: Mission[];
  edit: Mission;
  index: number;
  stage: Stage;
};
const blank: Mission = {
  place: "",
  story: "",
  prompt: "",
  answer: "",
  decoy: "",
  choice: true,
  scene: "field",
  tested: false,
};
const samples: Mission[] = [
  {
    ...blank,
    place: "Little Tokyo, Melawai",
    scene: "shops",
    story:
      "Di Melawai, lampion dan papan kedai ikut membentuk wajah Little Tokyo. Dua kedai di ilustrasi ini sama-sama memakai ikan. Letak lampion membedakannya.",
    prompt:
      "Temukan kedai berpapan ikan dengan lampion di kanan. Apa warna tirainya?",
    answer: "Merah",
    decoy: "Hijau",
  },
  {
    ...blank,
    place: "Basement Blok M Square",
    scene: "books",
    story:
      "Bursa buku dan sentra musik berbagi lantai di basement Blok M Square. Satu kata bisa membawa kita dari rak buku ke peti album.",
    prompt:
      "Baca judul buku dan kedua album. Kata utuh apa yang menghubungkan buku dengan salah satu album?",
    answer: "Malam",
    decoy: "Solo",
    choice: false,
  },
];
export const fresh: Draft = {
  name: "",
  editingName: "",
  items: [],
  edit: blank,
  index: 0,
  stage: "start",
};
const clean = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
function Scene({ scene }: { scene: Mission["scene"] }) {
  if (scene === "field")
    return (
      <aside>
        Amati lokasi bersama pemandu. Untuk latihan di rumah, gunakan foto
        lokasi dari pemandu.
      </aside>
    );
  if (scene === "shops")
    return (
      <div class="pt-scene">
        {[0, 1, 3].map((n) => (
          <img key={n} src={shops[n].src} alt={shops[n].detail} />
        ))}
      </div>
    );
  return (
    <div class="pt-scene">
      {["Malam di Solo", "Solois", "Malam Panjang"].map((t, i) => (
        <div key={t}>
          <small>{i ? "Album" : "Buku"}</small>
          {t}
        </div>
      ))}
    </div>
  );
}
function exportText(d: Draft) {
  return [
    "KELANA RIA · DRAF PEMANDU · SIMULASI",
    d.name,
    "Khusus pemandu. Termasuk kunci jawaban. Belum diterbitkan.",
    ...d.items.map((m, i) =>
      [
        `${i + 1}. ${m.place}`,
        m.tested ? "Sudah dicoba di layar" : "Belum dicoba",
        m.scene === "field"
          ? "Siapkan lokasi atau foto sendiri."
          : "Contoh ilustrasi demo. Ganti dengan bahan yang sudah diverifikasi.",
        m.prompt,
        m.choice
          ? "Pilihan A / B — " + m.answer + " / " + m.decoy
          : "Jawaban singkat",
        "Kunci — " + m.answer,
        "Cerita setelah bermain — " + m.story,
      ].join("\n"),
    ),
    "Sebelum uji lapangan, cek akses, izin, sumber cerita dan kejelasan jawaban. Masukkan misi ke Studio Kreator secara manual.",
  ].join("\n\n");
}
export function Partner({
  draft: d,
  update,
  exit,
}: {
  draft: Draft;
  update: (next: Draft) => void;
  exit: () => void;
}) {
  const { stage, items, edit: m, index } = d;
  const [response, answer] = useState(""),
    [reverse, flip] = useState(false),
    [error, warn] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    warn("");
  }, [stage, index]);
  const patch = (v: Partial<Draft>) => update({ ...d, ...v });
  const go = (stage: Stage) => patch({ stage });
  const change = (fields: Partial<Mission>) =>
    patch({ edit: { ...m, ...fields, tested: false } });
  const valid = (s: string) => !!clean(s);
  function begin(edit: Mission, i = items.length) {
    patch({
      stage: "place",
      edit,
      index: i,
      editingName: d.name || "Jalan sore komunitasku",
    });
  }
  function test() {
    if (!valid(m.prompt) || !valid(m.answer) || (m.choice && !valid(m.decoy)))
      return warn("Lengkapi pertanyaan, kunci dan semua pilihan.");
    if (m.choice && clean(m.answer) === clean(m.decoy))
      return warn("Buat dua pilihan yang berbeda.");
    answer("");
    flip(Math.random() < 0.5);
    go("pass");
  }
  function finish() {
    const next = items.slice();
    next[index] = { ...m, tested: true };
    patch({
      name: d.editingName.trim(),
      items: next,
      edit: next[index],
      stage: "reveal",
    });
  }
  function move(i: number) {
    const next = items.slice();
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    patch({ items: next });
  }
  const title = {
    start: "Giliran komunitasmu",
    place: "Cerita dari mana?",
    write: "Rancang satu misi",
    pass: "Oper ke temanmu",
    play: m.place,
    reveal: clean(response) === clean(m.answer) ? "Ketemu!" : "Coba lihat lagi",
    pack: d.name,
  }[stage];
  const field = (
    key: "place" | "story" | "prompt" | "answer" | "decoy",
    label: string,
    hint: string,
    limit = 60,
  ) => (
    <label>
      {label}
      {limit > 80 ? (
        <textarea
          rows={3}
          placeholder={hint}
          maxLength={limit}
          value={m[key]}
          onInput={(e) => change({ [key]: e.currentTarget.value })}
        />
      ) : (
        <input
          placeholder={hint}
          maxLength={limit}
          value={m[key]}
          onInput={(e) => change({ [key]: e.currentTarget.value })}
        />
      )}
    </label>
  );
  const cards = () => (
    <>
      {samples.map((v, i) => (
        <button key={v.scene} class="pt-sample" onClick={() => begin(v)}>
          {i === 0 ? (
            <img src={shops[0].src} alt="" />
          ) : (
            <span aria-hidden="true" class="pt-record" />
          )}
          <span>
            {v.place}
            <small>
              {i
                ? "Hubungkan dua judul · Teks"
                : "Bandingkan kedai · Pilihan ganda"}
            </small>
          </span>
        </button>
      ))}
      <button class="cta" onClick={() => begin(blank)}>
        Gunakan lokasi sendiri →
      </button>
    </>
  );
  return (
    <main class="lt pt">
      <div class="lt-head">
        <strong>Kelana Ria</strong>
        <button onClick={exit}>Kembali ke demo</button>
      </div>
      <section>
        <div class="lt-line">
          <b>
            {stage === "play" || stage === "pass"
              ? "Uji pemain"
              : "Simulasi Studio Kreator"}
          </b>
          <strong>
            {stage === "pack"
              ? items.length + " misi"
              : stage === "start"
                ? "Mitra"
                : "Titik " + (index + 1)}
          </strong>
        </div>
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {stage === "start" && (
          <>
            <p>
              Kalau lagi memandu, di mana kamu biasanya berhenti dan bilang,
              “Coba lihat ke atas”?
            </p>
            <p>
              Mulai dari contoh atau bawa ceritamu sendiri. Buat satu misi, uji
              berdua, lalu susun rute.
            </p>
            {cards()}
          </>
        )}
        {stage === "place" && (
          <>
            <label>
              Nama paket tur
              <input
                maxLength={70}
                value={d.editingName}
                onInput={(e) => patch({ editingName: e.currentTarget.value })}
              />
            </label>
            {field("place", "Nama lokasi", "Misalnya, gang di belakang pasar")}
            {m.scene !== "field" && (
              <>
                <Scene scene={m.scene} />
                <button
                  class="lt-link"
                  onClick={() => change({ scene: "field" })}
                >
                  Lepas ilustrasi contoh
                </button>
              </>
            )}
            {field(
              "story",
              "Cerita yang dibuka setelah menjawab",
              "Apa yang sering terlewat? Kenapa detail itu penting bagi warga?",
              400,
            )}
            <small>
              Simpan bagian yang paling mengejutkan untuk akhir misi.
            </small>
            <button
              class="cta"
              onClick={() =>
                valid(d.editingName) && valid(m.place) && valid(m.story)
                  ? go("write")
                  : warn("Isi nama paket, lokasi, dan cerita dulu.")
              }
            >
              Buat tantangan →
            </button>
            <button
              class="lt-link"
              onClick={() => go(items.length ? "pack" : "start")}
            >
              Batal dan kembali
            </button>
          </>
        )}
        {stage === "write" && (
          <>
            <aside>
              <b>{m.place}</b>
              <p>{m.story}</p>
            </aside>
            <p>
              Minta pemain mencari, membandingkan, atau menghitung sesuatu yang
              bisa dilihat di sini.
            </p>
            {field(
              "prompt",
              "Tantangan untuk pemain",
              "Cari dua pintu kembar. Motif apa yang hanya ada di pintu kiri?",
              220,
            )}
            <div class="pt-tabs">
              {[true, false].map((c) => (
                <button
                  key={String(c)}
                  aria-pressed={m.choice === c}
                  onClick={() => change({ choice: c })}
                >
                  {c ? "Pilihan ganda" : "Teks singkat"}
                </button>
              ))}
            </div>
            {field("answer", "Kunci jawaban", "Misalnya, bunga")}
            {m.choice ? (
              field("decoy", "Pilihan lain", "Misalnya, daun")
            ) : (
              <small>Huruf besar dan spasi berlebih diabaikan.</small>
            )}
            <button class="cta" onClick={test}>
              Coba sebagai pemain →
            </button>
            <button class="lt-link" onClick={() => go("place")}>
              Edit lokasi dan cerita
            </button>
          </>
        )}
        {stage === "pass" && (
          <>
            <p>
              Kunci dan cerita sudah disembunyikan. Minta temanmu mencoba misi
              ini tanpa dibantu dulu.
            </p>
            <button class="cta" onClick={() => go("play")}>
              Aku pemain · Buka misi
            </button>
            <button class="lt-link" onClick={() => go("write")}>
              Kembali ke editor
            </button>
          </>
        )}
        {stage === "play" && (
          <>
            <p>{m.prompt}</p>
            <Scene scene={m.scene} />
            {m.scene !== "field" && (
              <small>Ilustrasi rekaan untuk latihan.</small>
            )}
            {m.choice ? (
              (reverse ? [m.decoy, m.answer] : [m.answer, m.decoy]).map((v) => (
                <button
                  class="alt"
                  key={v}
                  aria-pressed={v === response}
                  onClick={() => answer(v)}
                >
                  {v === response ? "✓ " : ""}
                  {v}
                </button>
              ))
            ) : (
              <label>
                Jawabanmu
                <input
                  maxLength={60}
                  value={response}
                  onInput={(e) => answer(e.currentTarget.value)}
                />
              </label>
            )}
            <button class="cta" disabled={!valid(response)} onClick={finish}>
              Kunci jawaban
            </button>
            <button class="lt-link" onClick={() => go("pass")}>
              Oper kembali ke pemandu
            </button>
          </>
        )}
        {stage === "reveal" && (
          <>
            <p>
              Jawabanmu <b>{response}</b>.{" "}
              {clean(response) !== clean(m.answer) && (
                <>
                  Kunci pemandu <b>{m.answer}</b>.
                </>
              )}
            </p>
            <aside>
              <b>Cerita di balik {m.place}</b>
              <p>{m.story}</p>
            </aside>
            <p>
              Detail apa yang baru kamu sadari? Ceritakan ke pemandu, lalu
              kembalikan layarnya.
            </p>
            <button class="cta" onClick={() => go("pack")}>
              Lihat paket tur →
            </button>
            <button class="lt-link" onClick={() => go("write")}>
              Perbaiki misi
            </button>
          </>
        )}
        {stage === "pack" && (
          <>
            <p>
              Begini urutan pemberhentian turmu. Di setiap lokasi, pemain
              mengamati dulu, lalu membuka cerita pemandu.
            </p>
            {items.map((item, i) => (
              <aside key={i}>
                <b>
                  {i + 1}. {item.place}
                </b>
                <p>{item.prompt}</p>
                <small>
                  {item.choice ? "Pilihan ganda" : "Teks singkat"} · Sudah
                  dicoba di layar
                </small>
                <div class="pt-tools">
                  <button onClick={() => begin(item, i)}>Edit & uji</button>
                  {i > 0 && <button onClick={() => move(i)}>↑ Naik</button>}
                  <button
                    onClick={() => {
                      if (confirm("Hapus misi ini dari paket?"))
                        patch({
                          items: items.filter((_, n) => n !== i),
                          stage: items.length === 1 ? "start" : "pack",
                        });
                    }}
                  >
                    Hapus
                  </button>
                </div>
              </aside>
            ))}
            <details>
              <summary>+ Tambah lokasi</summary>
              {cards()}
            </details>
            <a
              class="cta"
              download="Kelana-Ria-Draf-Pemandu.txt"
              href={
                "data:text/plain;charset=utf-8," +
                encodeURIComponent(exportText(d))
              }
            >
              Unduh draf pemandu ↓
            </a>
            <p>
              <b>Termasuk kunci jawaban.</b> Untuk uji lapangan, cek izin akses,
              sumber cerita dan kejelasan jawaban. Salin draf secara manual ke
              Studio Kreator jika sudah siap.
            </p>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
      <small>
        Hanya di perangkat ini. Draf hilang saat halaman dimuat ulang. Tidak ada
        yang diterbitkan.
      </small>
    </main>
  );
}
