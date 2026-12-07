import type { ClaimTeamChallenge, ClaimTeamChallengeStep, ClaimTeamLandmarkDefinition, GeoCoordinate, KelanaEditAction } from "@kelana-ria/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { fetchMapConfig } from "./map-config";
import { MAX_BOUNDARY_VERTICES, roundCoord, validBoundaryCoord, validateBoundaryPolygon } from "./studio-boundary-editor";
import type { StudioMapEditorHandle, StudioMapUpdate } from "./studio-map-editor";
import type { StudioStep, StudioTeamDraftRecord } from "./studio-types";

type Props = {
  record: StudioTeamDraftRecord;
  editable: boolean;
  showAnswers: boolean;
  step: StudioStep;
  focusLandmark?: string;
  onChange: (record: StudioTeamDraftRecord) => void;
  onOpenKelanaEdit?: (input: { scope: "object" | "batch"; targetIds: string[]; action?: KelanaEditAction; prompt?: string }) => void;
};

function TextField({ label, value, onValue, multiline = false, id }: {
  label: string; value: string; onValue: (value: string) => void; multiline?: boolean; id?: string;
}) {
  return <label class="rb-field">{label}{multiline
    ? <textarea id={id} rows={2} value={value} onInput={event => onValue(event.currentTarget.value)} />
    : <input id={id} value={value} onInput={event => onValue(event.currentTarget.value)} />}</label>;
}

function NumberField({ label, value, onValue, step = "1", min, max }: {
  label: string; value: number; onValue: (value: number) => void; step?: string; min?: number; max?: number;
}) {
  return <label class="rb-field">{label}<input type="number" value={value} step={step} min={min} max={max} onChange={event => {
    const field = event.currentTarget;
    if (field.validity.valid && Number.isFinite(field.valueAsNumber)) onValue(field.valueAsNumber);
    else field.value = String(value);
  }} /></label>;
}

function CoordinateFields({ value, onValue }: { value: GeoCoordinate; onValue: (value: GeoCoordinate) => void }) {
  return <div class="rb-grid-2">
    <NumberField label="Lintang" value={value.latitude} step="any" min={-90} max={90}
      onValue={latitude => onValue({ latitude, longitude: value.longitude })} />
    <NumberField label="Bujur" value={value.longitude} step="any" min={-180} max={180}
      onValue={longitude => onValue({ latitude: value.latitude, longitude })} />
  </div>;
}

function StageActions({ previous, next, editable }: { previous: 1 | 2; next: 3 | 4; editable: boolean }) {
  return <div class="studio-stage-actions">
    <button type="button" class="studio-tool" data-step={previous}>{previous === 1 ? "← Draf & Info" : "← Peta & Lokasi"}</button>
    {editable && <button type="button" class="secondary" data-action="save-claim-editor">Simpan draf</button>}
    <button type="button" class="primary" data-step={next}>{next === 3 ? "Aturan & Kartu →" : "Validasi & Ajukan →"}</button>
  </div>;
}

function updateRecord(props: Props, update: (record: StudioTeamDraftRecord) => void) {
  if (!props.editable) return;
  const draft = structuredClone(props.record);
  update(draft);
  props.onChange(draft);
}

function ClaimTeamMap(props: Props) {
  const { record, editable, step, focusLandmark } = props;
  const { snapshot, pack } = record;
  const [target, select] = useState("");
  const [mode, setMode] = useState<"select" | "move" | "boundary">("select");
  const [vertex, setVertex] = useState<number | null>(null);
  const [visited, setVisited] = useState(step === 2);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const editor = useRef<StudioMapEditorHandle | undefined>(undefined);
  const point = target === "" ? snapshot.startPoint : pack.geography.landmarks.find(item => item.id === target);
  const boundary = snapshot.boundaryPolygon;
  const boundaryIssue = validateBoundaryPolygon(boundary, record)[0];

  useEffect(() => { if (step === 2) setVisited(true); }, [step]);
  useEffect(() => {
    if (step === 2 && focusLandmark && pack.geography.landmarks.some(item => item.id === focusLandmark)) select(focusLandmark);
  }, [step, focusLandmark]);

  function setCoordinate(id: string, coordinate: GeoCoordinate) {
    if (!validBoundaryCoord(coordinate)) return;
    updateRecord(props, draft => {
      if (id === "") {
        const start = draft.snapshot.startPoint;
        draft.snapshot.startPoint = { ...start, ...roundCoord(coordinate), id: start.id || "start" };
        return;
      }
      const landmark = draft.pack.geography.landmarks.find(item => item.id === id);
      if (!landmark) return;
      Object.assign(landmark, roundCoord(coordinate));
      landmark.fieldVerified = false;
      delete landmark.fieldVerifiedAt;
      delete landmark.gpsVerifiedProximityMeters;
    });
  }

  function writeBoundary(next: GeoCoordinate[], selectedVertex: number | null) {
    if (next.length > MAX_BOUNDARY_VERTICES || !next.every(validBoundaryCoord)) return;
    setVertex(selectedVertex);
    updateRecord(props, draft => { draft.snapshot.boundaryPolygon = next.map(roundCoord); });
  }

  const settings: StudioMapUpdate = {
    record, editable, mode, selectedTarget: point?.id ? { id: point.id, kind: target === "" ? "start" : "landmark" } : null,
    boundaryPreview: mode === "boundary" ? { points: boundary, vertex, invalid: Boolean(boundaryIssue) } : undefined,
    onSelectTarget: item => {
      if (item.kind === "start") select("");
      if (item.kind === "landmark") select(item.id);
    },
    onMoveTarget: (item, coordinate) => setCoordinate(item.kind === "start" ? "" : item.id, coordinate),
    onMapClick: coordinate => {
      if (mode === "boundary") writeBoundary([...boundary, coordinate], boundary.length);
      if (mode === "move") {
        setCoordinate(target, coordinate);
        setMode("select");
      }
    },
    onSelectBoundaryVertex: setVertex,
    onMoveBoundaryVertex: (index, coordinate) => writeBoundary(boundary.map((curr, i) => i === index ? coordinate : curr), index),
    onInsertBoundaryVertex: (index, coordinate) => writeBoundary([...boundary.slice(0, index + 1), coordinate, ...boundary.slice(index + 1)], index + 1),
    onRemoveBoundaryVertex: index => writeBoundary(boundary.filter((_, i) => i !== index), null),
  };
  const current = useRef(settings);
  useLayoutEffect(() => {
    current.current = settings;
    editor.current?.update(settings);
  });
  useEffect(() => {
    if (!visited || !box.current) return;
    const controller = new AbortController();
    const container = box.current;
    void Promise.all([fetchMapConfig(controller.signal), import("./studio-map-editor")]).then(([config, { mountStudioMapEditor }]) => {
      if (!controller.signal.aborted) editor.current = mountStudioMapEditor({
        ...current.current, config, container, onSelectPoiCandidate: () => {}, onError: () => setFailed(true),
      });
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); editor.current?.destroy(); };
  }, [visited]);

  function addLandmark() {
    const id = `landmark-${crypto.randomUUID()}`;
    updateRecord(props, draft => {
      const origin = draft.snapshot.startPoint.id ? draft.snapshot.startPoint : draft.snapshot.boundaryPolygon[0];
      draft.pack.geography.landmarks.push({
        id, name: `Landmark ${draft.pack.geography.landmarks.length + 1}`, accessNotes: "", publicHours: "",
        latitude: origin?.latitude ?? -6.175, longitude: origin?.longitude ?? 106.827, transitSummary: "", source: "manual",
      });
    });
    select(id);
    setMode("select");
  }

  function editLandmark(update: Partial<ClaimTeamLandmarkDefinition>) {
    updateRecord(props, draft => {
      const landmark = draft.pack.geography.landmarks.find(item => item.id === target);
      if (landmark) Object.assign(landmark, update);
    });
  }

  const landmark = target === "" ? undefined : pack.geography.landmarks.find(item => item.id === target);
  return <div class="studio-step-frame" hidden={step !== 2}>
    <div class="studio-step-scroll studio-team-map-workspace">
      <section class="rb-card studio-team-map" aria-label="Peta area permainan">
        <div class="rb-actions">
          <button type="button" class="secondary" onClick={() => editor.current?.recenter()} disabled={failed}>Pusatkan peta</button>
          {editable && point && <button type="button" class="secondary" onClick={() => setMode(mode === "move" ? "select" : "move")}>
            {mode === "move" ? "Batal pilih lokasi" : "Pilih lokasi di peta"}
          </button>}
          {editable && <button type="button" class="secondary" onClick={() => setMode(mode === "boundary" ? "select" : "boundary")}>
            {mode === "boundary" ? "Selesai menempatkan sudut" : "Gambar batas area"}
          </button>}
        </div>
        {mode === "move" && <p role="status">Pilih titik di peta untuk lokasi ini.</p>}
        {mode === "boundary" && <p role="status">Pilih titik di peta untuk menambah sudut.</p>}
        {failed && <p role="status">Peta belum tersedia. Gunakan daftar dan kolom koordinat.</p>}
        <div ref={box} class="studio-team-map-host" data-testid="studio-claim-map" hidden={failed} />
      </section>
      <div class="studio-team-map-inspector">
        <section class="rb-card">
          <h4>Lokasi</h4>
          <label class="rb-field">Lokasi yang dipilih
            <select value={point ? target : ""} onChange={event => {
              select(event.currentTarget.value);
              setMode("select");
            }}>
              <option value="">Titik mulai</option>
              {pack.geography.landmarks.map(item => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}
            </select>
          </label>
          {editable && <button type="button" class="secondary" onClick={addLandmark}>Tambah landmark</button>}
          {point && <fieldset disabled={!editable}>
            <TextField id="st-team-location-name" label={landmark ? "Nama landmark" : "Nama titik mulai"} value={point.name}
              onValue={name => landmark ? editLandmark({ name }) : updateRecord(props, draft => { draft.snapshot.startPoint.name = name; })} />
            <CoordinateFields value={point} onValue={value => setCoordinate(target, value)} />
            <TextField label="Catatan akses" multiline value={point.accessNotes} onValue={accessNotes => landmark
              ? editLandmark({ accessNotes }) : updateRecord(props, draft => { draft.snapshot.startPoint.accessNotes = accessNotes; })} />
            {landmark && <>
              <TextField label="Jam buka" value={landmark.publicHours} onValue={publicHours => editLandmark({ publicHours })} />
              <TextField label="Akses perjalanan" value={landmark.transitSummary} onValue={transitSummary => editLandmark({ transitSummary })} />
              <TextField label="Catatan verifikasi lapangan" multiline value={landmark.fieldVerificationNote ?? ""}
                onValue={fieldVerificationNote => editLandmark({ fieldVerificationNote })} />
              <label class="rb-field studio-team-check">
                <input type="checkbox" checked={landmark.fieldVerified === true} onChange={event => editLandmark({
                  fieldVerified: event.currentTarget.checked,
                  fieldVerifiedAt: event.currentTarget.checked ? new Date().toISOString().slice(0, 10) : undefined,
                })} /> Terverifikasi di lapangan
              </label>
              {editable && <button type="button" class="secondary" onClick={() => {
                updateRecord(props, draft => {
                  draft.pack.geography.landmarks = draft.pack.geography.landmarks.filter(item => item.id !== target);
                });
                select("");
              }}>Hapus landmark</button>}
            </>}
          </fieldset>}
        </section>
        <section class="rb-card" id="st-team-boundary" tabIndex={-1}>
          <h4>Batas area</h4>
          <p>{boundaryIssue?.message ?? `${boundary.length} sudut tersusun.`}</p>
          <fieldset disabled={!editable}>
            {boundary.map((coordinate, index) => <fieldset class="studio-team-vertex" key={index}>
              <legend>Sudut {index + 1}</legend>
              <CoordinateFields value={coordinate}
                onValue={value => writeBoundary(boundary.map((item, i) => i === index ? value : item), index)} />
              {editable && <button type="button" class="studio-tool" onClick={() => writeBoundary(boundary.filter((_, i) => i !== index), null)}>
                Hapus sudut {index + 1}
              </button>}
            </fieldset>)}
            {editable && <button type="button" class="secondary" disabled={boundary.length >= MAX_BOUNDARY_VERTICES} onClick={() => {
              const origin = boundary.at(-1) ?? (snapshot.startPoint.id ? snapshot.startPoint : { latitude: -6.175, longitude: 106.827 });
              writeBoundary([...boundary, { latitude: origin.latitude, longitude: origin.longitude }], boundary.length);
            }}>Tambah sudut</button>}
          </fieldset>
        </section>
      </div>
    </div>
    <StageActions previous={1} next={3} editable={editable} />
  </div>;
}

function newChallengeStep(primitive: ClaimTeamChallengeStep["primitive"], prompt = ""): ClaimTeamChallengeStep {
  if (primitive === "observation_mcq") return { primitive, prompt, choices: [{ id: "a", label: "" }, { id: "b", label: "" }], correctChoiceId: "a" };
  if (primitive === "observation_input") return { primitive, prompt, inputMode: "text", acceptedAnswers: [] };
  return { primitive, prompt };
}

function ChallengeStepFields({ value, onValue, showAnswers }: {
  value: ClaimTeamChallengeStep; onValue: (step: ClaimTeamChallengeStep) => void; showAnswers: boolean;
}) {
  return <>
    <label class="rb-field">Jenis langkah<select value={value.primitive} onChange={event => {
      onValue(newChallengeStep(event.currentTarget.value as ClaimTeamChallengeStep["primitive"], value.prompt));
    }}>
      <option value="observation_mcq">Pilihan ganda</option>
      <option value="observation_input">Jawaban teks atau angka</option>
      <option value="photo_proof">Bukti foto</option>
    </select></label>
    <TextField label="Instruksi" multiline value={value.prompt} onValue={prompt => onValue({ ...value, prompt })} />
    {value.primitive === "observation_mcq" && <>
      {value.choices.map((choice, index) => <div class="rb-actions studio-team-choice" key={choice.id}>
        <TextField label={`Pilihan ${index + 1}`} value={choice.label}
          onValue={label => onValue({ ...value, choices: value.choices.map(item => item.id === choice.id ? { ...item, label } : item) })} />
        <button type="button" class="studio-tool" disabled={value.choices.length <= 2} onClick={() => {
          const choices = value.choices.filter(item => item.id !== choice.id);
          onValue({ ...value, choices, correctChoiceId: value.correctChoiceId === choice.id ? choices[0].id : value.correctChoiceId });
        }}>Hapus pilihan {index + 1}</button>
      </div>)}
      <button type="button" class="secondary" onClick={() => onValue({
        ...value, choices: [...value.choices, { id: crypto.randomUUID(), label: "" }],
      })}>Tambah pilihan</button>
      {showAnswers && <label class="rb-field">Jawaban benar<select value={value.correctChoiceId}
        onChange={event => onValue({ ...value, correctChoiceId: event.currentTarget.value })}>
        {value.choices.map((choice, index) => <option key={choice.id} value={choice.id}>{choice.label || `Pilihan ${index + 1}`}</option>)}
      </select></label>}
    </>}
    {value.primitive === "observation_input" && showAnswers && <>
      <label class="rb-field">Format jawaban<select value={value.inputMode} onChange={event => {
        const inputMode = event.currentTarget.value === "number" ? "number" : "text";
        onValue({ ...value, inputMode, numericRange: inputMode === "text" ? undefined : value.numericRange });
      }}><option value="text">Teks</option><option value="number">Angka</option></select></label>
      <label class="rb-field">Jawaban diterima (satu per baris)
        <textarea rows={2} defaultValue={value.acceptedAnswers?.join("\n") ?? ""} onChange={event => {
          const acceptedAnswers = event.currentTarget.value.split("\n").map(answer => answer.trim()).filter(Boolean);
          onValue({ ...value, acceptedAnswers: acceptedAnswers.length || !value.numericRange ? acceptedAnswers : undefined });
        }} />
      </label>
      {value.inputMode === "number" && <>
        <label class="studio-team-check"><input type="checkbox" checked={Boolean(value.numericRange)} onChange={event =>
          onValue({ ...value, numericRange: event.currentTarget.checked ? { min: 0, max: 0 } : undefined,
            acceptedAnswers: event.currentTarget.checked && !value.acceptedAnswers?.length ? undefined : value.acceptedAnswers })} />
          Terima rentang angka
        </label>
        {value.numericRange && <div class="rb-grid-2">
          <NumberField label="Angka minimum" step="any" value={value.numericRange.min}
            onValue={min => onValue({ ...value, numericRange: { min, max: value.numericRange!.max } })} />
          <NumberField label="Angka maksimum" step="any" value={value.numericRange.max}
            onValue={max => onValue({ ...value, numericRange: { min: value.numericRange!.min, max } })} />
        </div>}
      </>}
    </>}
  </>;
}

function ClaimTeamRules(props: Props) {
  const { editable, record, focusLandmark } = props;
  const { geography, session } = record.pack;
  const [target, select] = useState(focusLandmark ?? "");
  useEffect(() => { if (focusLandmark) select(focusLandmark); }, [focusLandmark]);
  const landmark = geography.landmarks.find(item => item.id === target) ?? geography.landmarks[0];
  const challenge = landmark?.challenge;
  function updateChallenge(value: ClaimTeamChallenge) {
    updateRecord(props, draft => {
      const selected = draft.pack.geography.landmarks.find(item => item.id === landmark?.id);
      if (selected) selected.challenge = value;
    });
  }
  return <div class="studio-step-frame">
    <div class="studio-step-scroll">
      <section class="rb-card" id="st-team-rules" tabIndex={-1}>
        <h4>Aturan tim dan dek</h4>
        <fieldset disabled={!editable} class="rb-grid-2">
          {([
            ["minTeams", "Tim minimum", 2], ["maxTeams", "Tim maksimum", 2],
            ["minTeamSize", "Pemain minimum per tim", 1], ["maxTeamSize", "Pemain maksimum per tim", 1],
          ] as const).map(([key, label, min]) => <NumberField key={key} label={label} min={min} value={session[key]}
            onValue={value => updateRecord(props, draft => { draft.pack.session[key] = value; })} />)}
          <NumberField label="Durasi permainan (menit)" min={1} value={session.durationMs / 60_000}
            onValue={duration => updateRecord(props, draft => { draft.pack.session.durationMs = duration * 60_000; })} />
          <label class="rb-field">Kepemilikan landmark<select value={session.ownershipPolicy ?? "contestable"} onChange={event => {
            const value = event.currentTarget.value;
            updateRecord(props, draft => { draft.pack.session.ownershipPolicy = value === "first-claim" ? value : "contestable"; });
          }}><option value="contestable">Bisa direbut</option><option value="first-claim">Klaim pertama</option></select></label>
          <label class="rb-field">Paket kartu<select value={session.tacticalDeckPreset ?? "standard"} onChange={event => {
            const value = event.currentTarget.value;
            updateRecord(props, draft => { draft.pack.session.tacticalDeckPreset = value === "no-fog-or-shields" ? value : "standard"; });
          }}><option value="standard">Standar · 60 kartu</option><option value="no-fog-or-shields">Tanpa Fog atau Shield · 49 kartu</option></select></label>
          <label class="rb-field">Titik mulai tim<select value={session.startPolicy ?? "shared"} onChange={event => {
            const value = event.currentTarget.value;
            updateRecord(props, draft => { draft.pack.session.startPolicy = value === "dispersed" ? value : undefined; });
          }}><option value="shared">Bersama</option><option value="dispersed">Terpisah</option></select></label>
          <label class="rb-field">Hadiah tantangan<select value={session.rewardPolicy ?? "standard"} onChange={event => {
            const value = event.currentTarget.value;
            updateRecord(props, draft => { draft.pack.session.rewardPolicy = value === "extended-effort" ? value : "standard"; });
          }}><option value="standard">Standar</option><option value="extended-effort">Upaya panjang</option></select></label>
        </fieldset>
      </section>
      <section class="rb-card" id="st-team-challenges" tabIndex={-1}>
        <h4>Tantangan landmark</h4>
        {landmark ? <>
          <label class="rb-field">Landmark<select value={landmark.id} onChange={event => select(event.currentTarget.value)}>
            {geography.landmarks.map(item => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}
          </select></label>
          {editable && props.onOpenKelanaEdit && (
            <div class="kai-inline-trigger" data-testid="kelana-team-inline-ai">
              <button
                type="button"
                class="studio-tool"
                data-testid="kelana-refine-selected-btn"
                onClick={() => props.onOpenKelanaEdit!({
                  scope: "object",
                  targetIds: [landmark.id],
                  action: "improve_observation",
                  prompt: `Ubah tantangan ${landmark.name} agar membutuhkan observasi fisik langsung di ruang publik aman.`,
                })}
              >
                ✦ Sempurnakan dengan Kelana AI
              </button>
              {geography.landmarks.length > 1 && (
                <button
                  type="button"
                  class="studio-tool"
                  data-testid="kelana-batch-edit-btn"
                  onClick={() => props.onOpenKelanaEdit!({
                    scope: "batch",
                    targetIds: geography.landmarks.map(item => item.id),
                    action: "fix_trivia",
                    prompt: "Ubah semua soal hafalan jarak jauh menjadi observasi fisik di lokasi.",
                  })}
                >
                  Edit batch ({geography.landmarks.length})
                </button>
              )}
            </div>
          )}
          {challenge ? <fieldset disabled={!editable} key={landmark.id}>
            <TextField label="Pengantar tantangan" value={challenge.narrativeHook ?? ""} multiline
              onValue={narrativeHook => updateChallenge({ ...challenge, narrativeHook: narrativeHook || undefined })} />
            <div class="rb-grid-2">
              <NumberField label="Batas waktu (detik)" value={challenge.timeLimitMs / 1000} min={1}
                onValue={seconds => updateChallenge({ ...challenge, timeLimitMs: seconds * 1000 })} />
              <NumberField label="Upaya (menit)" value={challenge.effortMinutes} min={1}
                onValue={effortMinutes => updateChallenge({ ...challenge, effortMinutes })} />
            </div>
            <TextField label="Penjelasan penemuan" value={challenge.learningExplanation ?? ""} multiline
              onValue={learningExplanation => updateChallenge({ ...challenge, learningExplanation: learningExplanation || undefined })} />
            <TextField label="Alamat gambar (opsional)" value={challenge.imageUrl ?? ""}
              onValue={imageUrl => updateChallenge({ ...challenge, imageUrl: imageUrl || undefined })} />
            {challenge.steps.map((value, index) => <fieldset class="studio-team-vertex" key={index}>
              <legend>Langkah {index + 1}</legend>
              <ChallengeStepFields value={value} showAnswers={props.showAnswers} onValue={replacement => updateChallenge({
                ...challenge, steps: challenge.steps.map((item, i) => i === index ? replacement : item),
              })} />
              {editable && <button type="button" class="studio-tool" onClick={() => updateChallenge({
                ...challenge, steps: challenge.steps.filter((_, i) => index !== i),
              })}>Hapus langkah {index + 1}</button>}
            </fieldset>)}
            {editable && <button type="button" class="secondary" onClick={() => updateChallenge({
              ...challenge, steps: [...challenge.steps, newChallengeStep("observation_mcq")],
            })}>Tambah langkah</button>}
          </fieldset> : editable ? <button type="button" class="secondary" onClick={() => updateChallenge({
            timeLimitMs: 180_000, effortMinutes: 3, steps: [newChallengeStep("observation_mcq")],
          })}>Tambah tantangan</button> : <p>Belum ada tantangan.</p>}
        </> : <p>Tambahkan landmark di Peta &amp; Lokasi.</p>}
      </section>
    </div>
    <StageActions previous={2} next={4} editable={editable} />
  </div>;
}

export function ClaimTeamAuthoring(props: Props) {
  return <>
    <ClaimTeamMap {...props} />
    {props.step === 3 && <ClaimTeamRules {...props} />}
  </>;
}
