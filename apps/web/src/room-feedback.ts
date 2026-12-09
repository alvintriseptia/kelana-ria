import type { RoomActivityKind, SeekDeckHiderView } from "@kelana-ria/contracts";
import type { GameCue } from "./game-feedback";
import type { ClaimRoomPayload } from "./claim/types";
import type { SeekRoomPayload } from "./seek/types";

export const activityCue = {
  role: "notice",
  release: "confirm",
  question: "notice",
  answer: "confirm",
  "photo-clue": "confirm",
  "question-closed": "warn",
  draw: "draw",
  card: "card",
  curse: "warn",
  "turn-complete": "result",
  "round-start": "result",
  claim: "result",
  lock: "result",
  steal: "result",
  zone: "result",
  proof: "notice",
  vulnerable: "notice",
  "round-complete": "result",
} satisfies Record<RoomActivityKind, GameCue>;

export function seekStateCues(previous: SeekRoomPayload, next: SeekRoomPayload) {
  const before = previous.room;
  const room = next.room;
  const cues = new Set<GameCue>();
  const priorSeat = before.seats.find(seat => seat.seatId === before.seatId);
  const seat = room.seats.find(seat => seat.seatId === room.seatId);
  if (seat && priorSeat && (seat.ready !== priorSeat.ready || (seat.startVerifiedUntil && !priorSeat.startVerifiedUntil) ||
      (seat.regrouped && !priorSeat.regrouped) || seat.name !== priorSeat.name)) cues.add("confirm");
  const roster = (view: typeof room) => view.seats.map(player => player.seatId).join(":");
  if (room.phase === "lobby" && (roster(before) !== roster(room) || before.turnOrder.join(":") !== room.turnOrder.join(":"))) cues.add("notice");
  if (before.turnNumber !== room.turnNumber || before.role !== room.role) return cues;
  if (room.outcome) return cues; // The committed turn/round feed covers the outcome.

  const oldQuestions = new Map(before.questions.map(question => [question.id, question.status]));
  if (room.role === "seeker" && room.questions.some(question => question.askedBySeatId === room.seatId && !oldQuestions.has(question.id))) {
    cues.add("confirm");
  }
  if ((room.thermometerStart && !before.thermometerStart) ||
      (room.seekerPosition?.seatId === room.seatId && room.seekerPosition.at !== before.seekerPosition?.at)) cues.add("confirm");
  if (room.role === "seeker" && room.deductionResetAt && room.deductionResetAt !== before.deductionResetAt) cues.add("notice");

  const oldCurses = previous.deck.activeCurses;
  const newCurses = next.deck.activeCurses;
  if (oldCurses.some(curse => !newCurses.some(current => current.curseInstanceId === curse.curseInstanceId))) cues.add("confirm");
  if (newCurses.some(curse => curse.pendingPhoto && !oldCurses.some(old => old.curseInstanceId === curse.curseInstanceId &&
      old.pendingPhoto?.photoId === curse.pendingPhoto?.photoId))) cues.add("notice");
  if (oldCurses.some(curse => curse.pendingPhoto && newCurses.some(current => current.curseInstanceId === curse.curseInstanceId && !current.pendingPhoto))) {
    cues.add("warn");
  }
  if (next.deck.triggeredTraps.some(trap => !previous.deck.triggeredTraps.some(old => old.trapId === trap.trapId))) cues.add("result");
  if (room.role !== "hider") return cues;

  const oldDeck = previous.deck as SeekDeckHiderView;
  const deck = next.deck as SeekDeckHiderView;
  if (before.phase === "head_start" && room.phase === "seeking") cues.add("confirm");
  if (room.ownAnchorStationId && (room.ownAnchorStationId !== before.ownAnchorStationId || room.deductionResetAt !== before.deductionResetAt)) {
    cues.add("confirm");
  }
  if (room.hiderOutOfZone !== before.hiderOutOfZone) {
    if (room.hiderOutOfZone) cues.add("warn");
    else if (before.hiderOutOfZone) cues.add("confirm");
  }
  if (room.questions.some(question => question.status === "answered" && oldQuestions.get(question.id) !== "answered")) cues.add("confirm");
  if (oldDeck.activeDraw && oldDeck.activeDraw.cards[0]?.instanceId !== deck.activeDraw?.cards[0]?.instanceId) {
    const kept = oldDeck.activeDraw.cards.some(card => deck.hand.some(held => held.instanceId === card.instanceId));
    cues.add(kept ? "card" : "warn");
  }
  if (oldDeck.hand.some(card => !deck.hand.some(held => held.instanceId === card.instanceId))) cues.add("card");
  return cues;
}

export function legacyClaimStateCues(previous: ClaimRoomPayload, next: ClaimRoomPayload) {
  const before = previous.room;
  const room = next.room;
  const cues = new Set<GameCue>();
  if (room.outcome) return cues;
  const priorSeat = before.seats.find(seat => seat.seatId === before.seatId);
  const seat = room.seats.find(seat => seat.seatId === room.seatId);
  if (seat && priorSeat && (seat.ready !== priorSeat.ready || seat.name !== priorSeat.name || room.teamId !== before.teamId)) cues.add("confirm");
  if (room.phase === "lobby" && room.seats.length !== before.seats.length) cues.add("notice");
  const attempt = room.ownActiveAttempt;
  const previousAttempt = before.ownActiveAttempt;
  if (attempt && (attempt.landmarkId !== previousAttempt?.landmarkId || attempt.currentStep !== previousAttempt.currentStep ||
      attempt.timedStartedAt !== previousAttempt.timedStartedAt || attempt.chosenTier !== previousAttempt.chosenTier ||
      attempt.pendingPhoto?.photoId !== previousAttempt.pendingPhoto?.photoId)) cues.add("confirm");
  if (room.ownLearningExplanation && JSON.stringify(before.ownLearningExplanation) !== JSON.stringify(room.ownLearningExplanation)) cues.add("confirm");
  if (Object.entries(room.ownCooldowns).some(([id, at]) => at > (before.ownCooldowns[id] ?? 0))) cues.add("warn");
  if (room.ownClaimReward?.offerId && room.ownClaimReward.offerId !== before.ownClaimReward?.offerId) cues.add("draw");
  if (before.ownClaimReward && !room.ownClaimReward && before.ownHand.length === room.ownHand.length) cues.add("notice");
  if (before.activeCurses.some(curse => !room.activeCurses.some(current => current.castAt === curse.castAt && current.targetSeatId === curse.targetSeatId))) {
    cues.add("confirm");
  }
  return cues;
}
