export const COMMITTED_STANCES = ["affirmative", "negative"] as const;
export type CommittedStance = (typeof COMMITTED_STANCES)[number];

export const STANCES = [...COMMITTED_STANCES, "uncommitted"] as const;
export type Stance = (typeof STANCES)[number];

export type ParticipantId = string;
export type ActivityId = string;
export type Timestamp = number;

export interface StanceCounts {
  readonly affirmative: number;
  readonly negative: number;
  readonly uncommitted: number;
}

export interface StanceCountDelta {
  readonly affirmative: number;
  readonly negative: number;
  readonly uncommitted: number;
}

export interface Participant {
  readonly id: ParticipantId;
  readonly joinedAt: Timestamp;
  readonly currentStance: Stance;
  /** null means the participant was not captured by an initial snapshot. */
  readonly initialStance: Stance | null;
  readonly lastStanceChangedAt: Timestamp | null;
}

export interface InitialVoteSnapshot {
  readonly activityId: ActivityId;
  readonly lockedAt: Timestamp;
  readonly counts: StanceCounts;
  readonly eligibleForConversion: number;
  /** Includes everyone present at lock time, including uncommitted participants. */
  readonly participantStances: Readonly<Record<ParticipantId, Stance>>;
}

export interface SideConversion {
  readonly gained: number;
  readonly lost: number;
  readonly net: number;
}

export interface ConversionResult {
  readonly affirmative: SideConversion;
  readonly negative: SideConversion;
}

export type WinningSide = CommittedStance | "draw";
export type ResultDecision = "net_conversion" | "final_popularity" | "draw";

export interface FinalResult {
  readonly lockedAt: Timestamp;
  readonly counts: StanceCounts;
  readonly conversion: ConversionResult;
  readonly winner: WinningSide;
  readonly decidedBy: ResultDecision;
}

export interface RoundSnapshot {
  readonly capturedAt: Timestamp;
  readonly counts: StanceCounts;
  readonly conversion: ConversionResult;
  readonly changeSincePreviousSnapshot: StanceCountDelta;
}

export interface RoundSpeaker {
  readonly id?: string;
  readonly name: string;
  readonly side: CommittedStance;
}

export interface SpeechRound {
  readonly id: string;
  readonly speaker: RoundSpeaker;
  readonly startedAt: Timestamp;
  readonly endedAt: Timestamp | null;
  readonly snapshot: RoundSnapshot | null;
}

export type ActivityPhase =
  | "lobby"
  | "opening"
  | "initial_voting"
  | "debating"
  | "ending_countdown"
  | "result_reveal"
  | "ended";

export interface EndCountdown {
  readonly requestedAt: Timestamp;
  readonly endsAt: Timestamp;
}

export interface DebateActivity {
  readonly id: ActivityId;
  readonly topic: string;
  readonly phase: ActivityPhase;
  readonly createdAt: Timestamp;
  readonly updatedAt: Timestamp;
  readonly version: number;
  readonly initialSnapshot: InitialVoteSnapshot | null;
  readonly currentRound: SpeechRound | null;
  readonly completedRounds: readonly SpeechRound[];
  readonly endingCountdown: EndCountdown | null;
  readonly finalResult: FinalResult | null;
}

export type DomainErrorCode =
  | "invalid_phase"
  | "voting_closed"
  | "uncommitted_not_allowed"
  | "active_round_exists"
  | "no_active_round"
  | "initial_snapshot_missing"
  | "final_result_missing"
  | "countdown_not_elapsed"
  | "countdown_elapsed"
  | "invalid_timestamp";

export interface DomainError {
  readonly code: DomainErrorCode;
  readonly message: string;
}

export type DomainResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: DomainError };

export interface StanceChange {
  readonly participant: Participant;
  readonly changed: boolean;
  readonly previousStance: Stance;
  readonly currentStance: Stance;
  /** Safe to apply to aggregate counters in the same server transaction. */
  readonly countDelta: StanceCountDelta;
}

export interface InitialVoteLock {
  readonly activity: DebateActivity;
  readonly participants: readonly Participant[];
  readonly snapshot: InitialVoteSnapshot;
}

export type ActivityCommand =
  | { readonly type: "start_opening"; readonly at: Timestamp }
  | { readonly type: "open_initial_voting"; readonly at: Timestamp }
  | { readonly type: "lock_initial_votes"; readonly at: Timestamp }
  | {
      readonly type: "start_speech_round";
      readonly at: Timestamp;
      readonly roundId: string;
      readonly speaker: RoundSpeaker;
    }
  | { readonly type: "end_speech_round"; readonly at: Timestamp }
  | { readonly type: "request_end"; readonly at: Timestamp }
  | { readonly type: "cancel_end"; readonly at: Timestamp }
  | { readonly type: "reveal_result"; readonly at: Timestamp }
  /** Compatibility command. It now locks and reveals the result, but does not end the activity. */
  | { readonly type: "finalize_end"; readonly at: Timestamp }
  | { readonly type: "complete_activity"; readonly at: Timestamp };

export interface ActivityTransition {
  readonly activity: DebateActivity;
  readonly participants: readonly Participant[];
}
