import { Icon } from "./shared";
import { TransitPoster } from "./TransitPoster";
import "./opening.css";

export function Opening() {
  return (
    <section
      id="pembuka"
      tabIndex={-1}
      class="uj-opening uj-poster"
      aria-labelledby="uj-hero-title"
    >
      <div class="uj-poster-print">
        <h1 id="uj-hero-title">
          Kota ini
          <br />
          punya cerita.
          <br />
          <em>Kamu</em> yang
          <br />
          memainkannya.
        </h1>
        <TransitPoster />
      </div>
      <div class="uj-poster-band">
        <p>
          Jelajahi kota nyata lewat petualangan yang riang, seru, dan penuh
          cerita.
        </p>
        <div class="uj-hero-buttons">
          <a class="uj-btn" href="/catalog">
            Mulai Jelajah <Icon name="arrow" />
          </a>
          <a class="uj-ghost" href="#misi">
            <Icon name="play" /> Lihat Cara Bermain
          </a>
        </div>
        <a class="uj-next-stop" href="#dunia">
          Jelajahi peta Jakarta <Icon name="down" />
        </a>
      </div>
    </section>
  );
}
