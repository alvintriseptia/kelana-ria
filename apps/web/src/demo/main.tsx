import { Partner, fresh } from "./Partner";
import { Journey, type Result } from "./Journey";
import { Gultik } from "./Gultik";
import { Soundtrack } from "./Soundtrack";
import { Tokyo } from "./Tokyo";
import { shops } from "./melawai";
import { render } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { createGameFeedback, gameFeedbackPreferences } from "../game-feedback";
import { missions, letters } from "./missions";
import { Scene } from "./Scene";
import "./demo.css";

const root = document.getElementById("demo")!;
const feedback = createGameFeedback(root, new AbortController().signal);
const duration = 60_000;
type Screen = "intro" | "play" | "result" | "edit" | "pass";

// This short, single-device scenario never creates or updates a real match.
function Demo() {
  const [draft, updateDraft] = useState(fresh);
  const [partner, showPartner] = useState(location.hash === "#mitra");
  const [results, record] = useState<Result[]>([]);
  const [trip, showTrip] = useState(
    location.hash === "#tour" || !location.hash,
  );
  const [gultik, showGultik] = useState(location.hash === "#gultik");
  function menu() {
    showTrip(false);
    showGultik(false);
    if (location.hash)
      history.replaceState(null, "", location.pathname + location.search);
  }
  const [tokyo, setTokyo] = useState(location.hash === "#melawai");
  const [music, setMusic] = useState(location.hash === "#soundtrack");
  const [screen, setScreen] = useState<Screen>("intro");
  const [route, setRoute] = useState(0);
  const [target, setTarget] = useState(0);
  const [pick, setPick] = useState(-1);
  const [hint, setHint] = useState(false);
  const [custom, setCustom] = useState<string | null>(null);
  const [timed, setTimed] = useState(true);
  const [seconds, setSeconds] = useState(60);
  const last = useRef(missions.map(() => -1));
  const deadline = useRef(0);
  const remaining = useRef<number | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const [pauseOnly, setPauseOnly] = useState(false);
  const mission = missions[route];
  const friend = custom !== null;
  const playing = screen === "play";
  const result = screen === "result";
  const won = result && pick === target;
  const editing = screen === "edit";
  const intro = screen === "intro";
  const sound = gameFeedbackPreferences.sound.value;
  const [clue, guide, explanation] = mission.clues[target];

  function home() {
    setCustom(null);
    setScreen("intro");
  }
  function start(index: number, fromFriend = false) {
    if (!fromFriend) {
      const choices = missions[index].coords
        .map((_, i) => i)
        .filter((i) => i !== last.current[index]);
      const next = choices[Math.floor(Math.random() * choices.length)];
      last.current[index] = next;
      setTarget(next);
      setCustom(null);
    }
    setRoute(index);
    setPick(-1);
    setHint(false);
    remaining.current = null;
    deadline.current = performance.now() + duration;
    setSeconds(60);
    setScreen("play");
  }
  function edit() {
    setPick(-1);
    setCustom("");
    setScreen("edit");
  }
  function expire() {
    setPick(-1);
    setScreen("result");
    feedback.play("warn");
  }
  function finish() {
    if (timed && performance.now() >= deadline.current) return expire();
    setScreen("result");
    feedback.play(pick === target ? "result" : "warn");
  }
  function showHelp(pause = false) {
    if (remaining.current !== null || help.current?.open) return;
    if (playing && timed) {
      remaining.current = deadline.current - performance.now();
      if (remaining.current <= 0) {
        remaining.current = null;
        return expire();
      }
    }
    setPauseOnly(pause);
    help.current?.showModal();
  }

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    root.querySelector<HTMLElement>("h1,h2")?.focus({ preventScroll: true });
  }, [screen]);

  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        help.current?.open ||
        event.target instanceof HTMLInputElement ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.repeat
      )
        return;
      if (playing && timed && event.key === "Escape") {
        event.preventDefault();
        showHelp(true);
      }
      const index = letters.indexOf(event.key.toUpperCase());
      if ((playing || editing) && index >= 0 && index < mission.coords.length)
        setPick(index);
    }
    function hide() {
      if (document.hidden && playing && timed) showHelp(true);
    }
    document.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [screen, route, timed]);

  useLayoutEffect(() => {
    let previous = 60;
    if (!playing || !timed) return;
    const timer = window.setInterval(() => {
      if (remaining.current !== null || help.current?.open) return;
      const left = Math.ceil((deadline.current - performance.now()) / 1000);
      if (left <= 0) return expire();
      if (left === previous) return;
      previous = left;
      if (left <= 5) feedback.play("notice");
      setSeconds(left);
    }, 150);
    return () => {
      window.clearInterval(timer);
    };
  }, [playing, timed]);

  useLayoutEffect(() => {
    const onHash = () => showPartner(location.hash === "#mitra");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (partner)
    return (
      <Partner
        draft={draft}
        update={updateDraft}
        exit={() => {
          if (draft.stage === "play" || draft.stage === "reveal")
            updateDraft({
              ...draft,
              stage: draft.stage === "play" ? "pass" : "pack",
            });
          showPartner(false);
          if (location.hash === "#mitra")
            history.replaceState(null, "", location.pathname + location.search);
        }}
      />
    );
  if (trip) return <Journey exit={menu} results={results} record={record} />;
  if (gultik) return <Gultik exit={menu} />;
  if (music)
    return (
      <Soundtrack
        exit={() => {
          setMusic(false);
          if (location.hash === "#soundtrack")
            history.replaceState(null, "", location.pathname + location.search);
        }}
      />
    );
  if (tokyo)
    return (
      <Tokyo
        exit={() => {
          setTokyo(false);
          if (location.hash === "#melawai")
            history.replaceState(null, "", location.pathname + location.search);
        }}
      />
    );
  return (
    <>
      <header>
        <div class="logo">
          <img src="/icons/icon-192.png" alt="" />
          Kelana Ria
        </div>
        <div class="score" aria-live="polite">
          {friend ? (
            <span class="green">Tantangan teman</span>
          ) : (
            <>
              <span class="green">
                Hijau · Kamu <b class="number">{won ? 5 : 4}</b>
              </span>
              vs
              <span class="yellow">
                <b class="number">{won ? mission.yellowAfterWin : 5}</b> Kuning
              </span>
            </>
          )}
        </div>
        <div class="options">
          <button
            class="opts"
            aria-label="Suara"
            data-game-preference=""
            aria-pressed={sound}
            onClick={() => feedback.setPreference("sound", !sound)}
          >
            <svg
              aria-hidden="true"
              height="19"
              width="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-linejoin="round"
              stroke-linecap="round"
              stroke-width="2"
            >
              <path d="M11 4L5 9H2v6h3l6 5Z" />
              <path
                d={sound ? "M15 8q4 4 0 8M18 4q8 8 0 16" : "M16 9l6 6m0-6l-6 6"}
              />
            </svg>
            <span>Suara {sound ? "aktif" : "mati"}</span>
          </button>
          {intro ? (
            <button class="opts" onClick={() => showHelp()}>
              Cara main
            </button>
          ) : (
            <button class="opts" onClick={home}>
              Awal
            </button>
          )}
        </div>
      </header>
      <main class={intro ? "hero" : "play"}>
        {intro ? (
          <>
            <section class="intro">
              <button class="route trip-entry" onClick={() => showTrip(true)}>
                <span>
                  <b>Sore di Blok M</b>
                  <small>3 lokasi · Main berdua</small>
                </span>
                <span class="go">→</span>
              </button>
              <button class="route st-entry" onClick={() => setMusic(true)}>
                <i aria-hidden="true" />
                <span>
                  <b>Buku ini punya soundtrack?</b>
                  <small>Berburu album · 2 pemain</small>
                </span>
                <span class="go">→</span>
              </button>
              <button class="route lt-entry" onClick={() => setTokyo(true)}>
                <img src={shops[0].src} alt="" />
                <span>
                  <b>Lost in Little Tokyo</b>
                  <small>Gambar dan tebak · 2 pemain</small>
                </span>
                <span class="go">→</span>
              </button>
              <button
                class="route gultik-entry"
                onClick={() => showGultik(true)}
              >
                <span>
                  <b>Seporsi menurut siapa?</b>
                  <small>Gultik Bulungan · 2 pemain</small>
                </span>
                <span class="go">→</span>
              </button>
              <div class="eyebrow">
                Claim the City &nbsp; / &nbsp; Babak penentuan
              </div>
              <h1 tabIndex={-1}>
                Tertinggal
                <br /> <em>4–5.</em>
              </h1>
              <p>
                Kamu kapten Tim Hijau. Pilih satu lokasi dan pecahkan petunjuk
                terakhir
                {timed ? " dalam 60 detik" : ""}.
              </p>
              {missions.map((item, i) => (
                <button key={item.name} class="route" onClick={() => start(i)}>
                  <img alt="" src={item.image} />
                  <span>
                    <b>{item.name}</b>
                    <small>{item.objective}</small>
                  </span>
                  <span class="go">→</span>
                </button>
              ))}
              <button class="link speed" onClick={() => setTimed(!timed)}>
                <svg
                  aria-hidden="true"
                  height="18"
                  width="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <circle cx="12" cy="13" r="9" />
                  <path d="M9 1h6M12 7v6l4 2" />
                </svg>
                {timed ? "Main tanpa batas waktu" : "Pakai waktu 60 detik"}
              </button>
            </section>
            <div
              class="visual"
              role="img"
              aria-label="Tiga teman menjelajahi Jakarta dengan peta"
            >
              <span class="sticker">Rediscover Blok M</span>
            </div>
          </>
        ) : screen === "pass" ? (
          <section class="curtain">
            <img src="/icons/icon-192.png" alt="" />
            <h2 tabIndex={-1}>Oper ke temanmu!</h2>
            <p>
              Jawabannya sudah disembunyikan.{" "}
              {custom
                ? "Baca petunjuk saat misi dimulai."
                : "Pemandu akan membacakan petunjuknya."}
            </p>
            <button class="cta" onClick={() => start(route, true)}>
              {timed ? "Mulai · 60 detik" : "Mulai menebak"}
            </button>
            <button class="link" onClick={edit}>
              Buat ulang petunjuk
            </button>
          </section>
        ) : (
          <>
            <Scene
              mission={mission}
              pick={pick}
              target={target}
              result={result}
              editing={editing}
              friend={friend}
              setPick={setPick}
            />
            <section class="copy" key={screen}>
              {result ? (
                <>
                  <div class={"badge " + (won ? "" : "bad")}>
                    {friend
                      ? "Misi teman"
                      : won
                        ? "Hijau menang"
                        : "Kesempatan habis"}
                  </div>
                  <h2 tabIndex={-1}>
                    {pick === -1
                      ? "Waktu habis!"
                      : friend
                        ? won
                          ? "Ketebak!"
                          : "Nyaris!"
                        : won
                          ? mission.victory
                          : "Kuning menang!"}
                  </h2>
                  <p>
                    <strong>
                      {friend
                        ? "Bagian mana dari petunjuk tadi yang paling membantu?"
                        : won
                          ? mission.outcome
                          : "Lokasi tidak berpindah. Skor akhir tetap 4–5."}
                    </strong>
                  </p>
                  <div class="hint">
                    Jawaban {letters[target]}.{" "}
                    {friend
                      ? custom ||
                        "Coba bandingkan petunjuk lisan dengan gambarnya."
                      : explanation}
                  </div>
                  {won && !friend && <p>{mission.question}</p>}
                  <button class="cta" onClick={edit}>
                    Tantang teman →
                  </button>
                  <button class="alt" onClick={() => start(route)}>
                    Coba misi lain di sini
                  </button>
                  <button class="link" onClick={() => start(1 - route)}>
                    Pindah ke {missions[1 - route].name} →
                  </button>
                </>
              ) : (
                <>
                  {editing ? (
                    <>
                      <div class="eyebrow">Giliran kamu jadi pemandu</div>
                      <h2 tabIndex={-1}>Bikin misi sendiri</h2>
                      <p>
                        Minta temanmu menoleh dulu. Pilih satu huruf, lalu buat
                        petunjuk tanpa menyebut hurufnya.
                      </p>
                    </>
                  ) : (
                    <>
                      {timed ? (
                        <>
                          <div class="line timer-row">
                            <span class="tag">Waktu tersisa</span>
                            <div class={seconds <= 10 ? "timer hot" : "timer"}>
                              <span
                                class="number"
                                role="timer"
                                aria-label="Waktu tersisa"
                              >
                                {seconds === 60
                                  ? "01:00"
                                  : "00:" + String(seconds).padStart(2, "0")}
                              </span>
                              <button onClick={() => showHelp(true)}>
                                Jeda
                              </button>
                            </div>
                          </div>
                          <div class={seconds <= 10 ? "clock hot" : "clock"}>
                            <div
                              style={{ width: (seconds / 60) * 100 + "%" }}
                            />
                          </div>
                        </>
                      ) : (
                        <div class="eyebrow">Mode santai · Tanpa waktu</div>
                      )}
                      <h2 tabIndex={-1}>
                        {friend ? "Tebak titiknya!" : mission.title}
                      </h2>
                      <p class="clue">
                        “
                        {friend
                          ? custom || "Dengarkan petunjuk lisan dari temanmu."
                          : clue}
                        ”
                      </p>
                    </>
                  )}
                  <div class="letters">
                    {mission.coords.map((_, i) => (
                      <button
                        key={i}
                        aria-pressed={pick === i}
                        onClick={() => setPick(i)}
                      >
                        {letters[i]}
                      </button>
                    ))}
                  </div>
                  <div class="sub" aria-live="polite">
                    {editing
                      ? pick < 0
                        ? "Jawaban hanya untukmu."
                        : "Jawaban rahasia · " + letters[pick]
                      : pick < 0
                        ? "Pilih satu huruf. Masih bisa diganti."
                        : "Pilihanmu " + letters[pick] + ". Belum dikirim."}
                  </div>
                  {editing ? (
                    <>
                      <label class="edit">
                        Petunjuk untuk temanmu
                        <input
                          maxLength={140}
                          autoComplete="off"
                          placeholder="Kosongkan kalau mau bicara langsung"
                          value={custom ?? ""}
                          onInput={(e) => setCustom(e.currentTarget.value)}
                        />
                      </label>
                      <button
                        class="cta"
                        disabled={pick < 0}
                        onClick={() => {
                          setTarget(pick);
                          setPick(-1);
                          setCustom(custom?.trim() ?? "");
                          setScreen("pass");
                        }}
                      >
                        Sembunyikan jawaban →
                      </button>
                      <button class="link" onClick={home}>
                        Kembali ke awal
                      </button>
                    </>
                  ) : (
                    <>
                      <button class="cta" disabled={pick < 0} onClick={finish}>
                        Kirim jawaban {pick >= 0 ? letters[pick] : ""} →
                      </button>
                      {!friend &&
                        (hint ? (
                          <div class="hint" role="status">
                            {guide}
                          </div>
                        ) : (
                          <button class="link" onClick={() => setHint(true)}>
                            Minta petunjuk pemandu
                          </button>
                        ))}
                    </>
                  )}
                </>
              )}
            </section>
            {won && (
              <div class="float" aria-hidden="true">
                {Array.from({ length: 44 }, (_, i) => (
                  <i
                    key={i}
                    class="conf"
                    style={{
                      left: ((i * 47) % 100) + "%",
                      background: ["#ffcb34", "#109876", "#f26941", "#9ecce8"][
                        i % 4
                      ],
                      animationDelay: (i % 9) * 0.05 + "s",
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>
      <footer>
        <span>Demo satu perangkat · Ilustrasi Blok M</span>
        {!intro && <button onClick={() => showHelp()}>Cara main</button>}
      </footer>
      <dialog
        ref={help}
        aria-labelledby="help-title"
        onClose={() => {
          if (remaining.current !== null) {
            deadline.current = performance.now() + remaining.current;
            remaining.current = null;
          }
        }}
      >
        <h2 id="help-title">
          {pauseOnly ? "Permainan dijeda" : "Satu kesempatan"}
        </h2>
        {friend ? (
          <p>
            Pemandu memilih satu huruf dan memberi petunjuk. Oper perangkat,
            lalu biarkan temanmu menebak. Kalian bisa bergantian membuat misi
            setelah jawaban dikirim.
          </p>
        ) : (
          <>
            <p>
              Kamu kapten Tim Hijau. Kalian tertinggal 4–5 lokasi. Kedua tim
              punya 6 penemuan unik.
            </p>
            <p>
              Pilih lokasi dan pecahkan petunjuk visual. Pilihan masih bisa
              diganti sampai dikirim. Jawaban salah atau waktu habis membuat
              skor tetap 4–5.
            </p>
            <p>
              Lokasi terbanyak menang. Jika seri, penemuan unik jadi penentu.
              Setelah ronde berakhir, pilih “Tantang teman” untuk membuat
              teka-teki sendiri.
            </p>
          </>
        )}
        <small>
          Waktu dipadatkan, lawan disimulasikan, dan misi dibuat khusus untuk
          demo. Petunjuk teman hanya ada di perangkat ini.
        </small>
        <form method="dialog">
          <button class="cta">{playing ? "Lanjut main" : "Mengerti"}</button>
        </form>
      </dialog>
    </>
  );
}

render(<Demo />, root);
