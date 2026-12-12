import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ClaimTeamChallengeResponse, ClaimTeamChallengeView } from "@kelana-ria/contracts";
import { animate } from "motion";
import {
  animateLightSweep,
  animatePop,
  animateShake,
  attachMechanicalPress,
  motionAllowed,
  motionEaseOut,
  motionPresets,
} from "../game-motion";
import { preparePhotoFile, type PreparedPhoto } from "../photo-capture";
import { PhotoCaptureWidget } from "../ui/PhotoCaptureWidget";
import { RollingClock } from "../ui/RollingNumber";
import "../ui/game-frames.css";
import "./claim-challenge-screen.css";

type Step = NonNullable<ClaimTeamChallengeView["attempt"]>["steps"][number];

function stepTypeMeta(step: Step): { label: string; icon: string; tone: "choice" | "text" | "number" | "photo" } {
  if (step.primitive === "photo_proof") return { label: "Foto bukti", icon: "◉", tone: "photo" };
  if (step.primitive === "observation_input") {
    return step.inputMode === "number"
      ? { label: "Isian angka", icon: "#", tone: "number" }
      : { label: "Isian singkat", icon: "✎", tone: "text" };
  }
  return { label: "Pilihan pengamatan", icon: "◈", tone: "choice" };
}

export function ClaimChallengeInstructions({ steps }: { steps: Step[] }) {
  return <ol class="claim-challenge-instructions" aria-label="Langkah tantangan">
    {steps.map((step, index) => {
      const meta = stepTypeMeta(step);
      return <li key={index}>
        <span class="claim-challenge-task-type" data-step-tone={meta.tone}>
          <span aria-hidden="true">{meta.icon}</span> {meta.label}
        </span>
        <strong>{step.prompt}</strong>
        {step.primitive === "observation_mcq" && <ul>
          {step.choices.map(choice => <li key={choice.id}>{choice.label}</li>)}
        </ul>}
      </li>;
    })}
  </ol>;
}
type Draft = string | PreparedPhoto | undefined;
export type ChallengeSubmission = { actionId: string; responses: ClaimTeamChallengeResponse[] };
export type ChallengeSubmissionStatus = "idle" | "sending" | "received" | "unconfirmed" | "checking" | "retry";
export type ChallengeOwnershipState = "unclaimed" | "claimed" | "protected" | "locked" | "cooldown";
const frame = "tl-clip br-clip border inlay";
const stateFrames: Record<ChallengeOwnershipState, string> = {
  unclaimed: "tl-clip br-clip border inlay",
  claimed: "tl-clip br-clip border inlay",
  protected: "t-clip-x b-clip-x border inlay",
  locked: "tl-2-clip-x br-2-clip-x border inlay",
  cooldown: "tl-scoop tr-scoop bl-scoop br-scoop border inlay",
};

export function ClaimChallengeScreen({ open, name, view, reducedMotion, restoreFocus = true, onBack, children }: {
  open: boolean;
  name: string;
  view: string;
  reducedMotion?: boolean;
  restoreFocus?: boolean;
  onBack: () => void;
  children: ComponentChildren;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open) {
      if (!node.open) {
        const active = document.activeElement;
        opener.current = active instanceof HTMLElement ? active : null;
        node.showModal();
      }
      node.querySelector(".claim-challenge-view:not([hidden]) .claim-challenge-body")?.scrollTo(0, 0);
      (node.querySelector<HTMLElement>(".claim-challenge-result h2") ?? title.current)?.focus({ preventScroll: true });
    } else if (node.open) {
      node.close();
      if (restoreFocus && opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    }
  }, [open, view, restoreFocus]);

  useEffect(() => {
    const node = dialog.current;
    const viewport = window.visualViewport;
    if (!open || !node || !viewport) return;
    function resize() {
      if (!node || !viewport) return;
      node.style.setProperty("--challenge-visible-height", viewport.scale === 1 ? `${viewport.height}px` : "100dvh");
    }
    resize();
    viewport.addEventListener("resize", resize);
    return () => viewport.removeEventListener("resize", resize);
  }, [open]);

  return (
    <dialog ref={dialog} class="claim-challenge-screen" aria-labelledby={titleId}
      data-reduced={reducedMotion || undefined} onCancel={event => {
        event.preventDefault();
        onBack();
      }}>
      <header class="claim-challenge-header">
        <button type="button" class="claim-challenge-back" onClick={onBack}>
          <span aria-hidden="true">‹</span> Kembali ke peta
        </button>
        <h1 id={titleId} ref={title} tabIndex={-1}>{name}</h1>
      </header>
      {children}
    </dialog>
  );
}

function Primary({ children, decoration, disabled, pending, reducedMotion, type = "button", onClick }: {
  children: ComponentChildren;
  decoration?: ComponentChildren;
  disabled?: boolean;
  pending?: boolean;
  reducedMotion?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
}) {
  const wrapRef = useRef<HTMLButtonElement>(null);
  const faceRef = useRef<HTMLSpanElement>(null);
  useEffect(() => attachMechanicalPress(wrapRef.current, faceRef.current, {
    disabled: Boolean(disabled || pending),
    reducedMotion,
  }), [disabled, pending, reducedMotion]);

  return (
    <button ref={wrapRef} class="kr-aug-btn-wrap claim-challenge-primary" type={type} disabled={disabled || pending} onClick={onClick}>
      <span ref={faceRef} class="kr-aug-cta" data-augmented-ui={frame} data-pending={pending || undefined}>
        {children}<span aria-hidden="true">›</span>
      </span>
      {decoration}
    </button>
  );
}

export function ClaimChallengeBrief({
  subtitle, art, mapArt, ownership, owned, ownershipState, detoured, reducedMotion, description, duration, stepCount,
  canCheckIn, checking, checkInDisabled, checkInLabel = "Periksa posisi", checkingLabel = "Memverifikasi kedatangan…",
  error, onCheckIn, effect, children,
}: {
  subtitle?: string;
  art?: string;
  mapArt?: string;
  ownership: string;
  owned?: boolean;
  ownershipState?: ChallengeOwnershipState;
  detoured?: boolean;
  reducedMotion?: boolean;
  description: string;
  duration?: string;
  stepCount?: number;
  canCheckIn: boolean;
  checking?: boolean;
  checkInDisabled?: boolean;
  checkInLabel?: string;
  checkingLabel?: string;
  error?: string;
  onCheckIn: () => void;
  effect?: ComponentChildren;
  children?: ComponentChildren;
}) {
  const reticleRef = useRef<HTMLSpanElement>(null);
  const resolvedState: ChallengeOwnershipState = ownershipState ?? (owned ? "claimed" : "unclaimed");
  const artFrame = detoured ? "tl-rect tr-rect bl-rect br-rect border inlay" : stateFrames[resolvedState];

  useEffect(() => {
    const el = reticleRef.current;
    if (!checking || !el || reducedMotion || !motionAllowed()) return;
    const ctrl = animate(
      el,
      { scale: [1.04, 0.96, 1], opacity: [0.65, 1] },
      { duration: 0.44, ease: motionEaseOut },
    );
    return () => ctrl.stop();
  }, [checking, reducedMotion]);

  return (
    <div class="claim-challenge-view">
      <div class="claim-challenge-body">
        <div
          class="claim-challenge-art"
          data-augmented-ui={artFrame}
          data-state={resolvedState}
          data-detour={detoured || undefined}
          data-scene={Boolean(mapArt) || undefined}
        >
          {canCheckIn && <span ref={reticleRef} class="claim-challenge-reticle" data-checking={checking || undefined} aria-hidden="true" />}
          {mapArt && <img class="claim-challenge-scene" src={mapArt} alt="" />}
          {art && <div class="claim-challenge-token"><img src={art} alt="" /></div>}
          <span class="claim-challenge-ownership" data-owned={owned || undefined} data-state={resolvedState}>
            <span aria-hidden="true">{resolvedState === "locked" ? "⬢" : resolvedState === "protected" ? "⬟" : owned ? "✓" : "◇"}</span> {ownership}
            {effect}
          </span>
        </div>
        {subtitle && <p class="claim-challenge-subtitle">{subtitle}</p>}
        <section class="claim-challenge-brief" aria-label="Ringkasan tantangan">
          <h2>Tantangan landmark</h2>
          <p>{description}</p>
          {(duration || stepCount !== undefined) && <dl class="claim-challenge-facts">
            {duration && <div><dt>Waktu pengerjaan</dt><dd>{duration}</dd></div>}
            {stepCount !== undefined && <div><dt>Jumlah langkah</dt><dd>{stepCount}</dd></div>}
          </dl>}
        </section>
        {children}
        {error && <p class="claim-challenge-alert" role="alert">{error}</p>}
      </div>
      {canCheckIn && <footer class="claim-challenge-footer">
        {checking && <span class="claim-challenge-sr" role="status">{checkingLabel}</span>}
        <Primary disabled={checkInDisabled} pending={checking} reducedMotion={reducedMotion} onClick={onCheckIn}>
          {checking ? checkingLabel : checkInLabel}
        </Primary>
      </footer>}
    </div>
  );
}

function responseFor(step: Step, draft: Draft): ClaimTeamChallengeResponse | undefined {
  if (step.primitive === "photo_proof") {
    return typeof draft === "object" ? { photoBase64: draft.base64 } : undefined;
  }
  if (typeof draft !== "string" || !draft.trim()) return;
  if (step.primitive === "observation_input") return { inputValue: draft };
  if (step.choices.some(choice => choice.id === draft)) return { choiceId: draft };
}

export function ClaimChallengeAttempt({
  hidden, steps, seconds, canAnswer, reducedMotion, status, error, photoNotice, actionsDisabled, children,
  onSubmit, onCheckSubmission, onAbandon,
}: {
  hidden?: boolean;
  steps: Step[];
  seconds: number;
  canAnswer: boolean;
  reducedMotion?: boolean;
  status: ChallengeSubmissionStatus;
  error?: string;
  photoNotice?: string;
  actionsDisabled?: boolean;
  children?: ComponentChildren;
  onSubmit: (submission: ChallengeSubmission) => void;
  onCheckSubmission: () => void;
  onAbandon: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [submission, setSubmission] = useState<ChallengeSubmission>();
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [confirmingAbandon, setConfirmingAbandon] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const taskSectionRef = useRef<HTMLElement>(null);
  const prevStepIndex = useRef(0);
  const taskId = useId();
  const nextFocus = useRef(false);
  const photoSequence = useRef(0);
  const actionRef = useRef<HTMLButtonElement>(null);
  const step = steps[index];
  const expired = seconds <= 0;
  const locked = expired || status !== "idle";

  useEffect(() => () => { photoSequence.current++; }, []);
  useLayoutEffect(() => {
    const prior = prevStepIndex.current;
    prevStepIndex.current = index;
    if (prior !== index && !hidden && !reducedMotion && motionAllowed() && taskSectionRef.current) {
      const dir = index > prior ? 14 : -14;
      const ctrl = animate(taskSectionRef.current, { opacity: [0.4, 1], x: [dir, 0] }, motionPresets.snappy);
      return () => ctrl.stop();
    }
  }, [index, hidden, reducedMotion]);
  useLayoutEffect(() => {
    if (!nextFocus.current || hidden) return;
    nextFocus.current = false;
    body.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [index, confirmingAbandon, hidden]);
  useLayoutEffect(() => {
    if ((status === "retry" || status === "unconfirmed") && !hidden && body.current?.closest("dialog")?.open) {
      actionRef.current?.focus({ preventScroll: true });
    }
  }, [status, hidden]);

  function setDraft(value: Draft) {
    setDrafts(previous => ({ ...previous, [index]: value }));
  }

  async function selectPhoto(file: File | undefined) {
    if (!file) return;
    const sequence = ++photoSequence.current;
    setProcessingPhoto(true);
    setPhotoError("");
    try {
      const prepared = await preparePhotoFile(file);
      if (sequence === photoSequence.current) setDraft(prepared);
    } catch {
      if (sequence === photoSequence.current) setPhotoError("Foto belum dapat disiapkan. Pilih foto lain dan coba lagi.");
    } finally {
      if (sequence === photoSequence.current) setProcessingPhoto(false);
    }
  }

  function goTo(next: number) {
    nextFocus.current = true;
    setPhotoError("");
    setIndex(next);
  }

  function toggleAbandon(value: boolean) {
    nextFocus.current = true;
    setConfirmingAbandon(value);
  }

  function advance() {
    if (!canAnswer || !step || locked || processingPhoto || !responseFor(step, drafts[index])) return;
    if (index + 1 < steps.length) {
      goTo(index + 1);
      return;
    }
    const responses = steps.map((item, position) => responseFor(item, drafts[position]));
    if (actionsDisabled || !responses.every(response => response !== undefined)) return;
    const request = { responses, actionId: crypto.randomUUID() };
    setSubmission(request);
    onSubmit(request);
  }

  const hasDraft = step && Boolean(responseFor(step, drafts[index]));
  const recovery = {
    sending: "Mengirim jawaban…",
    received: "Jawaban diterima. Memuat hasil dari ruang.",
    unconfirmed: "Kiriman belum terkonfirmasi. Jawaban tetap tersimpan.",
    checking: "Memeriksa status kiriman…",
    retry: "Tantangan masih aktif. Jawaban yang tersimpan dapat dikirim ulang.",
    idle: "",
  }[status];
  const showConfirmation = confirmingAbandon && !locked && canAnswer;

  return (
    <form class="claim-challenge-view" aria-label="Tantangan aktif" hidden={hidden} onSubmit={event => {
      event.preventDefault();
      advance();
    }}>
      <div class="claim-challenge-body" ref={body}>
        <div class="claim-challenge-progress">
          <div>
            {canAnswer && step ? <strong>Langkah {index + 1} dari {steps.length}</strong> : <strong>Tantangan aktif</strong>}
            {canAnswer && steps.length > 1 && <div class="claim-challenge-segments" aria-hidden="true">
              {steps.map((item, position) => <span key={position}
                data-progress={position === index ? "current" : responseFor(item, drafts[position]) ? "done" : "next"} />)}
            </div>}
          </div>
          <div class="claim-challenge-clock" role="timer" aria-label="Sisa waktu tantangan">
            <small>Sisa waktu</small>
            <RollingClock seconds={seconds} animated={!reducedMotion} />
          </div>
        </div>
        {expired && <p class="claim-challenge-alert" role="status">Waktu tantangan habis.</p>}
        {showConfirmation ? <section class="claim-challenge-task">
          <h2 ref={heading} tabIndex={-1}>Hentikan tantangan?</h2>
          <p>Tim harus menunggu 20 menit sebelum mencoba lagi di landmark ini.</p>
        </section> : canAnswer && step ? (() => {
          const meta = stepTypeMeta(step);
          return (
          <section ref={taskSectionRef} class="claim-challenge-task" aria-labelledby={taskId}>
            <p class="claim-challenge-task-type" data-step-tone={meta.tone}>
              <span aria-hidden="true">{meta.icon}</span> {meta.label}
            </p>
            <h2 ref={heading} tabIndex={-1} id={taskId}>{step.prompt}</h2>
            {step.primitive === "observation_mcq" ? (
              <div class="claim-challenge-choices" role="radiogroup" aria-labelledby={taskId}>
                {step.choices.map((choice, position) => (
                  <label class="claim-challenge-option" key={choice.id}>
                    <input type="radio" name={taskId} value={choice.id} disabled={locked}
                      checked={drafts[index] === choice.id} onChange={() => setDraft(choice.id)} />
                    <span class="claim-challenge-letter" aria-hidden="true">{String.fromCharCode(65 + position)}</span>
                    <span>{choice.label}</span>
                    <span class="claim-challenge-check" aria-hidden="true">✓</span>
                  </label>
                ))}
              </div>
            ) : step.primitive === "observation_input" ? (
              <label class="claim-challenge-input">
                {step.inputMode === "number" ? "Jawaban angka" : "Jawaban teks"}
                <input type="text" inputMode={step.inputMode === "number" ? "decimal" : "text"}
                  placeholder={step.inputMode === "number" ? "Ketik angka…" : "Ketik jawaban singkat…"}
                  autoComplete="off" readOnly={locked} value={typeof drafts[index] === "string" ? drafts[index] : ""}
                  onInput={event => setDraft(event.currentTarget.value)} />
              </label>
            ) : (
              <PhotoCaptureWidget
                targetAttrName="data-cg-photo" targetId={taskId}
                prepared={typeof drafts[index] === "object" ? drafts[index] : undefined}
                processing={processingPhoto} disabled={locked || processingPhoto}
                hintText={photoNotice} onSelectFile={file => { void selectPhoto(file); }}
                onClear={() => { setPhotoError(""); setDraft(undefined); }}
              />
            )}
          </section>
          );
        })() : <>
          <ClaimChallengeInstructions steps={steps} />
          <p>Kapten mengirim jawaban untuk tim.</p>
        </>}
        {photoError && <p class="claim-challenge-alert" role="alert">{photoError}</p>}
        {error && <p class="claim-challenge-alert" role="alert">{error}</p>}
        {recovery && <p class="claim-challenge-recovery" role="status">{recovery}</p>}
        {children}
      </div>
      {canAnswer && !expired && <footer class="claim-challenge-footer">
        {showConfirmation ? <>
          <Primary disabled={actionsDisabled} reducedMotion={reducedMotion} onClick={onAbandon}>Ya, hentikan</Primary>
          <button type="button" class="claim-challenge-quiet" onClick={() => toggleAbandon(false)}>Tetap lanjutkan tantangan</button>
        </> : status === "idle" ? <>
          <div class="claim-challenge-actions">
            {index > 0 && <button type="button" class="claim-challenge-quiet claim-challenge-outline"
              disabled={processingPhoto} onClick={() => goTo(index - 1)}>Kembali</button>}
            <Primary type="submit" disabled={!hasDraft || processingPhoto || (index + 1 === steps.length && actionsDisabled)} reducedMotion={reducedMotion}>
              {index + 1 < steps.length ? "Lanjut" : "Kirim jawaban"}
            </Primary>
          </div>
          <button type="button" class="claim-challenge-quiet claim-challenge-stop"
            disabled={processingPhoto || actionsDisabled} onClick={() => toggleAbandon(true)}>Hentikan tantangan</button>
        </> : status === "sending" || status === "checking" ? (
          <Primary pending reducedMotion={reducedMotion}>{recovery}</Primary>
        ) : (
          <button type="button" class="claim-challenge-quiet claim-challenge-outline" ref={actionRef}
            disabled={actionsDisabled || (status === "retry" && !submission)}
            onClick={() => {
              if (status === "retry" && submission) onSubmit(submission);
              else onCheckSubmission();
            }}>{status === "retry" ? "Kirim ulang" : "Periksa kiriman"}</button>
        )}
      </footer>}
    </form>
  );
}

export function ClaimChallengeResult({ confirmed, title, message, reducedMotion, effect, rewardEffect, children, onReward, onReturn }: {
  confirmed: boolean;
  title: string;
  message: string;
  reducedMotion?: boolean;
  effect?: ComponentChildren;
  rewardEffect?: ComponentChildren;
  children?: ComponentChildren;
  onReward?: () => void;
  onReturn: () => void;
}) {
  const heroRef = useRef<HTMLElement>(null);
  const sweepRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    if (reducedMotion || !motionAllowed()) return;
    if (confirmed) {
      const stopHero = heroRef.current
        ? animatePop(heroRef.current, { fromScale: 0.93, preset: "dramatic" })
        : () => undefined;
      const stopSweep = animateLightSweep(sweepRef.current, { delay: 0.12 });
      return () => {
        stopHero();
        stopSweep();
      };
    }
    return animateShake(heroRef.current);
  }, [confirmed, title, reducedMotion]);

  return (
    <div class="claim-challenge-view">
      <div class="claim-challenge-body">
        <section
          ref={heroRef}
          class="claim-challenge-result"
          data-confirmed={confirmed}
          data-augmented-ui={confirmed ? frame : stateFrames.cooldown}
          role="status"
        >
          {confirmed && <span ref={sweepRef} class="kr-light-sweep" aria-hidden="true" />}
          <span class="claim-challenge-result-mark" aria-hidden="true">{confirmed ? "✓" : "⧖"}{effect}</span>
          <h2 tabIndex={-1}>{title}</h2>
          <p>{message}</p>
        </section>
        {children}
      </div>
      <footer class="claim-challenge-footer">
        {onReward && <Primary reducedMotion={reducedMotion} decoration={rewardEffect} onClick={onReward}>Lihat hadiah tim</Primary>}
        <button class="claim-challenge-quiet claim-challenge-outline" type="button" onClick={onReturn}>Lanjut ke peta</button>
      </footer>
    </div>
  );
}
