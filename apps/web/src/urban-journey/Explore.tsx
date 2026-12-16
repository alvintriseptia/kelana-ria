import { useRef, useState } from "preact/hooks";
import type { RulebookFormat } from "@kelana-ria/contracts";
import { landingArt } from "./art";
import { Icon, Picture, type ProductActions } from "./shared";

const places = [
  {
    name: "Kota Tua",
    story: "Di balik deretan jendela di sekeliling lapangan, setiap fasad punya jejak masa lalu. Detail mana yang pertama kali kamu lihat?",
  },
  {
    name: "Monas",
    story: "Coba ikuti garis tugu sampai ke detail emas di puncaknya. Sesuatu yang sering dilewati bisa menyimpan sebuah cerita.",
  },
  {
    name: "Jalur transit",
    story: "Dari jendela kereta, satu deret atap berganti dengan deret berikutnya. Bayangkan petunjuk yang cuma bisa kamu temukan di perjalanan.",
  },
];

const cityRoute = "M210 332 C410 398 340 205 510 187 S575 374 755 350";

export function World() {
  const [selected, select] = useState(1);
  const detail = useRef<HTMLDivElement>(null);
  return (
    <section id="dunia" class="uj-world" tabIndex={-1} aria-labelledby="uj-world-title">
      <div class="uj-container">
        <div class="uj-world-heading">
          <h2 id="uj-world-title">Kota yang sama.<br /><em>Petualangan baru.</em></h2>
          <p>Pilih sebuah penanda untuk melihat Jakarta dari sudut yang berbeda.</p>
        </div>
        <div class="uj-world-model">
          <Picture
            src={landingArt.city}
            mobile={landingArt.cityMobile}
            alt="Ilustrasi Jakarta dengan Kota Tua, Monas, dan jalur kereta."
          />
          <svg
            class="uj-model-route"
            viewBox="0 0 1000 420"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d={cityRoute} class="uj-route-guide" />
            <path d={cityRoute} pathLength="1" class="uj-route-trace" />
          </svg>
          {places.map(({ name }, index) => (
            <button
              key={name}
              class={`uj-pin uj-pin-${index}`}
              type="button"
              aria-pressed={selected === index}
              onClick={() => {
                select(index);
                requestAnimationFrame(() => detail.current?.scrollIntoView({ block: "nearest" }));
              }}
            >
              <span><Icon name="pin" />{name}</span>
            </button>
          ))}
        </div>
        <div ref={detail} class="uj-place-detail" aria-live="polite" aria-atomic="true">
          <Icon name="pin" />
          <h3>{places[selected].name}</h3>
          <p>{places[selected].story}</p>
        </div>
      </div>
    </section>
  );
}

const formats = [
  {
    id: "hide-and-seek",
    name: "Hide & Seek",
    copy: "Satu orang bersembunyi, satu lagi menyusuri kota dan mencari lewat petunjuk. Setelah ketemu, tukar peran.",
    artwork: landingArt.seek,
    mobile: landingArt.seekMobile,
  },
  {
    id: "claim-the-city",
    name: "Claim the City",
    copy: "Susuri landmark bersama tim, pecahkan misi pengamatan, dan ungkap cerita di balik setiap tempat.",
    artwork: landingArt.claim,
    mobile: landingArt.claimMobile,
  },
] as const;

export function Crossroads({ actions }: { actions: ProductActions }) {
  const [format, setFormat] = useState<RulebookFormat>("hide-and-seek");
  const selected = formats.find(({ id }) => id === format)!;
  const editions = actions.editions?.filter((edition) => edition.format === format);
  return (
    <section id="jalur" class="uj-crossroads" tabIndex={-1} aria-labelledby="uj-path-title">
      <div class="uj-container">
        <div class="uj-path-heading">
          <h2 id="uj-path-title">Mau main yang mana?</h2>
          <p>Pilih cara bermain, lalu buka edisi yang ingin kamu coba.</p>
        </div>
        <div class="uj-paths" role="group" aria-label="Pilih format permainan">
          {formats.map(({ id, name, artwork, mobile }) => (
            <button
              key={id}
              type="button"
              aria-pressed={format === id}
              aria-controls="uj-format-detail"
              onClick={() => setFormat(id)}
            >
              <Picture className="uj-format-art" src={artwork} mobile={mobile} />
              <span class="uj-format-name">{name}</span>
              {format === id && <span class="uj-selected"><Icon name="check" /></span>}
            </button>
          ))}
        </div>
        <div id="uj-format-detail" class="uj-path-detail">
          <div aria-live="polite" aria-atomic="true">
            <p>{selected.copy}</p>
            {!actions.catalogFailed && !editions && <p class="uj-fine">Memuat edisi…</p>}
            {!actions.catalogFailed && editions?.length === 0 && (
              <p class="uj-fine">Belum ada edisi dalam katalog untuk format ini.</p>
            )}
            {format === "claim-the-city" && editions && !editions.some((edition) => /Rediscover Blok M/i.test(edition.title)) && (
              <p class="uj-fine">Rediscover Blok M sedang dalam verifikasi lapangan.</p>
            )}
          </div>
          <div>
            {actions.catalogFailed && (
              <div class="uj-catalog-retry">
                <p role="status">Katalog belum dapat dimuat.</p>
                <button type="button" class="uj-text-link" onClick={actions.retryCatalog}>Coba lagi</button>
              </div>
            )}
            {!!editions?.length && (
              <ul class="uj-edition-links">
                {editions.map((edition) => (
                  <li key={edition.href}>
                    <a href={edition.href}>{edition.title} <Icon name="northeast" /></a>
                  </li>
                ))}
              </ul>
            )}
            <a class="uj-text-link" href="/catalog" data-testid="landing-choose-game">Lihat semua edisi <Icon name="northeast" /></a>
          </div>
        </div>
      </div>
    </section>
  );
}
