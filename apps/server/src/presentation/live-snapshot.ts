import type { EventSnapshot, PublicParticipant, PublicRound } from '../domain/types.js';

type ClientStage =
  | 'lobby'
  | 'opening'
  | 'initial'
  | 'debate'
  | 'ending'
  | 'result'
  | 'result_reveal'
  | 'ended';

function clientStage(phase: EventSnapshot['event']['phase']): ClientStage {
  switch (phase) {
    case 'opening':
      return 'opening';
    case 'initial_voting':
      return 'initial';
    case 'debating':
      return 'debate';
    case 'ending_countdown':
      return 'ending';
    case 'result_reveal':
      return 'result_reveal';
    case 'ended':
      return 'ended';
    default:
      return 'lobby';
  }
}

function clientRound(round: PublicRound | null, number: number) {
  if (!round) return null;
  return {
    id: round.id,
    number,
    speaker: round.speakerName,
    side: round.speakerSide,
    status: round.endedAt ? ('complete' as const) : ('speaking' as const),
    startedAt: round.startedAt,
    change: {
      affirmative: round.snapshot?.delta.affirmative ?? 0,
      negative: round.snapshot?.delta.negative ?? 0,
    },
  };
}

/** Maps the authority model to the already implemented three-client view contract. */
export function toLiveSnapshot(snapshot: EventSnapshot, participant?: PublicParticipant) {
  const latestRound = snapshot.activeRound ?? snapshot.rounds.at(-1) ?? null;
  return {
    version: snapshot.event.version,
    event: {
      id: snapshot.event.id,
      title: snapshot.event.topic,
      topic: snapshot.event.topic,
      seriesName: snapshot.event.title,
      venue: '现场主舞台',
      joinCode: snapshot.event.id.toUpperCase(),
      stage: clientStage(snapshot.event.phase),
      phase: snapshot.event.phase,
      lockEndsAt: snapshot.ending?.deadlineAt ?? null,
    },
    counts: {
      affirmative: snapshot.counts.affirmative,
      negative: snapshot.counts.negative,
      undecided: snapshot.counts.uncommitted,
      online: snapshot.onlineCount,
      initialUnaligned: snapshot.conversion.withoutInitialStance,
    },
    conversion: {
      affirmative: snapshot.conversion.affirmativeNet,
      negative: snapshot.conversion.negativeNet,
    },
    round: clientRound(latestRound, latestRound ? snapshot.rounds.findIndex((round) => round.id === latestRound.id) + 1 : 0),
    speakers: snapshot.speakers.map((speaker) => ({ ...speaker })),
    barrages: snapshot.barrages.map((barrage) => ({
      id: barrage.id,
      nickname: barrage.nickname,
      content: barrage.content,
      side: barrage.side,
      createdAt: barrage.createdAt,
      status: 'visible' as const,
    })),
    audience: {
      nickname: participant?.nickname ?? '现场观众',
      stance: participant?.currentStance === 'uncommitted' || !participant ? 'undecided' : participant.currentStance,
      muted: participant?.muted ?? false,
    },
    result: snapshot.finalResult
      ? {
          winner: snapshot.finalResult.winner,
          decidedBy:
            snapshot.finalResult.decidedBy === 'net_conversion'
              ? ('conversion' as const)
              : snapshot.finalResult.decidedBy === 'final_popularity'
                ? ('popularity' as const)
                : ('draw' as const),
        }
      : null,
  };
}
