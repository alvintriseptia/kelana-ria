import type {
  SeekEngineQuestion,
  SeekEngineRoomView,
  SeekPublicBoard,
} from "@kelana-ria/contracts";
import type { Signal } from "@preact/signals";
import type { PreparedPhoto } from "../photo-capture";
import { PhotoCaptureWidget } from "../ui/PhotoCaptureWidget";
import { SeekDeadline, SeekQuestionArt, SeekSlotAlert } from "./SeekShared";
import { objectiveChoices, questionNames, rewardLabel, seekTimeWib, type SeekInlineError } from "./types";

export function SeekIncomingQuestion({
  room,
  question,
  selectedAnswer,
  pois,
  referenceName,
  photoDraft,
  inlineError,
  busy,
  clockNowSig,
  onChooseAnswer,
  onSubmitAnswer,
  onSelectPhotoFile,
  onClearPhoto,
  onSubmitPhoto,
}: {
  room: SeekEngineRoomView;
  question: SeekEngineQuestion;
  selectedAnswer: string;
  pois: SeekPublicBoard["pois"];
  referenceName?: string;
  photoDraft: { prepared: PreparedPhoto | null; processing: boolean; uploading: boolean } | null;
  inlineError: SeekInlineError;
  busy: boolean;
  clockNowSig: Signal<number>;
  onChooseAnswer: (answerCode: string) => void;
  onSubmitAnswer: (questionId: string) => void;
  onSelectPhotoFile: (file: File | undefined) => void;
  onClearPhoto: () => void;
  onSubmitPhoto: (questionId: string) => void;
}) {
  const answer = question.privateComputedAnswer;
  const choices: [string, string][] =
    question.family === "photo"
      ? []
      : question.family === "tentacles"
        ? [
            ["outside", "Di luar radius"],
            ...(answer?.overlay.type === "voronoi"
              ? answer.overlay.candidatePoiIds.map((id): [string, string] => [
                  id,
                  pois.find((poi) => poi.id === id)?.name ?? id,
                ])
              : []),
            ...(answer?.code.includes("|") ? [[answer.code, answer.label] as [string, string]] : []),
          ]
        : objectiveChoices[question.family];

  return (
    <>
      <div class="sg-detail-title">
        <SeekQuestionArt family={question.family} />
        <div>
          <h2 id="sg-panel-title" tabIndex={-1}>
            Jawab {questionNames[question.family]}
          </h2>
          <p>{question.label} · {referenceName ?? "Acuan GPS pencari"} · {seekTimeWib(question.askedAt)}</p>
        </div>
      </div>
      <p class="sg-time-band sg-time-band--response" data-augmented-ui="tr-clip bl-clip border"><span>Waktu menjawab</span>
        <SeekDeadline deadline={question.deadline} clockNowSig={clockNowSig} /></p>

      {question.prompt && question.prompt !== question.label && <p>{question.prompt}</p>}
      {question.family === "radar" && question.radarRadiusMeters !== undefined && !question.prompt &&
        <p>Apakah titik sembunyimu berada di dalam radius {question.radarRadiusMeters.toLocaleString("id-ID")} m?</p>}

      <p class="sg-reward-note">{rewardLabel(question.drawBatches)}</p>

      {question.family === "photo" ? (
        <>
          <PhotoCaptureWidget
            inputId="sg-clue-photo"
            targetAttrName="data-sg-photo"
            targetId={question.id}
            prepared={photoDraft?.prepared}
            processing={photoDraft?.processing}
            disabled={busy}
            hintText="Foto tempat umum. Hindari orang yang dapat dikenali (otomatis diperkecil < 2 MB)."
            previewAlt="Pratinjau foto petunjuk"
            onSelectFile={onSelectPhotoFile}
            onClear={onClearPhoto}
          />
          <button
            type="button"
            class="sg-main"
            data-press-spark data-action="answer-photo"
            data-qid={question.id}
            disabled={busy || photoDraft?.processing || !photoDraft?.prepared}
            onClick={() => onSubmitPhoto(question.id)}
          >
            {photoDraft?.uploading ? "Mengunggah…" : "Kirim foto"}
          </button>
        </>
      ) : (
        <>
          <div class="sg-picks" role="group" aria-label="Jawaban">
            {choices.map(([code, label]) => (
              <button
                key={code}
                type="button"
                class="sg-pick"
                data-action="choose-answer"
                data-answer={code}
                aria-pressed={selectedAnswer === code ? "true" : "false"}
                disabled={busy}
                onClick={() => onChooseAnswer(code)}
              >
                {label}
              </button>
            ))}
          </div>
          {selectedAnswer && answer && (
            <p
              class="sg-answer-check"
              data-correct={selectedAnswer === answer.code ? "true" : "false"}
              role="status"
            >
              {selectedAnswer === answer.code
                ? "✓ Jawaban cocok dengan peta"
                : "✕ Jawaban belum cocok dengan peta"}
            </p>
          )}
          <button
            type="button"
            class="sg-main"
            data-press-spark data-action="answer-pending"
            data-qid={question.id}
            disabled={busy || !answer || selectedAnswer !== answer.code}
            onClick={() => onSubmitAnswer(question.id)}
          >
            Kirim jawaban
          </button>
        </>
      )}

      <SeekSlotAlert error={inlineError} slot="answer-photo" />
      <SeekSlotAlert error={inlineError} slot="answer-field" />

    </>
  );
}
