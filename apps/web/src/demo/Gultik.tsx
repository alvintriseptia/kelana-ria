import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { StopProps } from "./Journey";

const sample = () => 80 + Math.floor(Math.random() * 9) * 5;
const maximum = 180;
function Bowl({ grams, pouring }: { grams: number; pouring: boolean }) {
  const y = 178 - grams * 0.65;
  return (
    <svg
      viewBox="0 0 360 230"
      class="portion"
      role="img"
      aria-label="Tinggi isi mangkuk simulasi"
    >
      <defs>
        <clipPath id="bowl">
          <path d="M48 59H312Q303 181 180 181T48 59" />
        </clipPath>
        <linearGradient id="curry" x2="0" y2="1">
          <stop stop-color="#ffc042" />
          <stop offset="1" stop-color="#d44d1e" />
        </linearGradient>
      </defs>
      <rect width="360" height="230" fill="#173452" />
      {Array.from({ length: 13 }, (_, i) => (
        <g key={i} transform={`translate(${i * 29} ${50 + ((i * 17) % 40)})`}>
          <rect width="25" height="110" fill={i % 2 ? "#35516b" : "#263f5a"} />
          <path
            d="M4 8h5m6 0h5M4 18h5m6 0h5M4 28h5m6 0h5"
            stroke="#f6ae56"
            stroke-width="5"
          />
        </g>
      ))}
      {[21, 339].map((x) => (
        <g key={x}>
          <path d={`M${x} 0v51`} stroke="#122b48" stroke-width="4" />
          <circle cx={x} cy="56" r="20" fill="#ffc352" opacity=".15" />
          <circle cx={x} cy="56" r="8" fill="#ffe794" />
          <circle cx={x} cy="56" r="4" fill="#fffbe8" />
        </g>
      ))}
      <path d="M0 0H360V24H0" fill="#fae6b0" />
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          d={`M${40 * i} 0h40v23q-20 23-40 0Z`}
          fill={i % 2 ? "#fae6b0" : "#df5334"}
        />
      ))}
      <rect y="151" width="360" height="79" fill="#ca7950" />
      <path
        d="M0 177h360M0 211h360M52 151L24 230M305 151l26 79"
        stroke="#ab573d"
        stroke-width="3"
      />
      <ellipse cx="180" cy="193" rx="134" ry="17" fill="#73352f" />
      <rect
        x="132"
        y="155"
        width="96"
        height="37"
        rx="10"
        fill="#e5dabd"
        stroke="#122b48"
        stroke-width="5"
      />
      <g clip-path="url(#bowl)">
        <rect width="360" height="190" fill="#fff6dc" />
        <rect y={y} width="360" height="130" fill="url(#curry)" />
        {grams > 0 && (
          <g transform={`translate(0 ${y})`}>
            <path d="M38 1H329" stroke="#ffdf75" stroke-width="7" />
            {[80, 115, 156, 198, 238, 277].map((x, i) => (
              <rect
                key={x}
                x={x}
                y={i % 2 ? 6 : 13}
                width="19"
                height="11"
                rx="4"
                fill={i % 3 ? "#943e26" : "#32704a"}
                transform={`rotate(${i % 2 ? 18 : -20} ${x} 12)`}
              />
            ))}
          </g>
        )}
        <path
          d="M51 63Q61 170 180 180"
          fill="none"
          stroke="#091b38"
          stroke-opacity=".1"
          stroke-width="37"
        />
      </g>
      <path
        d="M48 59H312Q303 181 180 181T48 59"
        stroke="#122b48"
        stroke-width="5"
        fill="none"
      />
      <path
        d="M42 58H318"
        stroke="#ffe8b0"
        stroke-width="9"
        stroke-linecap="round"
      />
      {pouring && (
        <path
          d={`M180 0V${y + 3}`}
          stroke="#ffb036"
          stroke-width="13"
          stroke-linecap="round"
        />
      )}
    </svg>
  );
}
type Step = "intro" | "a" | "handoff" | "b" | "result";
export function Gultik({ exit, complete }: StopProps) {
  const [step, go] = useState<Step>("intro"),
    [goal, target] = useState(sample),
    [a, first] = useState(0),
    [b, second] = useState(0);
  const [amount, fill] = useState(0),
    [active, pour] = useState(false),
    [slow, pace] = useState(false);
  const start = useRef(0),
    heading = useRef<HTMLHeadingElement>(null);
  const read = () =>
    Math.min(
      maximum,
      Math.round((performance.now() - start.current) / (slow ? 60 : 30)),
    );
  const total = a + b;
  const close = (g: number) => Math.abs(g - goal) * 4 <= goal;
  const goodTotal = Math.abs(total - 2 * goal) * 5 <= goal;
  const win = goodTotal && close(a) && close(b);
  function stop(g: number) {
    pour(false);
    fill(0);
    if (step === "a") {
      first(g);
      go("handoff");
    } else {
      second(g);
      go("result");
    }
  }
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  useLayoutEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const g = read();
      if (g >= maximum) stop(maximum);
      else fill(g);
    }, 32);
    return () => clearInterval(timer);
  }, [active]);
  function leave() {
    if (step === "result" && complete)
      return complete({ kind: "bowl", win, a, b, goal });
    if (
      step === "intro" ||
      step === "result" ||
      confirm("Keluar dan ulangi misi ini nanti?")
    )
      exit();
  }
  return (
    <main class="lt trip gulai">
      <div class="lt-head">
        <strong>Kelana Ria</strong>
        <button onClick={leave}>Keluar ×</button>
      </div>
      <section>
        <div class="lt-line">
          <b>Gultik · Bulungan</b>
          <b>Simulasi</b>
        </div>
        <h1 tabIndex={-1} ref={heading}>
          {step === "intro"
            ? "Seporsi menurut siapa?"
            : step === "a"
              ? "A, tiru porsinya"
              : step === "handoff"
                ? "Oper ke pemain B"
                : step === "b"
                  ? "B, seimbangkan!"
                  : win
                    ? "Pas berdua!"
                    : "Takaran meleset"}
        </h1>
        {step === "intro" && (
          <>
            <Bowl grams={goal} pouring={false} />
            <p>
              <b>Ingat tinggi kuah contoh.</b> A dan B sama-sama lihat dulu.
              Masing-masing punya satu kali tuang. Ketuk untuk mulai, lalu ketuk
              lagi untuk berhenti.
            </p>
            <p>
              Usahakan jumlahnya pas dua porsi. Batas selisih total 10%, tiap
              porsi 25%. Angka baru terbuka di akhir.
            </p>
            <button class="cta" onClick={() => go("a")}>
              Sudah ingat · Giliran A
            </button>
            <button
              class="lt-link"
              aria-pressed={slow}
              onClick={() => pace(!slow)}
            >
              Aliran {slow ? "pelan" : "normal"} · Ubah ke{" "}
              {slow ? "normal" : "pelan"}
            </button>
          </>
        )}
        {(step === "a" || step === "b") && (
          <>
            <Bowl grams={amount} pouring={active} />
            <p>
              {step === "a"
                ? "B, jangan lihat layar saat A menuang."
                : "Porsi A " +
                  (a > goal
                    ? "berlebih. Tuang kurang dari contoh."
                    : a < goal
                      ? "kurang. Tambahkan sedikit."
                      : "pas. Tiru contoh awal.")}
            </p>
            <button
              class="cta"
              onClick={() => {
                if (active) stop(read());
                else {
                  start.current = performance.now();
                  pour(true);
                }
              }}
            >
              {active ? "Stop · Kunci porsi" : "Mulai tuang"}
            </button>
          </>
        )}
        {step === "handoff" && (
          <>
            <p>
              Porsi A sudah terkunci. Serahkan layar tanpa memberi tahu
              takaranmu.
            </p>
            <button class="cta" onClick={() => go("b")}>
              Aku B · Buka petunjuk
            </button>
          </>
        )}
        {step === "result" && (
          <>
            <p>
              Contoh satu porsi <b>{goal} g</b> · Total kalian <b>{total} g</b>
            </p>
            {(
              [
                ["A", a],
                ["B", b],
                ["Total", total],
              ] as const
            ).map(([name, g]) => (
              <div class="weigh" key={name}>
                <b>
                  {name} · {g} g
                </b>
                <span>
                  {name === "Total"
                    ? goodTotal
                      ? "Sesuai"
                      : "Di luar batas"
                    : close(g)
                      ? "Sesuai"
                      : "Di luar batas"}
                </span>
              </div>
            ))}
            <p>
              Target total {2 * goal} g. Rentang aman {Math.round(goal * 1.8)}–
              {Math.round(goal * 2.2)} g. Tiap pemain perlu{" "}
              {Math.ceil(goal * 0.75)}–{Math.floor(goal * 1.25)} g.
            </p>
            <aside>
              <b>Gulai di tikungan Bulungan</b>
              <p>
                Nama gultik berasal dari gulai tikungan. Di sekitar Bulungan,
                pikulan, panci dan tumpukan piring jadi ciri lapaknya. Kalau
                harus mengulang takaran puluhan kali, apa yang bakal kalian
                jadikan patokan?
              </p>
            </aside>
            {complete ? (
              <button class="cta" onClick={leave}>
                Lihat hasil perjalanan →
              </button>
            ) : (
              <button
                class="cta"
                onClick={() => {
                  target(sample());
                  go("intro");
                }}
              >
                Tukar peran · Ulangi
              </button>
            )}
          </>
        )}
      </section>
      <small>
        Takaran rekaan untuk latihan. Tiap pedagang punya porsi sendiri.
      </small>
    </main>
  );
}
