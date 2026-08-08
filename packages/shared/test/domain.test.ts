import { describe, expect, it } from "vitest";
import {
  END_COUNTDOWN_MS,
  calculateFinalResult,
  cancelActivityEnd,
  changeParticipantStance,
  completeActivity,
  createDebateActivity,
  createParticipant,
  endSpeechRound,
  finalizeActivityEnd,
  lockInitialVotes,
  openInitialVoting,
  requestActivityEnd,
  startSpeechRound,
  startOpening,
  transitionActivity,
  type DebateActivity,
  type Participant,
  type Stance,
} from "../src";

function valueOf<T>(result: { ok: true; value: T } | { ok: false }): T {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("Expected a successful domain result");
  return result.value;
}

function vote(
  activity: DebateActivity,
  participant: Participant,
  stance: Stance,
  at: number,
): Participant {
  return valueOf(
    changeParticipantStance(activity, participant, stance, at),
  ).participant;
}

function activityWithInitialVoting(): DebateActivity {
  const lobby = createDebateActivity({
    id: "show-1",
    topic: "AI 会让人更自由吗？",
    createdAt: 0,
  });
  const opening = valueOf(startOpening(lobby, 1));
  return valueOf(
    openInitialVoting(opening, 2),
  );
}

function lock(
  participants: readonly Participant[],
): { activity: DebateActivity; participants: readonly Participant[] } {
  const activity = activityWithInitialVoting();
  const result = valueOf(lockInitialVotes(activity, participants, 10));
  return { activity: result.activity, participants: result.participants };
}

describe("stance changes", () => {
  it("treats a repeated click on the current side as a no-op", () => {
    const activity = activityWithInitialVoting();
    const participant = vote(
      activity,
      createParticipant("p1", 0),
      "affirmative",
      2,
    );

    const repeated = valueOf(
      changeParticipantStance(activity, participant, "affirmative", 3),
    );

    expect(repeated.changed).toBe(false);
    expect(repeated.participant).toBe(participant);
    expect(repeated.countDelta).toEqual({
      affirmative: 0,
      negative: 0,
      uncommitted: 0,
    });
  });

  it("switches sides without creating an extra effective vote", () => {
    const activity = activityWithInitialVoting();
    const initial = vote(
      activity,
      createParticipant("p1", 0),
      "affirmative",
      2,
    );

    const switched = valueOf(
      changeParticipantStance(activity, initial, "negative", 3),
    );

    expect(switched.participant.currentStance).toBe("negative");
    expect(switched.countDelta).toEqual({
      affirmative: -1,
      negative: 1,
      uncommitted: 0,
    });
  });

  it("never allows a participant to return to uncommitted", () => {
    const activity = activityWithInitialVoting();
    const participant = vote(
      activity,
      createParticipant("p1", 0),
      "affirmative",
      2,
    );

    const result = changeParticipantStance(
      activity,
      participant,
      "uncommitted",
      3,
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "uncommitted_not_allowed",
        message: "A participant may switch sides but may not return to uncommitted",
      },
    });
  });
});

describe("initial snapshot and scoring", () => {
  it("keeps initial snapshot immutable after later side switches", () => {
    const initialActivity = activityWithInitialVoting();
    const p1 = vote(initialActivity, createParticipant("p1", 0), "affirmative", 2);
    const locked = valueOf(lockInitialVotes(initialActivity, [p1], 10));

    const switched = vote(locked.activity, locked.participants[0]!, "negative", 11);

    expect(locked.snapshot.counts).toEqual({
      affirmative: 1,
      negative: 0,
      uncommitted: 0,
    });
    expect(locked.snapshot.participantStances.p1).toBe("affirmative");
    expect(switched.initialStance).toBe("affirmative");
  });

  it("excludes late and initially uncommitted participants from conversion", () => {
    const initialActivity = activityWithInitialVoting();
    const initialAffirmative = vote(
      initialActivity,
      createParticipant("initial-a", 0),
      "affirmative",
      2,
    );
    const initiallyUncommitted = createParticipant("initial-u", 3);
    const locked = valueOf(
      lockInitialVotes(
        initialActivity,
        [initialAffirmative, initiallyUncommitted],
        10,
      ),
    );
    const late = createParticipant("late", 11);
    const votedInitialUncommitted = vote(
      locked.activity,
      locked.participants[1]!,
      "negative",
      12,
    );
    const votedLate = vote(locked.activity, late, "negative", 12);

    const result = calculateFinalResult(
      locked.snapshot,
      [locked.participants[0]!, votedInitialUncommitted, votedLate],
      20,
    );

    expect(locked.snapshot.eligibleForConversion).toBe(1);
    expect(result.conversion).toEqual({
      affirmative: { gained: 0, lost: 0, net: 0 },
      negative: { gained: 0, lost: 0, net: 0 },
    });
    expect(result.counts).toEqual({
      affirmative: 1,
      negative: 2,
      uncommitted: 0,
    });
    expect(result.winner).toBe("negative");
    expect(result.decidedBy).toBe("final_popularity");
  });

  it("uses net conversion as the formal winning rule", () => {
    const initialActivity = activityWithInitialVoting();
    const affirmative = vote(
      initialActivity,
      createParticipant("a", 0),
      "affirmative",
      2,
    );
    const negative = vote(
      initialActivity,
      createParticipant("n", 0),
      "negative",
      2,
    );
    const locked = valueOf(
      lockInitialVotes(initialActivity, [affirmative, negative], 10),
    );
    const converted = vote(
      locked.activity,
      locked.participants[0]!,
      "negative",
      11,
    );

    const result = calculateFinalResult(
      locked.snapshot,
      [converted, locked.participants[1]!],
      20,
    );

    expect(result.conversion.negative).toEqual({ gained: 1, lost: 0, net: 1 });
    expect(result.conversion.affirmative).toEqual({ gained: 0, lost: 1, net: -1 });
    expect(result.winner).toBe("negative");
    expect(result.decidedBy).toBe("net_conversion");
  });

  it("uses final popularity only when net conversion is tied", () => {
    const initialActivity = activityWithInitialVoting();
    const affirmative = vote(
      initialActivity,
      createParticipant("a", 0),
      "affirmative",
      2,
    );
    const negative = vote(
      initialActivity,
      createParticipant("n", 0),
      "negative",
      2,
    );
    const locked = valueOf(
      lockInitialVotes(initialActivity, [affirmative, negative], 10),
    );
    const lateAffirmative = vote(
      locked.activity,
      createParticipant("late-a", 11),
      "affirmative",
      12,
    );

    const result = calculateFinalResult(
      locked.snapshot,
      [...locked.participants, lateAffirmative],
      20,
    );

    expect(result.conversion.affirmative.net).toBe(0);
    expect(result.conversion.negative.net).toBe(0);
    expect(result.winner).toBe("affirmative");
    expect(result.decidedBy).toBe("final_popularity");
  });

  it("declares a draw when conversion and final popularity are tied", () => {
    const initialActivity = activityWithInitialVoting();
    const affirmative = vote(
      initialActivity,
      createParticipant("a", 0),
      "affirmative",
      2,
    );
    const negative = vote(
      initialActivity,
      createParticipant("n", 0),
      "negative",
      2,
    );
    const locked = valueOf(
      lockInitialVotes(initialActivity, [affirmative, negative], 10),
    );

    const result = calculateFinalResult(
      locked.snapshot,
      locked.participants,
      20,
    );

    expect(result.winner).toBe("draw");
    expect(result.decidedBy).toBe("draw");
  });
});

describe("10-second end state machine", () => {
  it("supports undo, locks at result reveal, then ends without recalculating", () => {
    const { activity } = lock([]);
    const participant = createParticipant("during-countdown", 1);
    const participants = [participant];
    const ending = valueOf(requestActivityEnd(activity, 100));

    expect(ending.phase).toBe("ending_countdown");
    expect(ending.endingCountdown?.endsAt).toBe(100 + END_COUNTDOWN_MS);
    expect(
      changeParticipantStance(
        ending,
        participant,
        "affirmative",
        100 + END_COUNTDOWN_MS - 1,
      ).ok,
    ).toBe(true);
    const atDeadline = changeParticipantStance(
      ending,
      participant,
      "affirmative",
      100 + END_COUNTDOWN_MS,
    );
    expect(atDeadline.ok).toBe(false);
    if (!atDeadline.ok) expect(atDeadline.error.code).toBe("voting_closed");
    expect(finalizeActivityEnd(ending, participants, 10_099).ok).toBe(false);

    const restored = valueOf(cancelActivityEnd(ending, 101));
    expect(restored.phase).toBe("debating");
    expect(restored.endingCountdown).toBeNull();

    const endingAgain = valueOf(requestActivityEnd(restored, 200));
    const revealed = valueOf(
      finalizeActivityEnd(endingAgain, participants, 200 + END_COUNTDOWN_MS),
    );
    expect(revealed.phase).toBe("result_reveal");
    expect(revealed.finalResult?.winner).toBe("draw");

    const lateVote = changeParticipantStance(
      revealed,
      createParticipant("too-late", 1),
      "affirmative",
      200 + END_COUNTDOWN_MS + 1,
    );
    expect(lateVote.ok).toBe(false);
    if (!lateVote.ok) expect(lateVote.error.code).toBe("voting_closed");

    const lockedResult = revealed.finalResult;
    const ended = valueOf(
      completeActivity(revealed, 200 + END_COUNTDOWN_MS + 2),
    );
    expect(ended.phase).toBe("ended");
    expect(ended.finalResult).toBe(lockedResult);
    expect(
      finalizeActivityEnd(ended, participants, 200 + END_COUNTDOWN_MS + 3).ok,
    ).toBe(false);
  });
});

describe("activity phase sequence", () => {
  it("follows the seven frozen phases through the command reducer", () => {
    let activity = createDebateActivity({
      id: "phase-show",
      topic: "阶段是否清晰？",
      createdAt: 0,
    });
    let participants: readonly Participant[] = [];
    const phases = [activity.phase];

    const commands = [
      { type: "start_opening", at: 1 },
      { type: "open_initial_voting", at: 2 },
      { type: "lock_initial_votes", at: 3 },
      { type: "request_end", at: 4 },
      { type: "reveal_result", at: 4 + END_COUNTDOWN_MS },
      { type: "complete_activity", at: 5 + END_COUNTDOWN_MS },
    ] as const;

    for (const command of commands) {
      const transition = valueOf(
        transitionActivity(activity, command, participants),
      );
      activity = transition.activity;
      participants = transition.participants;
      phases.push(activity.phase);
    }

    expect(phases).toEqual([
      "lobby",
      "opening",
      "initial_voting",
      "debating",
      "ending_countdown",
      "result_reveal",
      "ended",
    ]);
  });

  it("does not allow initial voting to skip the opening phase", () => {
    const lobby = createDebateActivity({
      id: "show-without-opening",
      topic: "不能跳过开场",
      createdAt: 0,
    });

    const result = openInitialVoting(lobby, 1);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("invalid_phase");
  });
});

describe("speech rounds", () => {
  it("allows only one active round and stores the end-of-round delta", () => {
    const initialActivity = activityWithInitialVoting();
    const initialAffirmative = vote(
      initialActivity,
      createParticipant("a", 0),
      "affirmative",
      2,
    );
    const initialNegative = vote(
      initialActivity,
      createParticipant("n", 0),
      "negative",
      2,
    );
    const locked = valueOf(
      lockInitialVotes(
        initialActivity,
        [initialAffirmative, initialNegative],
        10,
      ),
    );
    const speaking = valueOf(
      startSpeechRound(
        locked.activity,
        "round-1",
        { name: "正方一辩", side: "affirmative" },
        11,
      ),
    );

    const overlapping = startSpeechRound(
      speaking,
      "round-2",
      { name: "反方一辩", side: "negative" },
      12,
    );
    expect(overlapping.ok).toBe(false);
    if (!overlapping.ok) expect(overlapping.error.code).toBe("active_round_exists");

    const converted = vote(
      speaking,
      locked.participants[1]!,
      "affirmative",
      13,
    );
    const endedRound = valueOf(
      endSpeechRound(
        speaking,
        [locked.participants[0]!, converted],
        14,
      ),
    );

    expect(endedRound.currentRound).toBeNull();
    expect(endedRound.completedRounds[0]?.snapshot).toMatchObject({
      counts: { affirmative: 2, negative: 0, uncommitted: 0 },
      changeSincePreviousSnapshot: {
        affirmative: 1,
        negative: -1,
        uncommitted: 0,
      },
      conversion: {
        affirmative: { gained: 1, lost: 0, net: 1 },
        negative: { gained: 0, lost: 1, net: -1 },
      },
    });
  });
});
