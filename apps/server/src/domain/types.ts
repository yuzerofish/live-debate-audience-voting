import type { ActivityPhase, CommittedStance, Stance as SharedStance } from '@debate/shared';

export type Stance = CommittedStance;
export type CurrentStance = SharedStance;
export type EventPhase = ActivityPhase;
export type Winner = Stance | 'draw';
export type LiveEventStage = 'lobby' | 'opening' | 'initial' | 'debate' | 'ending' | 'result' | 'closed';

export function eventPhaseToLiveStage(phase: EventPhase): LiveEventStage {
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
      return 'result';
    case 'ended':
      return 'closed';
    default:
      return 'lobby';
  }
}

export interface Counts {
  affirmative: number;
  negative: number;
  uncommitted: number;
  effective: number;
  total: number;
}

export interface Conversion {
  affirmativeGained: number;
  affirmativeLost: number;
  affirmativeNet: number;
  negativeGained: number;
  negativeLost: number;
  negativeNet: number;
  eligibleAudience: number;
  withoutInitialStance: number;
}

export interface ParticipantRecord {
  id: string;
  token: string;
  nickname: string;
  currentStance: CurrentStance;
  joinedAt: string;
  joinedAfterInitialLock: boolean;
  muted: boolean;
  connectionIds: Set<string>;
  lastSeenAt: string;
  barrageTimestamps: number[];
}

export interface InitialSnapshot {
  lockedAt: string;
  counts: Counts;
  baselineByParticipantId: Map<string, CurrentStance>;
}

export interface RoundMetrics {
  counts: Counts;
  conversion: Conversion;
}

export interface RoundSnapshot extends RoundMetrics {
  capturedAt: string;
  delta: {
    affirmative: number;
    negative: number;
    affirmativeNet: number;
    negativeNet: number;
  };
}

export interface RoundRecord {
  id: string;
  speakerName: string;
  speakerSide: Stance;
  startedAt: string;
  endedAt: string | null;
  startMetrics: RoundMetrics;
  snapshot: RoundSnapshot | null;
}

export interface BarrageRecord {
  id: string;
  participantId: string;
  nickname: string;
  content: string;
  side: Stance | null;
  createdAt: string;
  deletedAt: string | null;
}

export interface SpeakerRecord {
  id: string;
  name: string;
  side: Stance;
}

export interface EndingState {
  startedAt: string;
  deadlineAt: string;
}

export interface FinalResult {
  lockedAt: string;
  counts: Counts;
  conversion: Conversion;
  winner: Winner;
  decidedBy: 'net_conversion' | 'final_popularity' | 'draw';
}

export interface IdempotencyRecord {
  targetStance: Stance;
  result: VoteResult;
}

export interface BarrageIdempotencyRecord {
  content: string;
  barrageId: string;
  createdAtMs: number;
}

export interface EventRecord {
  id: string;
  title: string;
  topic: string;
  affirmativeLabel: string;
  negativeLabel: string;
  phase: EventPhase;
  version: number;
  createdAt: string;
  updatedAt: string;
  participantsByToken: Map<string, ParticipantRecord>;
  participantsById: Map<string, ParticipantRecord>;
  idempotency: Map<string, IdempotencyRecord>;
  barrageIdempotency: Map<string, BarrageIdempotencyRecord>;
  initialSnapshot: InitialSnapshot | null;
  rounds: RoundRecord[];
  activeRoundId: string | null;
  speakers: SpeakerRecord[];
  barrages: BarrageRecord[];
  ending: EndingState | null;
  finalResult: FinalResult | null;
}

export interface EventSummary {
  id: string;
  title: string;
  topic: string;
  phase: EventPhase;
  stage: LiveEventStage;
  createdAt: string;
  updatedAt: string;
  participantCount: number;
  onlineCount: number;
  isCurrent: boolean;
}

export interface PublicParticipant {
  id: string;
  token: string;
  nickname: string;
  currentStance: CurrentStance;
  joinedAfterInitialLock: boolean;
  eligibleForConversion: boolean;
  muted: boolean;
}

export interface PublicRound {
  id: string;
  speakerName: string;
  speakerSide: Stance;
  startedAt: string;
  endedAt: string | null;
  snapshot: RoundSnapshot | null;
}

export interface EventSnapshot {
  event: {
    id: string;
    title: string;
    topic: string;
    affirmativeLabel: string;
    negativeLabel: string;
    phase: EventPhase;
    version: number;
    updatedAt: string;
  };
  counts: Counts;
  conversion: Conversion;
  onlineCount: number;
  initialSnapshot: Omit<InitialSnapshot, 'baselineByParticipantId'> & { eligibleAudience: number } | null;
  activeRound: PublicRound | null;
  rounds: PublicRound[];
  speakers: SpeakerRecord[];
  barrages: BarrageRecord[];
  ending: EndingState | null;
  finalResult: FinalResult | null;
}

export interface VoteResult {
  participantId: string;
  stance: Stance;
  previousStance: CurrentStance;
  changed: boolean;
  version: number;
}

export interface JoinResult {
  token: string;
  participant: PublicParticipant;
  snapshot: EventSnapshot;
}

export interface ServiceClock {
  now(): Date;
}
