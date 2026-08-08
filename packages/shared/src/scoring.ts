import { countStances } from "./participants";
import type {
  ConversionResult,
  FinalResult,
  InitialVoteSnapshot,
  Participant,
  ResultDecision,
  StanceCounts,
  Timestamp,
  WinningSide,
} from "./types";

export interface WinnerDecision {
  readonly winner: WinningSide;
  readonly decidedBy: ResultDecision;
}

export function calculateNetConversion(
  initialSnapshot: InitialVoteSnapshot,
  participants: readonly Participant[],
): ConversionResult {
  const currentById = new Map(
    participants.map((participant) => [participant.id, participant.currentStance]),
  );
  let affirmativeGained = 0;
  let affirmativeLost = 0;
  let negativeGained = 0;
  let negativeLost = 0;

  for (const [participantId, initialStance] of Object.entries(
    initialSnapshot.participantStances,
  )) {
    if (initialStance === "uncommitted") {
      continue;
    }

    // Missing rows are treated as unchanged: disconnecting never withdraws a vote.
    const currentStance = currentById.get(participantId) ?? initialStance;
    if (currentStance === initialStance || currentStance === "uncommitted") {
      continue;
    }

    if (currentStance === "affirmative") {
      affirmativeGained += 1;
      negativeLost += 1;
    } else {
      negativeGained += 1;
      affirmativeLost += 1;
    }
  }

  return {
    affirmative: {
      gained: affirmativeGained,
      lost: affirmativeLost,
      net: affirmativeGained - affirmativeLost,
    },
    negative: {
      gained: negativeGained,
      lost: negativeLost,
      net: negativeGained - negativeLost,
    },
  };
}

export function decideWinner(
  conversion: ConversionResult,
  finalCounts: StanceCounts,
): WinnerDecision {
  if (conversion.affirmative.net !== conversion.negative.net) {
    return conversion.affirmative.net > conversion.negative.net
      ? { winner: "affirmative", decidedBy: "net_conversion" }
      : { winner: "negative", decidedBy: "net_conversion" };
  }

  if (finalCounts.affirmative !== finalCounts.negative) {
    return finalCounts.affirmative > finalCounts.negative
      ? { winner: "affirmative", decidedBy: "final_popularity" }
      : { winner: "negative", decidedBy: "final_popularity" };
  }

  return { winner: "draw", decidedBy: "draw" };
}

export function calculateFinalResult(
  initialSnapshot: InitialVoteSnapshot,
  participants: readonly Participant[],
  lockedAt: Timestamp,
): FinalResult {
  const counts = countStances(participants);
  const conversion = calculateNetConversion(initialSnapshot, participants);
  const decision = decideWinner(conversion, counts);

  return {
    lockedAt,
    counts,
    conversion,
    ...decision,
  };
}
