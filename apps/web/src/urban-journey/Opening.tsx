import { Icon, Picture, type Artwork, type EditionLink } from "./shared";

export function Opening({ art, editions }: { art: Artwork; editions?: EditionLink[] }) {
  const covers = [
    { title: "Jakarta Edition", image: art.jakartaPrint, copy: "Susuri Jakarta lewat jalur transit. Detail yang terlihat di jalan atau dari jendela bisa jadi petunjuk berikutnya." },
    { title: "Rediscover Blok M", image: art.blokMPrint, copy: "Susuri Blok M bersama tim. Ikuti misi pengamatan dan temukan cerita di balik bangunan dan ruang publik yang sering kalian lewati." },
  ];
  return (
    <section id="pembuka" tabIndex={-1} class="uj-opening uj-festival" aria-labelledby="uj-hero-title">
      <div class="festival-poster">
        <div class="festival-type">
          <h1 id="uj-hero-title" tabIndex={-1}>Lihat kota<br />{" "}lebih dekat<span>.</span></h1>
          <p>Ikuti petunjuk bareng teman dan temukan cerita di balik tempat yang biasa kalian lewati.</p>
          <div class="uj-hero-buttons">
            <a class="uj-btn" href="/catalog" data-testid="landing-choose-game">Pilih edisi <Icon name="northeast" /></a>
          </div>
        </div>
        <Picture className="festival-friends" src={art.friends} mobile={art.friendsMobile} eager
          alt="Dua teman di halte mengangkat foto petunjuk untuk mencocokkannya dengan bangunan di sekitar." />
      </div>
      <div class="festival-editions">
        {covers.map(cover => {
          const published = editions?.find(e => e.title.toLowerCase() === cover.title.toLowerCase());
          return (
            <details name="festival-editions" key={cover.title}>
              <summary>
                <Picture src={cover.image} />
                <strong>{cover.title}</strong><Icon name="plus" />
              </summary>
              <div class="festival-edition-copy">
                <p>{cover.copy}</p>
                <a href={published?.href ?? "#jalur"}>
                  {published ? "Lihat edisi di katalog" : "Jelajahi edisi"} <Icon name="arrow" />
                </a>
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
