import { Icon, Picture, type Artwork, type EditionLink } from "./shared";

export function Opening({ art, editions }: { art: Artwork; editions?: EditionLink[] }) {
  const covers = [
    { title: "Jakarta Edition", image: art.jakartaPrint, copy: "Lihat Jakarta dari dekat. Di antara perjalanan dan perpindahan, detail kota bisa jadi petunjuk berikutnya." },
    { title: "Rediscover Blok M", image: art.blokMPrint, copy: "Jelajahi Blok M bersama tim. Amati landmark dari dekat, pecahkan misinya, lalu tentukan tempat mana yang ingin kalian kuasai." },
  ];
  return (
    <section id="pembuka" tabIndex={-1} class="uj-opening uj-festival" aria-labelledby="uj-hero-title">
      <div class="festival-poster">
        <div class="festival-type">
          <h1 id="uj-hero-title" tabIndex={-1}>Main ke<br />{" "}luar, yuk<span>.</span></h1>
          <p>Jelajahi kota dan pecahkan petunjuk bareng teman.</p>
          <div class="uj-hero-buttons">
            <a class="uj-btn" href="/catalog" data-testid="landing-choose-game">Lihat permainan <Icon name="northeast" /></a>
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
                  {published ? "Lihat edisi di katalog" : "Lihat pilihan permainan"} <Icon name="arrow" />
                </a>
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
