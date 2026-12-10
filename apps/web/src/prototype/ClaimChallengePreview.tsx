import { useEffect, useRef, useState } from "preact/hooks";
import type { ClaimTeamChallengeView } from "@kelana-ria/contracts";
import {
  ClaimChallengeAttempt, ClaimChallengeBrief, ClaimChallengeResult, ClaimChallengeScreen,
  type ChallengeSubmission, type ChallengeSubmissionStatus,
} from "../claim/ClaimChallengeScreen";
import blokMMap from "./blok-m-map.svg";

type Steps = NonNullable<ClaimTeamChallengeView["attempt"]>["steps"];
const challengeSeconds = 180;
export const claimScenarios = {
  standard: "Jalur utama",
  location: "Izin lokasi ditolak",
  submission: "Kiriman belum terkonfirmasi",
  member: "Tampilan anggota",
  list: "Daftar landmark",
  queue: "Keputusan antrean",
};
export type ClaimScenario = keyof typeof claimScenarios;

export interface PreviewLandmark {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  y: number;
  icon: string;
  owner: "none" | "biru" | "hijau";
  prompt: string;
  choices: string[];
  answer: string;
}

type Attempt = { id: string; landmark: PreviewLandmark; deadline: number };
type Result = { confirmed: boolean; title: string; message: string; retryAt?: number };

function stepsFor(landmark: PreviewLandmark): Steps {
  if (landmark.id === "m-bloc") {
    return [{ primitive: "observation_input", inputMode: "text", prompt: landmark.prompt }];
  }
  const choice = {
    primitive: "observation_mcq" as const, prompt: landmark.prompt,
    choices: landmark.choices.map(label => ({ id: label, label })),
  };
  if (landmark.id !== "taman-literasi") return [choice];
  return [
    choice,
    { primitive: "observation_input", inputMode: "number", prompt: "Tuliskan jumlah lantai paviliun dalam angka." },
    { primitive: "photo_proof", prompt: "Ambil foto bagian depan paviliun baca." },
  ];
}

export function useClaimChallengePreview({
  scenario, roundSeconds, reducedMotion, onConfirmed,
}: {
  scenario: ClaimScenario;
  roundSeconds: number;
  reducedMotion: boolean;
  onConfirmed: (id: string, acquired: boolean) => void;
}) {
  const captain = scenario !== "member";
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState<Attempt>();
  const [results, setResults] = useState<Record<string, Result>>({});
  const [checkingId, setCheckingId] = useState<string>();
  const [locationErrorId, setLocationErrorId] = useState<string>();
  const [status, setStatus] = useState<ChallengeSubmissionStatus>("idle");
  const [queue, setQueue] = useState<{ name: string; deadline: number; joined: boolean }>();
  const timeout = useRef<number | undefined>(undefined);
  const queueTitle = useRef<HTMLHeadingElement>(null);
  const seconds = attempt ? Math.max(0, Math.min(roundSeconds, roundSeconds - attempt.deadline)) : 0;
  const latestRound = useRef(roundSeconds);
  const initialRound = useRef(roundSeconds);
  latestRound.current = roundSeconds;
  const queueDecision = queue && !queue.joined && roundSeconds > queue.deadline;

  useEffect(() => () => window.clearTimeout(timeout.current), []);
  useEffect(() => {
    if (queueDecision) queueTitle.current?.focus({ preventScroll: true });
  }, [queueDecision]);
  useEffect(() => {
    if (attempt && seconds <= 0) fail(attempt, "Waktu tantangan habis");
  }, [attempt?.id, seconds]);

  function close() { setOpen(false); }

  function reset() {
    window.clearTimeout(timeout.current);
    setOpen(false);
    setAttempt(undefined);
    setResults({});
    setCheckingId(undefined);
    setLocationErrorId(undefined);
    setStatus("idle");
    setQueue(undefined);
  }

  function start(landmark: PreviewLandmark) {
    if (!captain || checkingId || attempt || queueDecision || queue?.joined || roundSeconds <= 0) return;
    setCheckingId(landmark.id);
    timeout.current = window.setTimeout(() => {
      setCheckingId(undefined);
      if (scenario === "location" && locationErrorId !== landmark.id) {
        setLocationErrorId(landmark.id);
        return;
      }
      setLocationErrorId(undefined);
      setStatus("idle");
      setAttempt({ id: crypto.randomUUID(), landmark, deadline: latestRound.current - challengeSeconds });
    }, 430);
  }

  function fail(current: Attempt, title: string) {
    window.clearTimeout(timeout.current);
    setAttempt(undefined);
    setResults(previous => ({
      ...previous,
      [current.landmark.id]: {
        confirmed: false, title, message: "Tim dapat mencoba lagi setelah jeda 20 menit.",
        retryAt: latestRound.current - 1200,
      },
    }));
  }

  function submit(current: Attempt, request: ChallengeSubmission) {
    if (!captain || seconds <= 0 || (status !== "idle" && status !== "retry")) return;
    setStatus("sending");
    timeout.current = window.setTimeout(() => {
      if (latestRound.current <= Math.max(0, current.deadline)) return;
      if (scenario === "submission" && status !== "retry") {
        setStatus("unconfirmed");
        return;
      }
      const correct = stepsFor(current.landmark).every((step, index) => {
        const response = request.responses[index];
        if (!response) return false;
        if (step.primitive === "photo_proof") return "photoBase64" in response;
        if (step.primitive === "observation_mcq") return "choiceId" in response && response.choiceId === current.landmark.answer;
        if (!("inputValue" in response)) return false;
        return step.inputMode === "number" ? Number(response.inputValue) === 2
          : response.inputValue.trim().toLowerCase() === current.landmark.answer.toLowerCase();
      });
      if (!correct) {
        fail(current, "Jawaban belum tepat");
        return;
      }
      setAttempt(undefined);
      const acquired = scenario !== "queue";
      onConfirmed(current.landmark.id, acquired);
      setResults(previous => ({
        ...previous,
        [current.landmark.id]: {
          confirmed: true, title: "Penemuan terkonfirmasi",
          message: acquired ? `${current.landmark.name} kini dikuasai Tim Biru.` : "Penemuan dan hak hadiah tercatat.",
        },
      }));
      if (!acquired) {
        setQueue({ name: current.landmark.name, deadline: latestRound.current - 30, joined: false });
        close();
      }
    }, 620);
  }

  function checkSubmission() {
    setStatus("checking");
    timeout.current = window.setTimeout(() => setStatus("retry"), 420);
  }

  function screen(landmark: PreviewLandmark, onReward?: () => void) {
    const showsAttempt = attempt?.landmark.id === landmark.id;
    const result = results[landmark.id];
    const showsResult = result && (result.retryAt === undefined || roundSeconds > result.retryAt);
    const memberAttempt = !captain && landmark.id === "taman-literasi";
    const eligible = captain && landmark.owner !== "biru" && !attempt && !queueDecision && !queue?.joined && roundSeconds > 0;
    const description = landmark.owner === "biru" ? "Penemuan landmark ini sudah tercatat untuk timmu."
      : attempt && !showsAttempt ? `Selesaikan tantangan di ${attempt.landmark.name} sebelum memulai yang baru.`
      : queueDecision || queue?.joined ? "Selesaikan antrean tim sebelum memulai tantangan baru."
      : roundSeconds <= 0 ? "Ronde telah berakhir."
      : !captain ? "Kapten memeriksa posisi untuk membuka tantangan bagi tim."
      : "Tiba di landmark, lalu periksa posisi untuk membuka tugas pengamatan.";

    return <ClaimChallengeScreen open={open} name={landmark.name}
      view={showsAttempt ? attempt.id : showsResult ? `result-${landmark.id}` : landmark.id}
      reducedMotion={reducedMotion} onBack={close}>
      {!showsAttempt && !showsResult && !memberAttempt && <ClaimChallengeBrief
        subtitle={landmark.subtitle} art={landmark.icon} mapArt={blokMMap}
        ownership={landmark.owner === "none" ? "Belum dikuasai" : `Dikuasai Tim ${landmark.owner === "biru" ? "Biru" : "Hijau"}`}
        owned={landmark.owner !== "none"} description={description}
        duration={eligible ? "3 menit" : undefined} stepCount={eligible ? stepsFor(landmark).length : undefined}
        canCheckIn={eligible} checking={Boolean(checkingId)}
        error={!checkingId && locationErrorId === landmark.id ? "Izin lokasi ditolak. Izinkan akses lokasi lalu periksa posisi lagi." : undefined}
        onCheckIn={() => start(landmark)} />}
      {memberAttempt && <ClaimChallengeAttempt key={landmark.id} canAnswer={false}
        seconds={Math.max(0, 142 - (initialRound.current - roundSeconds))} steps={stepsFor(landmark)}
        reducedMotion={reducedMotion} status="idle" onSubmit={() => {}} onCheckSubmission={() => {}} onAbandon={() => {}} />}
      {attempt && <ClaimChallengeAttempt key={attempt.id} hidden={!showsAttempt} steps={stepsFor(attempt.landmark)}
        seconds={seconds} canAnswer={captain} reducedMotion={reducedMotion} status={status}
        photoNotice="Gunakan foto latihan. Foto ini diproses di perangkat dan hanya dipakai di pratinjau."
        onSubmit={request => submit(attempt, request)} onCheckSubmission={checkSubmission}
        onAbandon={() => fail(attempt, "Tantangan dihentikan")} />}
      {showsResult && <ClaimChallengeResult confirmed={result.confirmed} title={result.title}
        message={result.message} onReward={result.confirmed ? onReward : undefined} onReturn={close} />}
    </ClaimChallengeScreen>;
  }

  const queuePanel = queue && <section class="preview-claim-queue" aria-label="Antrean klaim">
    <h2 tabIndex={-1} ref={queueTitle}>{queue.joined ? "Posisi antrean 1" : queueDecision ? "Penemuan tercatat" : "Waktu memilih habis"}</h2>
    <p>{queue.name} · {queue.joined ? "Tetap di landmark." : queueDecision ? `${roundSeconds - queue.deadline} detik untuk memilih.` : "Penemuan dan hak hadiah tetap tercatat."}</p>
    <div class="sheet-actions">
      {queueDecision && <button class="quiet-btn" type="button" onClick={() => setQueue({ ...queue, joined: true })}>Ikut antrean</button>}
      <button class="quiet-btn" type="button" onClick={() => setQueue(undefined)}>{queue.joined ? "Keluar dari antrean" : "Lanjut eksplorasi"}</button>
    </div>
  </section>;

  return { screen, queuePanel, activeId: attempt?.landmark.id, open: () => setOpen(true), reset };
}
