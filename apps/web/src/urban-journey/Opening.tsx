import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { landingArt } from "./art";
import { Icon, Picture } from "./shared";

const answers = [
  { label: "Bunga", correct: false },
  { label: "Lidah api", correct: true },
  { label: "Bintang", correct: false },
];
const observation = "Bentuk emasnya meliuk lalu meruncing ke atas.";

function Trail() {
  return (
    <svg class="uj-trail" viewBox="0 0 1000 500" aria-hidden="true">
      <path d="M226 510C208 450 388 476 413 413C440 344 336 403 419 414C515 427 551 367 501 298" />
      <g transform="translate(501 298)">
        <ellipse rx="12" ry="4" fill="#103932" opacity=".45" />
        <path fill="#ff542f" stroke="#fffdf2" stroke-width="2.5" d="M0 -1C-3 -1 -19 -22 -19 -32A19 19 0 0 1 19 -32C19 -22 3 -1 0 -1Z" />
        <circle cy="-32" r="7" fill="#fffdf2" />
      </g>
    </svg>
  );
}

function Title() {
  return (
    <h1 id="uj-hero-title" tabIndex={-1}>
      Kota ini punya <em>petunjuk.
        <svg class="uj-brush" viewBox="0 0 410 32" aria-hidden="true">
          <path d="M4 23Q149 -9 367 9L349 10Q395 13 407 20L389 19L404 24Q228 9 41 30L57 26L13 30L26 26Z" />
        </svg>
        <svg class="uj-rays" viewBox="0 0 67 61" aria-hidden="true">
          <path d="M4 30Q8 -1 16 1T9 32Q5 36 4 30M23 36Q46 6 53 14T26 42Q20 44 23 36M33 53Q67 42 65 53T34 59Q29 57 33 53" />
        </svg>
      </em>
    </h1>
  );
}

export type MissionPhase = "brief" | "question" | "solved";

export function Opening({ phase, setPhase }: {
  phase: MissionPhase;
  setPhase: (phase: MissionPhase) => void;
}) {
  const [incorrect, setIncorrect] = useState<string[]>([]);
  const [feedback, setFeedback] = useState("");
  const start = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(phase);

  useLayoutEffect(() => {
    if (previous.current === phase) return;
    previous.current = phase;
    (phase === "brief" ? start.current : heading.current)?.focus();
  }, [phase]);

  function replay() {
    setIncorrect([]);
    setFeedback("");
    setPhase("brief");
  }

  return (
    <section id="pembuka" class="uj-opening" tabIndex={-1} aria-labelledby="uj-hero-title">
      <div
        id="misi"
        class="uj-mission"
        tabIndex={-1}
        data-phase={phase}
        role="region"
        aria-labelledby={phase === "brief" ? "uj-hero-title" : "uj-mission-title"}
      >
        <div class="uj-scene">
          <Picture
            src={landingArt.panorama}
            mobile={landingArt.panoramaMobile}
            alt={`Dua teman memandang Monumen Nasional di Jakarta. ${observation}`}
            eager
            fallback={observation}
          />
          <Trail />
        </div>
        <div class="uj-container">
          <div class="uj-mission-body">
            <Title />
            {phase === "brief" && (
              <>
                <p>Jelajahi kota bareng teman, pecahkan petunjuk, dan temukan cerita di balik tempat yang kamu kenal.</p>
                <div class="uj-mission-actions">
                  <a class="uj-btn" href="/catalog?format=claim-the-city&amp;rush=1" target="_self" data-testid="landing-play">
                    Mulai main <Icon name="arrow" />
                  </a>
                  <button ref={start} class="uj-btn uj-try" type="button" onClick={() => setPhase("question")}>
                    <Icon name="search" /> Buka petunjuk
                  </button>
                </div>
              </>
            )}
            {phase === "question" && (
              <>
                <h2 id="uj-mission-title" ref={heading} tabIndex={-1}>
                  Apa bentuk emas di puncak Monas?
                </h2>
                <div class="uj-answers" role="group" aria-labelledby="uj-mission-title">
                  {answers.map(({ label, correct }) => (
                    <button
                      key={label}
                      type="button"
                      data-incorrect={incorrect.includes(label) || undefined}
                      onClick={() => {
                        if (correct) {
                          setPhase("solved");
                        } else {
                          if (!incorrect.includes(label)) setIncorrect([...incorrect, label]);
                          setFeedback(`Jawabannya bukan ${label.toLowerCase()}. Perhatikan ujungnya yang meliuk, lalu coba lagi.`);
                        }
                      }}
                    >
                      {label}
                      {incorrect.includes(label) && <span aria-hidden="true">×</span>}
                    </button>
                  ))}
                </div>
                <p class="uj-answer-hint" role="status">{feedback}</p>
                <button class="uj-text-link" type="button" onClick={replay}>Tutup petunjuk</button>
              </>
            )}
            {phase === "solved" && (
              <>
                <h2 id="uj-mission-title" ref={heading} tabIndex={-1}>
                  Tepat, lidah api!
                </h2>
                <p>Nyala emas itu melambangkan semangat perjuangan rakyat Indonesia.</p>
                <div class="uj-mission-actions">
                  <a class="uj-btn" href="#jalur">Pilih edisi <Icon name="arrow" /></a>
                  <button class="uj-text-link" type="button" onClick={replay}>Ulangi petunjuk</button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
