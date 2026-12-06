import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { landingArt } from "./art";
import { Icon, Picture } from "./shared";

const answers = [
  { label: "Bunga", correct: false },
  { label: "Lidah api", correct: true },
  { label: "Bintang", correct: false },
];
const observation = "Bentuk emasnya meliuk lalu meruncing ke atas.";

function SampleMission() {
  const [phase, setPhase] = useState<"brief" | "question" | "solved">("brief");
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
    <section id="misi" class="uj-mission" tabIndex={-1} aria-labelledby="uj-mission-title">
      <figure class="uj-mission-art">
        <Picture
          src={landingArt.monument}
          alt={observation}
          eager
          fallback={observation}
        />
        <figcaption><Icon name="pin" /> Monumen Nasional, Jakarta</figcaption>
      </figure>
      <div class="uj-mission-body">
        <p class="uj-kicker"><Icon name="compass" /> Misi contoh</p>
        {phase === "brief" && (
          <>
            <h2 id="uj-mission-title">Puncak Monas</h2>
            <p>Ada satu detail emas di ujung tugu. Bisa kamu kenali?</p>
            <div class="uj-mission-actions">
              <button ref={start} class="uj-btn" type="button" onClick={() => setPhase("question")}>
                Buka petunjuk <Icon name="arrow" />
              </button>
              <a class="uj-text-link" href="/catalog" data-testid="landing-choose-game">
                Lihat edisi <Icon name="northeast" />
              </a>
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
    </section>
  );
}

export function Opening() {
  return (
    <section id="pembuka" class="uj-opening uj-container" tabIndex={-1} aria-labelledby="uj-hero-title">
      <div class="uj-opening-copy">
        <p class="uj-kicker">Game jelajah kota</p>
        <h1 id="uj-hero-title" tabIndex={-1}>
          Kota ini punya <em>petunjuk.</em>
        </h1>
        <p>Jelajahi kota bareng teman, pecahkan petunjuk, dan temukan cerita di balik tempat yang kamu kenal.</p>
      </div>
      <SampleMission />
    </section>
  );
}
