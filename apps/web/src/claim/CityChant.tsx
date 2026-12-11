import type { ClaimTeamChallengeView } from "@kelana-ria/contracts";
import { useContext, useEffect, useId, useRef, useState } from "preact/hooks";
import { GameFeedbackContext, gameFeedbackPreferences } from "../game-feedback";

type Chant = NonNullable<ClaimTeamChallengeView["chants"]>[number];
export type SendChant = (landmarkId: string, part: "call" | "answer" | "high-five", notes?: number[]) => Promise<boolean>;
const tones = ["low", "mid", "high"] as const;
const names = ["Do", "Mi", "Sol"];

// The six windows keep the melody visible when sound is turned off.
function CityLights({ sequence, beat }: { sequence: number[]; beat: number }) {
  const id = useId();
  return <svg class="city-lights" aria-hidden="true" viewBox="0 20 460 192" data-playing={beat >= 0 || undefined}>
    <defs>
    <linearGradient id={id + "-sky"} x2="0" y2="1"><stop stop-color="#ffce79"/><stop offset=".65" stop-color="#ff885d"/></linearGradient>
    <pattern id={id + "-glass"} width="12" height="14" patternUnits="userSpaceOnUse"><rect width="9" height="10" fill="#38817b"/></pattern>
    <pattern id={id + "-dots"} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#102e34" opacity=".18"/></pattern>
    <g id={id + "-tree"}><path d="M0 0v-47" stroke="#122d33" stroke-width="5"/><path d="M-2-76q-31 4-23 25-12 20 21 20 37-1 31-17-2-20-29-28" fill="#125548"/><path d="M-22-47q0-29 26-26l16 12-16-2 6 7-21 1z" fill="#74b05c"/></g>
    </defs>
    <path fill={`url(#${id}-sky)`} d="M0 0h460v219H0z"/><circle cx="348" cy="76" r="57" fill="#fff2ba"/>
    <path fill="#fcdea3" d="M222 45h88v-4h-26q-10-12-20-5-13-5-19 5h-23zm117 17h120V56h-24q-24-17-47 0h-49z"/>
    <path fill="#bd6556" d="M0 120h24V89h34v19h30V77h22v29h41V87h50v21h48V73h18v23h24V81h28v30h40V62h32v23h15V39h34v55h20v99H0z"/>
    <path fill="#246161" d="M0 125h71v-16h56v12h67V62h34v57h87V91h23v60h56V75h33v56h33v78H0z"/>
    <path fill={`url(#${id}-glass)`} d="M198 66h27v56h-27zm201 15h23v49h-23z"/>
    <g class="city-train"><rect x="310" y="90" width="202" height="30" rx="9" fill="#fff6d3" stroke="#173738" stroke-width="3"/><path fill="#123e42" d="M313 96h15v12h-16zm23 0h18v12h-18zm25 0h19v12h-19zm25 0h19v12h-19zm25 0h19v12h-19zm25 0h19v12h-19zm24 0h20v12h-20zm26 0h17v12h-17z"/><path d="M311 112h199" stroke="#f3764c" stroke-width="4"/></g>
    <path d="M0 119h460v13H0zm318 10h11v79h-11zm-227 0h11v79H91z" fill="#143e40"/>
    <path d="M0 119h460" stroke="#fbdf99" stroke-width="3"/>
    <use href={"#" + id + "-tree"} transform="translate(28 163) scale(1.3)"/><use href={"#" + id + "-tree"} transform="translate(387 188) scale(1.15)"/>
    <path d="M0 172l460-15v62H0z" fill="#638853"/><path d="M117 164l192-15 129 70H41z" fill="#e9ad69"/>
    <path d="M66 141l227-32v58L66 184z" fill="#133d40"/>
    <path d="M79 140l206-23v43L79 176z" fill={`url(#${id}-glass)`}/>
    {Array.from({ length: 6 }, (_, i) => {
      const tone = sequence[i];
      const lit = tone !== undefined;
      return <path key={i} d={`M${85 + i * 33} ${141 - 3.5 * i}l22-2v28l-22 2Z`}
        fill={beat === i ? "#fff" : lit ? ["#d9f181", "#efc16c", "#8ae3d5"][tone] : "#276361"}
        stroke={beat === i ? "#fff6b2" : "#123d39"} stroke-width={beat === i ? 6 : 2} />;
    })}
    <path d="M36 152v-10Q55 84 264 93l64 13v11Q94 123 36 152Z" fill="#143638"/>
    <path d="M36 142Q49 79 259 82l69 24Q100 112 36 142Z" fill="#fff0bb"/>
    <path d="M36 142q45-32 292-36Q94 116 36 152Z" fill="#dda363"/>
    <path d="M62 144v39m62-50v43m130-55v49m39-51v42" stroke="#152e30" stroke-width="6"/>
    <path d="M42 181l256-18 20 12L21 199z" fill="#ffe6a9"/><path d="M24 193l287-22M32 187l272-21" stroke="#af7953" stroke-width="2"/>
    <use href={"#" + id + "-tree"} transform="translate(61 201) scale(1.24)"/><use href={"#" + id + "-tree"} transform="translate(440 188) scale(1.65)"/>
    <path fill="#103932" d="M0 156q30 8 41 41 19-12 37 18 42-40 77 5H0zm460 3q-40-4-50 30-41-16-54 22l-49 8h153z"/>
    <path fill={`url(#${id}-dots)`} d="M0 0h460v219H0z"/>
  </svg>;
}

export function HighFive({ team, landmarkId, send, disabled }: {
  team: ClaimTeamChallengeView; landmarkId: string; send: SendChant; disabled: boolean;
}) {
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const group = team.highFives?.find(item => item.landmarkId === landmarkId);
  const complete = group && group.count === group.total;
  return <div class="city-five" data-complete={complete || undefined}>
    <button type="button" disabled={disabled || group?.sent || state === "pending"} onClick={async () => {
      setState("pending");
      setState(await send(landmarkId, "high-five") ? "idle" : "failed");
    }}>{group?.sent ? "Tos terkirim" : state === "pending" ? "Mengirim…" : group ? "Balas tos" : "Tos tim"}</button>
    <span role="status">{complete ? "★ Tim kompak!" : group ? group.count + "/" + group.total + " tos" : "Rayakan penemuan"}</span>
    {!group?.sent && state === "failed" && <span role="alert">Coba kirim lagi.</span>}
  </div>;
}

export function CityChant({ landmarkId, chant, send, disabled }: {
  landmarkId: string; chant?: Chant; send?: SendChant; disabled?: boolean;
}) {
  const feedback = useContext(GameFeedbackContext);
  const [draft, setDraft] = useState<number[]>([]);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [beat, setBeat] = useState(-1);
  const saved = chant?.notes ?? [];
  const canPlay = Boolean(send && (!chant || chant.canAnswer));
  const sequence = canPlay ? [...saved, ...draft] : saved;
  const drag = useRef(-1);
  const playing = beat >= 0;

  useEffect(() => {
    if (!playing) return;
    feedback?.play(tones[sequence[beat]]);
    const timer = setTimeout(() => setBeat(beat + 1 < sequence.length ? beat + 1 : -1), 310);
    return () => clearTimeout(timer);
  }, [beat]);

  function add(note: number) {
    if (playing || sending || draft.length >= 3) return;
    feedback?.play(tones[note]);
    setDraft(current => current.length === 3 ? current : [...current, note]);
  }

  async function commit() {
    if (!send || sending || draft.length !== 3) return;
    setSending(true);
    setFailed(!await send(landmarkId, chant ? "answer" : "call", draft));
    setSending(false);
  }

  return <section class="city-chant" aria-label="Sahut Kota">
    <div class="city-chant-top"><strong>Sahut Kota</strong>
      <button type="button" disabled={!sequence.length} onClick={() => setBeat(playing ? -1 : 0)}>
        {playing ? "Berhenti" : "Putar nada"}
      </button>
    </div>
    <CityLights sequence={sequence} beat={beat} />
    <div class="city-beats" aria-label="Urutan nada">
      {Array.from({ length: 6 }, (_, i) =>
        <span key={i} data-active={i === beat || undefined} data-saved={i < saved.length || undefined}>
          {names[sequence[i]] ?? "·"}</span>)}
    </div>
    <p role="status">{saved.length === 6 ? "Seruan tim lengkap!" : !send ? "Seruan tim saat ronde berakhir."
      : !canPlay ? "Menunggu balasan rekan satu tim."
      : chant ? "Balas dengan tiga nada." : "Ketuk atau geser untuk membuat tiga nada bersama tim."}
      {!gameFeedbackPreferences.sound.value && " Suara nonaktif."}</p>
    {canPlay && <>
      <div class="city-pads" onPointerDown={event => {
        const index = Number((event.target as HTMLElement).dataset.note);
        if (!Number.isInteger(index) || !event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = index;
        add(index);
      }} onPointerMove={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const target = document.elementFromPoint(event.clientX, event.clientY);
        if (!target || !event.currentTarget.contains(target)) return;
        const index = Number(target.getAttribute("data-note") ?? -1);
        if (index >= 0 && index !== drag.current) { drag.current = index; add(index); }
      }}>
        {names.map((name, i) => <button key={name} data-note={i} type="button" disabled={playing || sending || draft.length === 3}
          onClick={event => { if (event.detail === 0) add(i); }}>{name}</button>)}
      </div>
      <div class="city-chant-top">
        <button type="button" disabled={playing || sending || !draft.length} onClick={() => setDraft(draft.slice(0, -1))}>Hapus nada</button>
        <button type="button" disabled={disabled || playing || sending || draft.length !== 3} onClick={() => void commit()}>
          {sending ? "Mengirim…" : chant ? "Kirim balasan" : "Kirim seruan"}
        </button>
      </div>
      {failed && <p role="alert">Nada belum terkonfirmasi. Periksa koneksi dan coba lagi.</p>}
    </>}
  </section>;
}
