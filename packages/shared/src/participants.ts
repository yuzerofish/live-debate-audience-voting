import { failure, isValidTimestamp, success } from "./result";
import type {
  DebateActivity,
  DomainResult,
  Participant,
  Stance,
  StanceChange,
  StanceCountDelta,
  StanceCounts,
  Timestamp,
} from "./types";

const ZERO_DELTA: StanceCountDelta = Object.freeze({
  affirmative: 0,
  negative: 0,
  uncommitted: 0,
});

export function createParticipant(
  id: string,
  joinedAt: Timestamp,
): Participant {
  if (id.trim().length === 0) {
    throw new TypeError("Participant id must not be empty");
  }
  if (!isValidTimestamp(joinedAt)) {
    throw new TypeError("joinedAt must be a non-negative finite timestamp");
  }

  return {
    id,
    joinedAt,
    currentStance: "uncommitted",
    initialStance: null,
    lastStanceChangedAt: null,
  };
}

export function emptyStanceCounts(): StanceCounts {
  return { affirmative: 0, negative: 0, uncommitted: 0 };
}

export function countStances(
  participants: Iterable<Pick<Participant, "currentStance">>,
): StanceCounts {
  const counts = { affirmative: 0, negative: 0, uncommitted: 0 };

  for (const participant of participants) {
    counts[participant.currentStance] += 1;
  }

  return counts;
}

export function isVotingOpen(activity: Pick<DebateActivity, "phase">): boolean {
  return (
    activity.phase === "initial_voting" ||
    activity.phase === "debating" ||
    activity.phase === "ending_countdown"
  );
}

export function changeParticipantStance(
  activity: Pick<DebateActivity, "phase" | "endingCountdown">,
  participant: Participant,
  targetStance: Stance,
  changedAt: Timestamp,
): DomainResult<StanceChange> {
  if (
    !isVotingOpen(activity) ||
    (activity.phase === "ending_countdown" &&
      (activity.endingCountdown === null ||
        changedAt >= activity.endingCountdown.endsAt))
  ) {
    return failure(
      "voting_closed",
      `Stance changes are not allowed during phase ${activity.phase}`,
    );
  }
  if (targetStance === "uncommitted") {
    return failure(
      "uncommitted_not_allowed",
      "A participant may switch sides but may not return to uncommitted",
    );
  }
  if (!isValidTimestamp(changedAt) || changedAt < participant.joinedAt) {
    return failure(
      "invalid_timestamp",
      "changedAt must not be earlier than joinedAt",
    );
  }

  const previousStance = participant.currentStance;
  if (previousStance === targetStance) {
    return success({
      participant,
      changed: false,
      previousStance,
      currentStance: targetStance,
      countDelta: ZERO_DELTA,
    });
  }

  const delta = { affirmative: 0, negative: 0, uncommitted: 0 };
  delta[previousStance] -= 1;
  delta[targetStance] += 1;

  return success({
    participant: {
      ...participant,
      currentStance: targetStance,
      lastStanceChangedAt: changedAt,
    },
    changed: true,
    previousStance,
    currentStance: targetStance,
    countDelta: delta,
  });
}
