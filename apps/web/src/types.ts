export type Stage = 'lobby' | 'opening' | 'initial' | 'debate' | 'ending' | 'result' | 'closed';

export type Stance = 'affirmative' | 'negative' | 'undecided';

export type ConnectionMode = 'connecting' | 'live' | 'offline' | 'demo';

export type Side = Exclude<Stance, 'undecided'>;

export interface EventInfo {
  id: string;
  title: string;
  seriesName: string;
  venue: string;
  joinCode: string;
  stage: Stage;
  lockEndsAt: string | null;
}

export interface HostEventSummary {
  id: string;
  title: string;
  topic: string;
  stage: Stage;
  phase: string;
  createdAt: string;
  updatedAt: string;
  participantCount: number;
  onlineCount: number;
  isCurrent: boolean;
}

export interface HostEventCollection {
  currentEventId: string;
  events: HostEventSummary[];
}

export interface HostEventMutation extends HostEventCollection {
  snapshot: LiveSnapshot;
}

export interface CreateHostEventInput {
  title: string;
  topic: string;
}

export interface Counts {
  affirmative: number;
  negative: number;
  undecided: number;
  online: number;
  initialUnaligned: number;
}

export interface Conversion {
  affirmative: number;
  negative: number;
}

export interface RoundInfo {
  id: string;
  number: number;
  speaker: string;
  side: Side;
  status: 'idle' | 'speaking' | 'complete';
  startedAt: string | null;
  change: {
    affirmative: number;
    negative: number;
  };
}

export interface Speaker {
  id: string;
  name: string;
  side: Side;
}

export interface Barrage {
  id: string;
  nickname: string;
  content: string;
  side: Side | null;
  createdAt: string;
  status: 'visible' | 'hidden';
}

export interface AudienceState {
  nickname: string;
  stance: Stance;
  muted: boolean;
}

export interface ResultInfo {
  winner: Side | 'draw';
  decidedBy: 'conversion' | 'popularity' | 'draw';
}

export interface LiveSnapshot {
  version: number;
  event: EventInfo;
  counts: Counts;
  conversion: Conversion;
  round: RoundInfo | null;
  speakers: Speaker[];
  barrages: Barrage[];
  audience: AudienceState;
  result: ResultInfo | null;
}

export interface LiveActions {
  setStage: (stage: Stage) => Promise<boolean>;
  activateEvent: (eventId: string) => Promise<boolean>;
  createEvent: (input: CreateHostEventInput) => Promise<boolean>;
  configureEvent: (topic: string) => Promise<void>;
  changeStance: (stance: Side) => Promise<void>;
  sendBarrage: (content: string) => Promise<boolean>;
  deleteBarrage: (id: string) => Promise<void>;
  banAudience: (nickname: string) => Promise<void>;
  startRound: (speaker: string, side: Side) => Promise<void>;
  configureSpeakers: (speakers: Speaker[]) => Promise<void>;
  endRound: () => Promise<void>;
  beginEnding: () => Promise<boolean>;
  undoEnding: () => Promise<boolean>;
  finalize: () => Promise<boolean>;
  closeEvent: () => Promise<boolean>;
}
