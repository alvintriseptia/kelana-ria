import { Icon, Picture, type Artwork } from "./shared";
import "./opening.css";

export function Opening({ art }: { art: Artwork }) {
  return (
    <section
      id="pembuka"
      tabIndex={-1}
      class="uj-opening uj-poster"
      aria-labelledby="uj-hero-title"
    >
      <Picture eager src={art.opening} mobile={art.openingMobile} />
      <div
        class="uj-miniature-exposure"
        aria-hidden="true"
        data-model={art.diorama}
        data-mobile-model={art.dioramaMobile}
      />
      <div class="uj-hero-shade" />

      <div class="uj-poster-map">
        <svg
          viewBox="0 0 680 520"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            class="uj-poster-path-shadow"
            d="M680 443H565L458 335H330L263 264H119L48 347H0"
          />
          <path
            class="uj-poster-path"
            d="M680 443H565L458 335H330L263 264H119L48 347H0"
          />
          <g class="uj-poster-waypoints">
            <circle cx="565" cy="443" r="8" />
            <circle cx="119" cy="264" r="8" />
            <circle cx="458" cy="335" r="11" />
          </g>
          <g class="uj-poster-orbit" fill="none">
            <ellipse cx="458" cy="335" rx="42" ry="35" />
            <ellipse cx="458" cy="335" rx="58" ry="48" />
          </g>
        </svg>
        <a
          class="uj-poster-place"
          href="#dunia"
          aria-label="Lihat Monas di peta Jakarta"
        >
          <Icon name="pin" />{" "}
          <span>
            Monas <small>Jakarta Pusat</small>
          </span>
          <Icon name="northeast" />
        </a>
        <div class="uj-poster-compass" aria-hidden="true">
          <svg viewBox="0 0 72 72">
            <circle cx="36" cy="36" r="28" />
            <path d="M36 4v12m0 40v12M4 36h12m40 0h12M25 47l6-16 16-6-6 16z" />
          </svg>
        </div>
      </div>

      <div class="uj-hero-copy">
        <p class="uj-poster-kicker">
          <span aria-hidden="true" /> Petualangan di Jakarta
        </p>
        <h1 id="uj-hero-title">
          Kota ini punya cerita.{" "}
          <em>
            <span>Kamu yang</span>
            <span>memainkannya.</span>
          </em>
        </h1>
        <p>
          Jelajahi kota nyata lewat petualangan yang riang, seru, dan penuh
          cerita.
        </p>
        <div class="uj-hero-buttons">
          <a class="uj-btn uj-ticket" href="/catalog">
            Mulai Jelajah{" "}
            <span>
              <Icon name="arrow" />
            </span>
          </a>
          <a class="uj-ghost" href="#misi">
            <Icon name="play" /> Lihat Cara Bermain
          </a>
        </div>
      </div>

      <div class="uj-hero-foot">
        <a href="#dunia">
          <span>
            <Icon name="down" />
          </span>{" "}
          Ikuti jejak kota
        </a>
      </div>
    </section>
  );
}
