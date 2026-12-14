import { memo } from "preact/compat";
import type { missions } from "./missions";
import { letters } from "./missions";

type Props = {
  mission: (typeof missions)[number];
  pick: number;
  target: number;
  result: boolean;
  editing: boolean;
  friend: boolean;
  setPick: (value: number) => void;
};

// Keep the illustration mounted while the countdown or clue editor updates.
export const Scene = memo(function Scene({ mission, pick, target, result, editing, friend, setPick }: Props) {
  return (
    <section class="stage">
      <div class="line">
        <span class="bar">{mission.name}</span>
        <span class="tag">
          {friend ? "Misi buatan teman" : result && pick === target ? "Dikuasai Hijau" : mission.owner}
        </span>
      </div>
      <div class="scene">
        {/* Only fixed SVG geometry from illustrations.ts goes into this element. */}
        <svg
          role="img"
          aria-label={mission.description}
          viewBox="0 0 900 630"
          dangerouslySetInnerHTML={{ __html: mission.art }}
        />
        {mission.coords.map(([x, y], i) => (
          <button
            key={i}
            style={{ left: x / 9 + "%", top: y / 6.3 + "%" }}
            aria-label={"Titik " + letters[i]}
            aria-pressed={pick === i}
            disabled={result}
            onClick={() => setPick(i)}
            class={"pin " + (result ? (target === i ? "right" : pick === i ? "wrong" : "") : "")}
          >
            <span>{letters[i]}</span>
          </button>
        ))}
      </div>
      <small>
        {result
          ? "✓ Jawaban " + letters[target] + (pick >= 0 ? " · Pilihanmu " + letters[pick] : " · Belum dikirim")
          : editing
            ? "Pilih satu titik rahasia untuk ditebak."
            : mission.instruction}
      </small>
    </section>
  );
});
