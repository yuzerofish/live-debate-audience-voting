import { countStances } from "./participants";
import { failure, isValidTimestamp, success } from "./result";
import { calculateFinalResult, calculateNetConversion } from "./scoring";
import type {
  ActivityCommand,
  ActivityTransition,
  DebateActivity,
  DomainResult,
  InitialVoteLock,
  InitialVoteSnapshot,
  Participant,
  RoundSpeaker,
  SpeechRound,
  StanceCountDelta,
  Timestamp,
} from "./types";

export const END_COUNTDOWN_MS = 10_000;

export interface CreateActivityInput {
  readonly id: string;
  readonly topic: string;
  readonly createdAt: Timestamp;
}

export function createDebateActivity(
  input: CreateActivityInput,
): DebateActivity {
  if (input.id.trim().length === 0) {
    throw new TypeError("Activity id must not be empty");
  }
  if (input.topic.trim().length === 0) {
    throw new TypeError("Activity topic must not be empty");
  }
  if (!isValidTimestamp(input.createdAt)) {
    throw new TypeError("createdAt must be a non-negative finite timestamp");
  }

  return {
    id: input.id,
    topic: input.topic,
    phase: "lobby",
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    version: 0,
    initialSnapshot: null,
    currentRound: null,
    completedRounds: [],
    endingCountdown: null,
    finalResult: null,
  };
}

function validateTransitionTime<T>(
  activity: DebateActivity,
  at: Timestamp,
): DomainResult<T> | null {
  if (!isValidTimestamp(at) || at < activity.updatedAt) {
    return failure(
      "invalid_timestamp",
      "Transition timestamp must not move activity time backwards",
    );
  }
  return null;
}

function moveActivity(
  activity: DebateActivity,
  at: Timestamp,
  changes: Partial<DebateActivity>,
): DebateActivity {
  return {
    ...activity,
    ...changes,
    updatedAt: at,
    version: activity.version + 1,
  };
}

export function openInitialVoting(
  activity: DebateActivity,
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "opening") {
    return failure(
      "invalid_phase",
      `Initial voting can only open after opening, not ${activity.phase}`,
    );
  }

  return success(moveActivity(activity, at, { phase: "initial_voting" }));
}

export function startOpening(
  activity: DebateActivity,
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "lobby") {
    return failure(
      "invalid_phase",
      `Opening can only start from lobby, not ${activity.phase}`,
    );
  }

  return success(moveActivity(activity, at, { phase: "opening" }));
}

export function captureInitialVoteSnapshot(
  activityId: string,
  participants: readonly Participant[],
  lockedAt: Timestamp,
): { snapshot: InitialVoteSnapshot; participants: readonly Participant[] } {
  if (!isValidTimestamp(lockedAt)) {
    throw new TypeError("lockedAt must be a non-negative finite timestamp");
  }
  const counts = countStances(participants);
  const participantStances: Record<string, Participant["currentStance"]> = {};

  for (const participant of participants) {
    participantStances[participant.id] = participant.currentStance;
  }

  return {
    snapshot: {
      activityId,
      lockedAt,
      counts,
      eligibleForConversion: counts.affirmative + counts.negative,
      participantStances,
    },
    participants: participants.map((participant) => ({
      ...participant,
      initialStance: participant.currentStance,
    })),
  };
}

export function lockInitialVotes(
  activity: DebateActivity,
  participants: readonly Participant[],
  at: Timestamp,
): DomainResult<InitialVoteLock> {
  const invalidTime = validateTransitionTime<InitialVoteLock>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "initial_voting") {
    return failure(
      "invalid_phase",
      `Initial votes can only be locked during initial voting, not ${activity.phase}`,
    );
  }

  const capture = captureInitialVoteSnapshot(activity.id, participants, at);
  const nextActivity = moveActivity(activity, at, {
    phase: "debating",
    initialSnapshot: capture.snapshot,
  });

  return success({
    activity: nextActivity,
    participants: capture.participants,
    snapshot: capture.snapshot,
  });
}

export function startSpeechRound(
  activity: DebateActivity,
  roundId: string,
  speaker: RoundSpeaker,
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "debating") {
    return failure(
      "invalid_phase",
      `Speech rounds can only start while debating, not ${activity.phase}`,
    );
  }
  if (activity.currentRound !== null) {
    return failure(
      "active_round_exists",
      "End the active speech round before starting another",
    );
  }
  if (roundId.trim().length === 0 || speaker.name.trim().length === 0) {
    throw new TypeError("Round id and speaker name must not be empty");
  }

  const currentRound: SpeechRound = {
    id: roundId,
    speaker,
    startedAt: at,
    endedAt: null,
    snapshot: null,
  };
  return success(moveActivity(activity, at, { currentRound }));
}

function countDelta(
  current: ReturnType<typeof countStances>,
  previous: ReturnType<typeof countStances>,
): StanceCountDelta {
  return {
    affirmative: current.affirmative - previous.affirmative,
    negative: current.negative - previous.negative,
    uncommitted: current.uncommitted - previous.uncommitted,
  };
}

export function endSpeechRound(
  activity: DebateActivity,
  participants: readonly Participant[],
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "debating") {
    return failure(
      "invalid_phase",
      `Speech rounds can only end while debating, not ${activity.phase}`,
    );
  }
  if (activity.currentRound === null) {
    return failure("no_active_round", "There is no active speech round to end");
  }
  if (activity.initialSnapshot === null) {
    return failure(
      "initial_snapshot_missing",
      "A speech round cannot end without an initial snapshot",
    );
  }

  const counts = countStances(participants);
  const previousCounts =
    activity.completedRounds.at(-1)?.snapshot?.counts ??
    activity.initialSnapshot.counts;
  const completedRound: SpeechRound = {
    ...activity.currentRound,
    endedAt: at,
    snapshot: {
      capturedAt: at,
      counts,
      conversion: calculateNetConversion(activity.initialSnapshot, participants),
      changeSincePreviousSnapshot: countDelta(counts, previousCounts),
    },
  };

  return success(
    moveActivity(activity, at, {
      currentRound: null,
      completedRounds: [...activity.completedRounds, completedRound],
    }),
  );
}

export function requestActivityEnd(
  activity: DebateActivity,
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "debating") {
    return failure(
      "invalid_phase",
      `End countdown can only start while debating, not ${activity.phase}`,
    );
  }
  if (activity.currentRound !== null) {
    return failure(
      "active_round_exists",
      "End the active speech round before starting the end countdown",
    );
  }

  return success(
    moveActivity(activity, at, {
      phase: "ending_countdown",
      endingCountdown: { requestedAt: at, endsAt: at + END_COUNTDOWN_MS },
    }),
  );
}

export function cancelActivityEnd(
  activity: DebateActivity,
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "ending_countdown") {
    return failure(
      "invalid_phase",
      `Only an active end countdown can be cancelled, not ${activity.phase}`,
    );
  }
  if (
    activity.endingCountdown === null ||
    at >= activity.endingCountdown.endsAt
  ) {
    return failure(
      "countdown_elapsed",
      "The undo window has already elapsed",
    );
  }

  return success(
    moveActivity(activity, at, {
      phase: "debating",
      endingCountdown: null,
    }),
  );
}

export function revealActivityResult(
  activity: DebateActivity,
  participants: readonly Participant[],
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "ending_countdown") {
    return failure(
      "invalid_phase",
      `Only an activity in end countdown can be finalized, not ${activity.phase}`,
    );
  }
  if (
    activity.endingCountdown === null ||
    at < activity.endingCountdown.endsAt
  ) {
    return failure(
      "countdown_not_elapsed",
      "The 10-second undo window has not elapsed",
    );
  }
  if (activity.initialSnapshot === null) {
    return failure(
      "initial_snapshot_missing",
      "An activity cannot be finalized without an initial snapshot",
    );
  }

  return success(
    moveActivity(activity, at, {
      phase: "result_reveal",
      endingCountdown: null,
      finalResult: calculateFinalResult(
        activity.initialSnapshot,
        participants,
        at,
      ),
    }),
  );
}

/**
 * Compatibility entry point retained for existing callers.
 * Finalizing the countdown now enters result_reveal; call completeActivity later.
 */
export function finalizeActivityEnd(
  activity: DebateActivity,
  participants: readonly Participant[],
  at: Timestamp,
): DomainResult<DebateActivity> {
  return revealActivityResult(activity, participants, at);
}

export function completeActivity(
  activity: DebateActivity,
  at: Timestamp,
): DomainResult<DebateActivity> {
  const invalidTime = validateTransitionTime<DebateActivity>(activity, at);
  if (invalidTime) return invalidTime;
  if (activity.phase !== "result_reveal") {
    return failure(
      "invalid_phase",
      `Activity can only end after result reveal, not ${activity.phase}`,
    );
  }
  if (activity.finalResult === null) {
    return failure(
      "final_result_missing",
      "An activity cannot end before its result has been locked",
    );
  }

  // Preserve the exact locked result object; this transition is presentation-only.
  return success(moveActivity(activity, at, { phase: "ended" }));
}

export function transitionActivity(
  activity: DebateActivity,
  command: ActivityCommand,
  participants: readonly Participant[],
): DomainResult<ActivityTransition> {
  switch (command.type) {
    case "start_opening":
      return mapActivityResult(
        startOpening(activity, command.at),
        participants,
      );
    case "open_initial_voting":
      return mapActivityResult(
        openInitialVoting(activity, command.at),
        participants,
      );
    case "lock_initial_votes": {
      const result = lockInitialVotes(activity, participants, command.at);
      return result.ok
        ? success({
            activity: result.value.activity,
            participants: result.value.participants,
          })
        : result;
    }
    case "start_speech_round":
      return mapActivityResult(
        startSpeechRound(
          activity,
          command.roundId,
          command.speaker,
          command.at,
        ),
        participants,
      );
    case "end_speech_round":
      return mapActivityResult(
        endSpeechRound(activity, participants, command.at),
        participants,
      );
    case "request_end":
      return mapActivityResult(
        requestActivityEnd(activity, command.at),
        participants,
      );
    case "cancel_end":
      return mapActivityResult(
        cancelActivityEnd(activity, command.at),
        participants,
      );
    case "reveal_result":
      return mapActivityResult(
        revealActivityResult(activity, participants, command.at),
        participants,
      );
    case "finalize_end":
      return mapActivityResult(
        finalizeActivityEnd(activity, participants, command.at),
        participants,
      );
    case "complete_activity":
      return mapActivityResult(
        completeActivity(activity, command.at),
        participants,
      );
  }
}

function mapActivityResult(
  result: DomainResult<DebateActivity>,
  participants: readonly Participant[],
): DomainResult<ActivityTransition> {
  return result.ok
    ? success({ activity: result.value, participants })
    : result;
}
