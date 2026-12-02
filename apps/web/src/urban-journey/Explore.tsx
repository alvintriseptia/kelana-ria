import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { RulebookFormat } from "@kelana-ria/contracts";
import {
  Icon,
  Lead,
  Picture,
  type Artwork,
  type ProductActions,
} from "./shared";

const places = [
  {
    name: "Kota Tua",
    story:
      "Lihat deretan jendela di sekeliling lapangan. Jika fasad-fasad itu bisa bicara, mana yang ingin kamu dengar lebih dulu?",
  },
  {
    name: "Monas",
    story:
      "Di antara pucuk pohon, ada nyala yang tak pernah padam. Ikuti garis tugu sampai ke puncaknya.",
  },
  {
    name: "Jalur transit",
    story:
      "Dari jendela kereta, satu deret atap berganti menjadi deret berikutnya. Bayangkan petunjuk yang hanya terlihat dari jalur ini.",
  },
];

export function World({ art }: { art: Artwork }) {
  const [selected, select] = useState(1);
  return (
    <section
      id="dunia"
      tabIndex={-1}
      class="uj-world uj-block"
      aria-labelledby="uj-world-title"
    >
      <div class="uj-section-intro">
        <div>
          <Lead n="02" text="Dunia Kelana Ria" />
          <h2 id="uj-world-title">
            Kota yang sama.
            <br />
            <em>Cara melihat yang berbeda.</em>
          </h2>
        </div>
        <p>
          Pilih penanda di miniatur Jakarta. Setiap sudut membuka cara lain
          untuk membaca kota.
        </p>
      </div>
      <div class="uj-world-model">
        <Picture
          src={art.diorama}
          mobile={art.dioramaMobile}
          alt="Miniatur Kota Tua, Monas, dan jalur kereta di atas meja."
        />
        <svg
          class="uj-model-route"
          viewBox="0 0 1000 400"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            pathLength="1"
            d="M240 300C330 285 260 180 425 185S500 140 555 155 650 270 835 215"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-dasharray="1"
          />
        </svg>
        {places.map((p, i) => (
          <button
            key={p.name}
            class={"uj-pin uj-pin-" + i}
            aria-label={"Jelajahi " + p.name}
            aria-pressed={selected === i}
            onClick={() => select(i)}
          >
            <span>0{i + 1}</span>
          </button>
        ))}
      </div>
      <div class="uj-place-detail" aria-live="polite">
        <span class="uj-index">0{selected + 1} / 03</span>
        <h3>{places[selected].name}</h3>
        <p>{places[selected].story}</p>
        <a href="#misi" aria-label="Lanjut ke misi pertama">
          <Icon name="arrow" />
        </a>
      </div>
    </section>
  );
}
export function Mission({ art }: { art: Artwork }) {
  const [phase, setPhase] = useState<"start" | "question" | "answer">("start");
  const [correct, setCorrect] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    panel.current
      ?.querySelector<HTMLElement>("[data-focus]")
      ?.focus({ preventScroll: true });
  }, [phase]);
  return (
    <section
      id="misi"
      tabIndex={-1}
      class="uj-mission"
      aria-labelledby="uj-mission-title"
    >
      <div class="uj-mission-image">
        <Picture src={art.monument} alt="Puncak emas pada miniatur Monas." />
        <span class="uj-photo-caption">
          <Icon name="pin" /> Monumen Nasional, Jakarta Pusat
        </span>
      </div>
      <div class="uj-mission-copy" ref={panel}>
        <Lead n="03" text="Misi pertama" />
        <h2 id="uj-mission-title">
          Baca jejak di <em>puncak Monas.</em>
        </h2>
        <div class="uj-mission-state" key={phase}>
          {phase === "start" ? (
            <>
              <p>
                Pernah melihat bentuk emas di ujung tugu? Coba satu misi
                pengamatan singkat sebelum mulai bermain.
              </p>
              <button
                class="uj-btn"
                data-focus
                onClick={() => setPhase("question")}
              >
                <Icon name="compass" /> Periksa Monas
              </button>
            </>
          ) : phase === "question" ? (
            <>
              <h3 data-focus tabIndex={-1}>
                Bentuk apa yang kamu lihat di puncaknya?
              </h3>
              <p>
                Perhatikan siluet emas yang menjulang di atas pelataran pandang.
              </p>
              <div class="uj-choices">
                {["Lidah api", "Daun palma", "Sayap burung"].map((a, i) => (
                  <button
                    key={a}
                    onClick={() => {
                      setCorrect(i === 0);
                      setPhase("answer");
                    }}
                  >
                    {a}
                    <Icon name="arrow" />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <h3 data-focus tabIndex={-1}>
                {correct
                  ? "Tepat, itu lidah api!"
                  : "Coba lihat lagi. Itu lidah api."}
              </h3>
              <p>
                Nyala di puncak Monas melambangkan semangat perjuangan rakyat
                Indonesia meraih kemerdekaan.
              </p>
              <button class="uj-btn" onClick={() => setPhase("start")}>
                Ulangi misi <Icon name="back" />
              </button>
            </>
          )}
        </div>
        <div class="uj-mission-foot">
          <small>Contoh misi · tanpa progres permainan</small>
          <a href="#jalur">
            {phase === "answer" ? "Lanjutkan" : "Lewati misi"}{" "}
            <Icon name="arrow" />
          </a>
        </div>
      </div>
    </section>
  );
}
const paths = [
  {
    id: "hide-and-seek",
    name: "Hide & Seek",
    copy: "Satu tim bersembunyi di jaringan transit. Tim lain membaca petunjuk, menyusun strategi, dan memilih stasiun berikutnya.",
  },
  {
    id: "claim-the-city",
    name: "Claim the City",
    copy: "Susuri landmark, temukan cerita setempat, dan selesaikan misi. Pilih wilayah yang ingin diperjuangkan bersama timmu.",
  },
] as const;
export function Crossroads({
  art,
  actions,
}: {
  art: Artwork;
  actions: ProductActions;
}) {
  const [format, setFormat] = useState<RulebookFormat>("hide-and-seek");
  const selected = paths.find((p) => p.id === format)!;
  const editions = actions.editions?.filter((e) => e.format === format);
  return (
    <section
      id="jalur"
      tabIndex={-1}
      class="uj-crossroads uj-block"
      aria-labelledby="uj-path-title"
    >
      <Lead n="04" text="Pilih petualangan" />
      <h2 id="uj-path-title">
        Satu kota. <em>Banyak petualangan.</em>
      </h2>
      <div class="uj-cross-layout">
        <div>
          <div class="uj-paths" aria-label="Pilih format">
            {paths.map((p, i) => (
              <button
                aria-pressed={format === p.id}
                key={p.id}
                onClick={() => setFormat(p.id)}
              >
                <small>0{i + 1}</small>
                {p.name}
                <Icon name="northeast" />
              </button>
            ))}
          </div>
          <div class="uj-path-detail" aria-live="polite">
            <p>{selected.copy}</p>
            {format === "claim-the-city" &&
              !editions?.some((e) => /Rediscover Blok M/i.test(e.title)) && (
                <p class="uj-fine">
                  Rediscover Blok M sedang dalam verifikasi lapangan.
                </p>
              )}
            {editions?.map((e) => (
              <a class="uj-text-link" key={e.href} href={e.href}>
                {e.title}
                <Icon name="northeast" />
              </a>
            ))}
            {!actions.catalogFailed && !editions && (
              <p class="uj-fine">Memuat edisi…</p>
            )}
            {actions.catalogFailed ? (
              <p class="uj-fine">
                Katalog belum dapat dimuat.{" "}
                <button onClick={actions.retryCatalog}>Coba lagi</button>
              </p>
            ) : (
              editions?.length === 0 && (
                <p class="uj-fine">
                  Belum ada edisi dalam katalog untuk format ini.
                </p>
              )
            )}
            <a class="uj-btn" href={"/catalog#catalog-" + format}>
              Lihat katalog <Icon name="arrow" />
            </a>
          </div>
        </div>
        <figure key={format} class={"uj-format-object " + format}>
          <svg
            class="uj-table-plan"
            viewBox="0 0 500 370"
            preserveAspectRatio="xMidYMid slice"
            aria-hidden="true"
          >
            <g fill="none" stroke="currentColor">
              <path
                d="M-40 230 130 138 420 380M60 385 285 223 533 53M-30 90l215 91L390-10M80-10l112 127L505 255M85 360l128-108L403 107l124-65"
                stroke-width="5"
              />
              <path d="m-20 176 209-76 80-120M221 370l113-135 179-137M20 63l99 62-68 48-95-49M234 310l62-55 88 45-56 62zM319 48l-82 88 78 35 97-93z" />
            </g>
          </svg>
          <Picture
            src={format === "hide-and-seek" ? art.train : art.landmarkModel}
            alt={
              format === "hide-and-seek"
                ? "Miniatur kereta dan viaduk."
                : "Miniatur Monas dan pelatarannya."
            }
          />
          <figcaption>
            {format === "hide-and-seek" ? "Jalur transit" : "Jalur landmark"}
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
