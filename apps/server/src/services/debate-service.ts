import { randomUUID } from 'node:crypto';
import { DomainError, assertDomain } from '../domain/errors.js';
import { eventPhaseToLiveStage } from '../domain/types.js';
import type {
  BarrageRecord,
  Conversion,
  Counts,
  CurrentStance,
  EventPhase,
  EventRecord,
  EventSnapshot,
  EventSummary,
  FinalResult,
  JoinResult,
  ParticipantRecord,
  PublicParticipant,
  PublicRound,
  RoundMetrics,
  ServiceClock,
  SpeakerRecord,
  Stance,
  VoteResult,
} from '../domain/types.js';
import type { EventRepository } from '../repositories/event-repository.js';

export type MutationEventName =
  | 'participant:joined'
  | 'presence:changed'
  | 'vote:changed'
  | 'stage:changed'
  | 'event:configured'
  | 'round:changed'
  | 'speakers:changed'
  | 'barrage:created'
  | 'barrage:deleted'
  | 'participant:muted'
  | 'event:ending'
  | 'event:result'
  | 'event:closed'
  | 'activity:activated';

export interface MutationNotice {
  eventId: string;
  name: MutationEventName;
  payload: unknown;
  snapshot: EventSnapshot;
}

export interface DebateServiceOptions {
  endingDurationMs?: number;
  barrageWindowMs?: number;
  barrageLimit?: number;
  barrageIdempotencyTtlMs?: number;
  barrageIdempotencyLimit?: number;
  stanceIdempotencyLimit?: number;
  barrageHistoryLimit?: number;
  participantLimit?: number;
  participantActiveWindowMs?: number;
  sensitiveWords?: string[];
  presenceGraceMs?: number;
  clock?: ServiceClock;
}

interface ValidatedBarrageInput {
  content: string;
  clientMessageId: string;
}

interface BarrageMutationResult {
  barrage: BarrageRecord;
  snapshot: EventSnapshot;
  created: boolean;
}

const systemClock: ServiceClock = { now: () => new Date() };
const DEFAULT_SENSITIVE_WORDS = ['傻逼', '去死', '操你', '滚蛋'];
const NICKNAME_ADJECTIVES = ['清醒', '犀利', '淡定', '好奇', '坚定', '透明', '自由', '机智'];
const NICKNAME_ANIMALS = ['水獭', '猫头鹰', '海鸥', '火烈鸟', '刺猬', '雪豹', '白鲸', '浣熊'];

function nowIso(clock: ServiceClock): string {
  return clock.now().toISOString();
}

function createEventRecord(
  input: {
    id: string;
    title: string;
    topic: string;
    affirmativeLabel?: string;
    negativeLabel?: string;
    speakers?: SpeakerRecord[];
  },
  clock: ServiceClock,
): EventRecord {
  const now = nowIso(clock);
  return {
    id: input.id,
    title: input.title,
    topic: input.topic,
    affirmativeLabel: input.affirmativeLabel ?? '支持',
    negativeLabel: input.negativeLabel ?? '反对',
    phase: 'lobby',
    version: 1,
    createdAt: now,
    updatedAt: now,
    participantsByToken: new Map(),
    participantsById: new Map(),
    idempotency: new Map(),
    barrageIdempotency: new Map(),
    initialSnapshot: null,
    rounds: [],
    activeRoundId: null,
    speakers: input.speakers?.map((speaker) => ({ ...speaker })) ?? [],
    barrages: [],
    ending: null,
    finalResult: null,
  };
}

export function createSeedEvent(clock: ServiceClock = systemClock): EventRecord {
  return createEventRecord(
    {
      id: 'demo',
      title: '当前脱口秀场',
      topic: 'AI 会让人类变得更有创造力吗？',
      affirmativeLabel: '会，AI 是创造力放大器',
      negativeLabel: '不会，AI 会让创造趋同',
      speakers: [
        { id: 'speaker-linxiaotang', name: '林晓棠', side: 'affirmative' },
        { id: 'speaker-chenmo', name: '陈默', side: 'affirmative' },
        { id: 'speaker-zhouzihang', name: '周子航', side: 'negative' },
        { id: 'speaker-yetang', name: '叶棠', side: 'negative' },
      ],
    },
    clock,
  );
}

export interface EventCollection {
  currentEventId: string | null;
  events: EventSummary[];
}

export interface EventManagementResult extends EventCollection {
  currentEventId: string;
  snapshot: EventSnapshot;
}

export class DebateService {
  private readonly endingDurationMs: number;
  private readonly barrageWindowMs: number;
  private readonly barrageLimit: number;
  private readonly barrageIdempotencyTtlMs: number;
  private readonly barrageIdempotencyLimit: number;
  private readonly stanceIdempotencyLimit: number;
  private readonly barrageHistoryLimit: number;
  private readonly participantLimit: number;
  private readonly participantActiveWindowMs: number;
  private readonly sensitiveWords: string[];
  private readonly presenceGraceMs: number;
  private readonly clock: ServiceClock;
  private readonly listeners = new Set<(notice: MutationNotice) => void>();
  private readonly endingTimers = new Map<string, NodeJS.Timeout>();
  private activityTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly repository: EventRepository,
    options: DebateServiceOptions = {},
  ) {
    this.endingDurationMs = options.endingDurationMs ?? 10_000;
    this.barrageWindowMs = options.barrageWindowMs ?? 10_000;
    this.barrageLimit = options.barrageLimit ?? 3;
    this.barrageIdempotencyTtlMs = options.barrageIdempotencyTtlMs ?? 24 * 60 * 60 * 1_000;
    this.barrageIdempotencyLimit = options.barrageIdempotencyLimit ?? 2_000;
    this.stanceIdempotencyLimit = options.stanceIdempotencyLimit ?? 2_000;
    this.barrageHistoryLimit = options.barrageHistoryLimit ?? 1_000;
    this.participantLimit = options.participantLimit ?? 1_000;
    this.participantActiveWindowMs = options.participantActiveWindowMs ?? 30 * 60 * 1_000;
    this.presenceGraceMs = options.presenceGraceMs ?? 0;
    if (!Number.isInteger(this.barrageLimit) || this.barrageLimit < 1) {
      throw new Error('barrageLimit must be a positive integer');
    }
    if (!Number.isInteger(this.barrageIdempotencyLimit) || this.barrageIdempotencyLimit < 1) {
      throw new Error('barrageIdempotencyLimit must be a positive integer');
    }
    if (!Number.isInteger(this.stanceIdempotencyLimit) || this.stanceIdempotencyLimit < 1) {
      throw new Error('stanceIdempotencyLimit must be a positive integer');
    }
    if (!Number.isInteger(this.barrageHistoryLimit) || this.barrageHistoryLimit < 1) {
      throw new Error('barrageHistoryLimit must be a positive integer');
    }
    if (!Number.isInteger(this.participantLimit) || this.participantLimit < 1) {
      throw new Error('participantLimit must be a positive integer');
    }
    if (!Number.isFinite(this.participantActiveWindowMs) || this.participantActiveWindowMs < 60_000) {
      throw new Error('participantActiveWindowMs must be at least one minute');
    }
    if (!Number.isFinite(this.barrageIdempotencyTtlMs) || this.barrageIdempotencyTtlMs < 1) {
      throw new Error('barrageIdempotencyTtlMs must be positive');
    }
    if (!Number.isFinite(this.presenceGraceMs) || this.presenceGraceMs < 0) {
      throw new Error('presenceGraceMs must be non-negative');
    }
    this.sensitiveWords = (options.sensitiveWords ?? DEFAULT_SENSITIVE_WORDS).map((word) => word.toLowerCase());
    this.clock = options.clock ?? systemClock;
  }

  onMutation(listener: (notice: MutationNotice) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    for (const timer of this.endingTimers.values()) clearTimeout(timer);
    this.endingTimers.clear();
    this.listeners.clear();
  }

  async currentEventId(): Promise<string> {
    const eventId = await this.repository.findCurrentId();
    if (!eventId) throw new DomainError('EVENT_NOT_FOUND', '当前没有可用活动', 404);
    return eventId;
  }

  async listEvents(): Promise<EventCollection> {
    const [currentEventId, records] = await Promise.all([
      this.repository.findCurrentId(),
      this.repository.list(),
    ]);
    const events = records
      .map((event) => this.toEventSummary(event, event.id === currentEventId))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    return { currentEventId, events };
  }

  async createEvent(input: { title?: string; topic: string }): Promise<EventManagementResult> {
    const topic = input.topic.trim();
    const title = input.title?.trim() || topic;
    const topicLength = Array.from(topic).length;
    const titleLength = Array.from(title).length;
    assertDomain(topicLength >= 4 && topicLength <= 80, 'INVALID_TOPIC', '辩题需为 4–80 个字符');
    assertDomain(titleLength >= 1 && titleLength <= 60, 'INVALID_TITLE', '活动名称需为 1–60 个字符');

    return this.withActivityLock(async () => {
      let event: EventRecord | null = null;
      for (let attempt = 0; attempt < 5 && !event; attempt += 1) {
        const candidate = createEventRecord(
          { id: randomUUID().replaceAll('-', '').slice(0, 8), title, topic },
          this.clock,
        );
        try {
          await this.repository.addAndSetCurrent(candidate, (current) => this.assertActivitySwitchAllowed(current));
          event = candidate;
        } catch (error) {
          if (!(error instanceof DomainError) || error.code !== 'EVENT_ALREADY_EXISTS') throw error;
        }
      }
      if (!event) throw new DomainError('EVENT_ID_EXHAUSTED', '暂时无法生成活动编号，请重试', 503);

      const snapshot = await this.getSnapshot(event.id);
      const collection = await this.listEvents();
      this.notify(
        event.id,
        'activity:activated',
        { eventId: event.id, currentEventId: event.id },
        snapshot,
      );
      return { currentEventId: event.id, events: collection.events, snapshot };
    });
  }

  async activateEvent(eventId: string): Promise<EventManagementResult> {
    return this.withActivityLock(async () => {
      const previousEventId = await this.repository.findCurrentId();
      if (previousEventId !== eventId) {
        await this.repository.setCurrentId(eventId, (current) => this.assertActivitySwitchAllowed(current));
      }
      const snapshot = await this.getSnapshot(eventId);
      const collection = await this.listEvents();
      if (previousEventId !== eventId) {
        this.notify(eventId, 'activity:activated', { eventId, currentEventId: eventId }, snapshot);
      }
      return { currentEventId: eventId, events: collection.events, snapshot };
    });
  }

  async getSnapshot(eventId: string): Promise<EventSnapshot> {
    return this.repository.readEvent(eventId, (event) => this.toSnapshot(event));
  }

  async join(eventId: string, providedToken?: string): Promise<JoinResult> {
    const token = this.normalizeToken(providedToken);
    const outcome = await this.repository.withEvent(eventId, (event) => {
      let participant = event.participantsByToken.get(token);
      let created = false;
      if (!participant) {
        this.pruneInactiveUncommittedParticipants(event);
        assertDomain(
          this.activeParticipantCount(event) < this.participantLimit,
          'EVENT_CAPACITY_REACHED',
          '本场活动参与人数已达上限',
          429,
        );
        created = true;
        participant = this.createParticipant(event, token);
      } else {
        participant.lastSeenAt = nowIso(this.clock);
      }
      return { participant, created, snapshot: this.toSnapshot(event) };
    });

    const result: JoinResult = {
      token,
      participant: this.toPublicParticipant(
        outcome.participant,
        await this.isEligible(eventId, outcome.participant.id),
      ),
      snapshot: outcome.snapshot,
    };
    if (outcome.created) this.notify(eventId, 'participant:joined', result.participant, outcome.snapshot);
    return result;
  }

  async setPresence(eventId: string, token: string, connectionId: string, connected: boolean): Promise<void> {
    const outcome = await this.repository.withEvent(eventId, (event) => {
      const participant = this.requireParticipant(event, token);
      participant.lastSeenAt = nowIso(this.clock);
      const hadConnection = participant.connectionIds.has(connectionId);
      if (connected) participant.connectionIds.add(connectionId);
      else participant.connectionIds.delete(connectionId);
      if (hadConnection === connected) return null;
      participant.lastSeenAt = nowIso(this.clock);
      this.touch(event);
      return { participantId: participant.id, connected, snapshot: this.toSnapshot(event) };
    });
    if (outcome) this.notify(eventId, 'presence:changed', outcome, outcome.snapshot);
  }

  async setStance(
    eventId: string,
    token: string,
    targetStance: Stance,
    idempotencyKey: string,
  ): Promise<{ vote: VoteResult; snapshot: EventSnapshot }> {
    assertDomain(targetStance === 'affirmative' || targetStance === 'negative', 'INVALID_STANCE', '站队选项无效');
    assertDomain(idempotencyKey.trim().length >= 1 && idempotencyKey.length <= 128, 'INVALID_IDEMPOTENCY_KEY', '幂等键无效');

    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(
        event.phase === 'initial_voting' || event.phase === 'debating' || event.phase === 'ending_countdown',
        'VOTING_CLOSED',
        event.phase === 'ended' ? '活动已正式锁票' : '当前不在可站队阶段',
        409,
      );
      const participant = this.requireParticipant(event, token);
      const storageKey = `${participant.id}:${idempotencyKey.trim()}`;
      const existing = event.idempotency.get(storageKey);
      if (existing) {
        assertDomain(
          existing.targetStance === targetStance,
          'IDEMPOTENCY_CONFLICT',
          '同一幂等键不能用于不同的目标立场',
          409,
        );
        return { vote: existing.result, snapshot: this.toSnapshot(event), changed: false };
      }

      const previousStance = participant.currentStance;
      const changed = previousStance !== targetStance;
      if (changed) {
        participant.currentStance = targetStance;
      }
      let evicted = false;
      while (event.idempotency.size >= this.stanceIdempotencyLimit) {
        const oldestKey = event.idempotency.keys().next().value as string | undefined;
        if (!oldestKey) break;
        event.idempotency.delete(oldestKey);
        evicted = true;
      }
      if (changed || evicted) this.touch(event);
      const vote: VoteResult = {
        participantId: participant.id,
        stance: targetStance,
        previousStance,
        changed,
        version: event.version,
      };
      event.idempotency.set(storageKey, { targetStance, result: vote });
      return { vote, snapshot: this.toSnapshot(event), changed };
    });

    if (outcome.changed) this.notify(eventId, 'vote:changed', outcome.vote, outcome.snapshot);
    return { vote: outcome.vote, snapshot: outcome.snapshot };
  }

  async openInitialVoting(eventId: string): Promise<EventSnapshot> {
    return this.mutateStage(eventId, 'initial_voting', (event) => {
      assertDomain(
        event.phase === 'opening',
        'INVALID_PHASE_TRANSITION',
        '只能在开场后开放初始站队',
        409,
      );
      event.phase = 'initial_voting';
    });
  }

  async startOpening(eventId: string): Promise<EventSnapshot> {
    return this.mutateStage(eventId, 'opening', (event) => {
      assertDomain(event.phase === 'lobby', 'INVALID_PHASE_TRANSITION', '只能从候场阶段进入开场', 409);
      event.phase = 'opening';
    });
  }

  async lockInitialVoting(eventId: string): Promise<EventSnapshot> {
    return this.mutateStage(eventId, 'debating', (event) => {
      assertDomain(event.phase === 'initial_voting', 'INVALID_PHASE_TRANSITION', '只能在初始站队开放后锁定快照', 409);
      this.captureInitialSnapshot(event);
      event.phase = 'debating';
    });
  }

  async setStage(eventId: string, phase: EventPhase, expectedVersion: number): Promise<EventSnapshot> {
    assertDomain(
      phase === 'lobby' || phase === 'opening' || phase === 'initial_voting' || phase === 'debating',
      'INVALID_PHASE_TRANSITION',
      '结束倒计时、结果揭晓与活动关闭必须使用专用接口',
      409,
    );
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(
        event.version === expectedVersion,
        'EVENT_VERSION_CONFLICT',
        '活动状态已更新，请刷新后重试',
        409,
      );
      assertDomain(!event.activeRoundId, 'ACTIVE_ROUND_EXISTS', '请先结束当前发言轮次', 409);
      assertDomain(
        event.phase === 'lobby' ||
          event.phase === 'opening' ||
          event.phase === 'initial_voting' ||
          event.phase === 'debating',
        'INVALID_PHASE_TRANSITION',
        '当前阶段必须使用结束流程专用接口调整',
        409,
      );
      if (event.phase === 'debating' || event.initialSnapshot) {
        assertDomain(phase === 'debating', 'INVALID_PHASE_TRANSITION', '进入正式辩论后不能退回准备阶段', 409);
        return { changed: false, snapshot: this.toSnapshot(event) };
      }
      if (event.phase === phase) return { changed: false, snapshot: this.toSnapshot(event) };
      if (phase === 'debating') this.captureInitialSnapshot(event);
      event.phase = phase;
      this.touch(event);
      return { changed: true, snapshot: this.toSnapshot(event) };
    });
    if (outcome.changed) this.notify(eventId, 'stage:changed', { phase }, outcome.snapshot);
    return outcome.snapshot;
  }

  async configureEvent(eventId: string, input: { topic: string }): Promise<EventSnapshot> {
    const topic = input.topic.trim();
    const topicLength = Array.from(topic).length;
    assertDomain(topicLength >= 4 && topicLength <= 80, 'INVALID_TOPIC', '辩题需为 4–80 个字符');
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(
        event.phase !== 'result_reveal' && event.phase !== 'ended',
        'EVENT_CONFIG_LOCKED',
        '结果揭晓后不能修改辩题',
        409,
      );
      assertDomain(!event.activeRoundId, 'ACTIVE_ROUND_EXISTS', '请先结束当前发言轮次', 409);
      const previousTopic = event.topic;
      if (previousTopic !== topic) {
        event.topic = topic;
        this.touch(event);
      }
      return { topic, previousTopic, snapshot: this.toSnapshot(event) };
    });
    this.notify(
      eventId,
      'event:configured',
      { topic: outcome.topic, previousTopic: outcome.previousTopic },
      outcome.snapshot,
    );
    return outcome.snapshot;
  }

  async startRound(
    eventId: string,
    input: { speakerName: string; speakerSide: Stance },
  ): Promise<EventSnapshot> {
    const speakerName = input.speakerName.trim();
    assertDomain(speakerName.length >= 1 && speakerName.length <= 40, 'INVALID_SPEAKER_NAME', '发言者名称需为 1–40 个字符');
    assertDomain(input.speakerSide === 'affirmative' || input.speakerSide === 'negative', 'INVALID_STANCE', '发言方立场无效');
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase === 'debating', 'ROUND_NOT_ALLOWED', '只能在正式辩论阶段开始发言', 409);
      assertDomain(!event.activeRoundId, 'ROUND_ALREADY_ACTIVE', '已有进行中的发言轮次', 409);
      const round = {
        id: randomUUID(),
        speakerName,
        speakerSide: input.speakerSide,
        startedAt: nowIso(this.clock),
        endedAt: null,
        startMetrics: this.metrics(event),
        snapshot: null,
      };
      event.rounds.push(round);
      event.activeRoundId = round.id;
      this.touch(event);
      return { round: this.toPublicRound(round), snapshot: this.toSnapshot(event) };
    });
    this.notify(eventId, 'round:changed', outcome.round, outcome.snapshot);
    return outcome.snapshot;
  }

  async configureSpeakers(eventId: string, input: SpeakerRecord[]): Promise<EventSnapshot> {
    assertDomain(input.length >= 2 && input.length <= 20, 'INVALID_SPEAKERS', '参赛者需为 2–20 人');
    const speakers = input.map((speaker) => ({
      id: speaker.id.trim(),
      name: speaker.name.trim(),
      side: speaker.side,
    }));
    assertDomain(speakers.every((speaker) => speaker.id.length >= 1 && speaker.id.length <= 80), 'INVALID_SPEAKERS', '参赛者标识无效');
    assertDomain(speakers.every((speaker) => speaker.name.length >= 1 && speaker.name.length <= 40), 'INVALID_SPEAKERS', '参赛者姓名需为 1–40 个字符');
    assertDomain(speakers.every((speaker) => speaker.side === 'affirmative' || speaker.side === 'negative'), 'INVALID_SPEAKERS', '参赛者阵营无效');
    assertDomain(new Set(speakers.map((speaker) => speaker.id)).size === speakers.length, 'INVALID_SPEAKERS', '参赛者标识不能重复');
    assertDomain(new Set(speakers.map((speaker) => speaker.name)).size === speakers.length, 'INVALID_SPEAKERS', '参赛者姓名不能重复');
    assertDomain(speakers.some((speaker) => speaker.side === 'affirmative') && speakers.some((speaker) => speaker.side === 'negative'), 'INVALID_SPEAKERS', '正反双方至少各需一名参赛者');
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase !== 'ended', 'SPEAKERS_LOCKED', '结果锁定后不能修改参赛者', 409);
      assertDomain(!event.activeRoundId, 'ACTIVE_ROUND_EXISTS', '请先结束当前发言，再修改参赛者', 409);
      event.speakers = speakers;
      this.touch(event);
      return { speakers: event.speakers.map((speaker) => ({ ...speaker })), snapshot: this.toSnapshot(event) };
    });
    this.notify(eventId, 'speakers:changed', outcome.speakers, outcome.snapshot);
    return outcome.snapshot;
  }

  async endRound(eventId: string): Promise<EventSnapshot> {
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase === 'debating', 'ROUND_NOT_ALLOWED', '当前不能结束发言', 409);
      const round = event.rounds.find((item) => item.id === event.activeRoundId);
      assertDomain(round, 'NO_ACTIVE_ROUND', '当前没有进行中的发言轮次', 409);
      const metrics = this.metrics(event);
      const capturedAt = nowIso(this.clock);
      round.endedAt = capturedAt;
      round.snapshot = {
        ...metrics,
        capturedAt,
        delta: {
          affirmative: metrics.counts.affirmative - round.startMetrics.counts.affirmative,
          negative: metrics.counts.negative - round.startMetrics.counts.negative,
          affirmativeNet: metrics.conversion.affirmativeNet - round.startMetrics.conversion.affirmativeNet,
          negativeNet: metrics.conversion.negativeNet - round.startMetrics.conversion.negativeNet,
        },
      };
      event.activeRoundId = null;
      this.touch(event);
      return { round: this.toPublicRound(round), snapshot: this.toSnapshot(event) };
    });
    this.notify(eventId, 'round:changed', outcome.round, outcome.snapshot);
    return outcome.snapshot;
  }

  validateBarrageInput(rawContent: string, rawClientMessageId?: string): ValidatedBarrageInput {
    const content = rawContent.trim();
    const contentLength = Array.from(content).length;
    assertDomain(contentLength >= 1 && contentLength <= 80, 'INVALID_BARRAGE', '弹幕需为 1–80 个字符');
    const normalized = this.normalizeModerationText(content);
    assertDomain(
      !this.sensitiveWords.some((word) => normalized.includes(this.normalizeModerationText(word))),
      'BARRAGE_SENSITIVE',
      '弹幕包含不适合现场展示的内容',
      422,
    );
    const clientMessageId = rawClientMessageId?.trim() || randomUUID();
    assertDomain(
      clientMessageId.length >= 8 && clientMessageId.length <= 128,
      'INVALID_IDEMPOTENCY_KEY',
      '弹幕请求标识无效',
    );
    return { content, clientMessageId };
  }

  async submitBarrage(
    eventId: string,
    providedToken: string | undefined,
    rawContent: string,
    rawClientMessageId?: string,
  ): Promise<BarrageMutationResult & { token: string; participant: PublicParticipant }> {
    const input = this.validateBarrageInput(rawContent, rawClientMessageId);
    const token = this.normalizeToken(providedToken);
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase !== 'ended', 'BARRAGE_CLOSED', '活动已结束，弹幕已关闭', 409);
      let participant = event.participantsByToken.get(token);
      let participantCreated = false;
      if (!participant) {
        this.pruneInactiveUncommittedParticipants(event);
        assertDomain(
          this.activeParticipantCount(event) < this.participantLimit,
          'EVENT_CAPACITY_REACHED',
          '本场活动参与人数已达上限',
          429,
        );
        participant = this.buildParticipant(event, token);
        participantCreated = true;
      } else {
        participant.lastSeenAt = nowIso(this.clock);
      }
      const mutation = this.appendBarrage(event, participant, input);
      if (participantCreated) this.storeParticipant(event, participant, false);
      const eligibleForConversion = this.isParticipantEligible(event, participant.id);
      return {
        ...mutation,
        participantCreated,
        participant: this.toPublicParticipant(participant, eligibleForConversion),
        snapshot: this.toSnapshot(event),
      };
    });
    if (outcome.participantCreated) {
      this.notify(eventId, 'participant:joined', outcome.participant, outcome.snapshot);
    }
    if (outcome.created) this.notify(eventId, 'barrage:created', outcome.barrage, outcome.snapshot);
    return {
      token,
      participant: outcome.participant,
      barrage: outcome.barrage,
      snapshot: outcome.snapshot,
      created: outcome.created,
    };
  }

  async sendBarrage(
    eventId: string,
    token: string,
    rawContent: string,
    rawClientMessageId?: string,
  ): Promise<BarrageMutationResult> {
    const input = this.validateBarrageInput(rawContent, rawClientMessageId);
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase !== 'ended', 'BARRAGE_CLOSED', '活动已结束，弹幕已关闭', 409);
      const participant = this.requireParticipant(event, token);
      const mutation = this.appendBarrage(event, participant, input);
      return { ...mutation, snapshot: this.toSnapshot(event) };
    });
    if (outcome.created) this.notify(eventId, 'barrage:created', outcome.barrage, outcome.snapshot);
    return outcome;
  }

  async deleteBarrage(eventId: string, barrageId: string): Promise<EventSnapshot> {
    const outcome = await this.repository.withEvent(eventId, (event) => {
      const barrage = event.barrages.find((item) => item.id === barrageId);
      assertDomain(barrage, 'BARRAGE_NOT_FOUND', '弹幕不存在', 404);
      if (!barrage.deletedAt) {
        barrage.deletedAt = nowIso(this.clock);
        this.touch(event);
      }
      return { barrageId, snapshot: this.toSnapshot(event) };
    });
    this.notify(eventId, 'barrage:deleted', { id: barrageId }, outcome.snapshot);
    return outcome.snapshot;
  }

  async setMuted(eventId: string, participantId: string, muted: boolean): Promise<EventSnapshot> {
    const outcome = await this.repository.withEvent(eventId, (event) => {
      const participant = event.participantsById.get(participantId);
      assertDomain(participant, 'PARTICIPANT_NOT_FOUND', '观众不存在', 404);
      if (participant.muted !== muted) {
        participant.muted = muted;
        this.touch(event);
      }
      return { participantId, muted, snapshot: this.toSnapshot(event) };
    });
    this.notify(eventId, 'participant:muted', { participantId, muted }, outcome.snapshot);
    return outcome.snapshot;
  }

  async setMutedByNickname(eventId: string, nickname: string, muted: boolean): Promise<EventSnapshot> {
    const participantId = await this.repository.withEvent(eventId, (event) => {
      const participant = [...event.participantsByToken.values()].find((item) => item.nickname === nickname.trim());
      assertDomain(participant, 'PARTICIPANT_NOT_FOUND', '观众不存在', 404);
      return participant.id;
    });
    return this.setMuted(eventId, participantId, muted);
  }

  async startEnding(eventId: string): Promise<EventSnapshot> {
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase === 'debating', 'ENDING_NOT_ALLOWED', '只能从正式辩论阶段进入结束倒计时', 409);
      assertDomain(!event.activeRoundId, 'ACTIVE_ROUND_EXISTS', '请先结束当前发言轮次', 409);
      const startedAt = this.clock.now();
      event.phase = 'ending_countdown';
      event.ending = {
        startedAt: startedAt.toISOString(),
        deadlineAt: new Date(startedAt.getTime() + this.endingDurationMs).toISOString(),
      };
      this.touch(event);
      return { ending: event.ending, snapshot: this.toSnapshot(event) };
    });
    this.scheduleFinalization(eventId);
    this.notify(eventId, 'event:ending', outcome.ending, outcome.snapshot);
    return outcome.snapshot;
  }

  async undoEnding(eventId: string): Promise<EventSnapshot> {
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase === 'ending_countdown' && event.ending, 'ENDING_NOT_ACTIVE', '当前没有可撤销的结束倒计时', 409);
      assertDomain(this.clock.now().getTime() < Date.parse(event.ending.deadlineAt), 'ENDING_WINDOW_EXPIRED', '撤销时间已过', 409);
      event.phase = 'debating';
      event.ending = null;
      this.touch(event);
      return { snapshot: this.toSnapshot(event) };
    });
    const timer = this.endingTimers.get(eventId);
    if (timer) clearTimeout(timer);
    this.endingTimers.delete(eventId);
    this.notify(eventId, 'event:ending', null, outcome.snapshot);
    return outcome.snapshot;
  }

  async finalizeEnding(eventId: string): Promise<EventSnapshot> {
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase === 'ending_countdown' && event.ending, 'ENDING_NOT_ACTIVE', '当前没有待锁定的结果', 409);
      assertDomain(this.clock.now().getTime() >= Date.parse(event.ending.deadlineAt), 'ENDING_WINDOW_ACTIVE', '10 秒撤销期尚未结束', 409);
      const counts = this.counts(event);
      const conversion = this.conversion(event);
      const winnerDecision = this.chooseWinner(counts, conversion);
      const finalResult: FinalResult = {
        lockedAt: nowIso(this.clock),
        counts,
        conversion,
        ...winnerDecision,
      };
      event.phase = 'result_reveal';
      event.finalResult = finalResult;
      event.ending = null;
      this.touch(event);
      return { result: finalResult, snapshot: this.toSnapshot(event) };
    });
    const timer = this.endingTimers.get(eventId);
    if (timer) clearTimeout(timer);
    this.endingTimers.delete(eventId);
    this.notify(eventId, 'event:result', outcome.result, outcome.snapshot);
    return outcome.snapshot;
  }

  async closeEvent(eventId: string): Promise<EventSnapshot> {
    const snapshot = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase === 'result_reveal', 'CLOSE_EVENT_NOT_ALLOWED', '只能在结果揭晓后结束活动', 409);
      assertDomain(event.finalResult, 'FINAL_RESULT_MISSING', '最终结果尚未生成', 409);
      event.phase = 'ended';
      this.touch(event);
      return this.toSnapshot(event);
    });
    this.notify(eventId, 'event:closed', { phase: 'ended' }, snapshot);
    return snapshot;
  }

  private async withActivityLock<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.activityTail.then(operation, operation);
    this.activityTail = result.then(() => undefined, () => undefined);
    return result;
  }

  private assertActivitySwitchAllowed(event: EventRecord | null): void {
    if (!event) return;
    assertDomain(!event.activeRoundId, 'ACTIVITY_SWITCH_LOCKED', '请先结束当前发言轮次再切换活动', 409);
    assertDomain(event.phase !== 'ending_countdown', 'ACTIVITY_SWITCH_LOCKED', '请先完成或撤销锁票倒计时再切换活动', 409);
  }

  private async mutateStage(
    eventId: string,
    target: EventPhase,
    operation: (event: EventRecord) => void,
  ): Promise<EventSnapshot> {
    const snapshot = await this.repository.withEvent(eventId, (event) => {
      operation(event);
      this.touch(event);
      return this.toSnapshot(event);
    });
    this.notify(eventId, 'stage:changed', { phase: target }, snapshot);
    return snapshot;
  }

  private captureInitialSnapshot(event: EventRecord): void {
    assertDomain(!event.initialSnapshot, 'INITIAL_SNAPSHOT_LOCKED', '初始票快照已锁定', 409);
    const baselineByParticipantId = new Map<string, CurrentStance>();
    for (const participant of event.participantsByToken.values()) {
      baselineByParticipantId.set(participant.id, participant.currentStance);
    }
    event.initialSnapshot = {
      lockedAt: nowIso(this.clock),
      counts: this.counts(event),
      baselineByParticipantId,
    };
  }

  private scheduleFinalization(eventId: string): void {
    const existing = this.endingTimers.get(eventId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      void this.finalizeEnding(eventId).catch(() => undefined);
    }, this.endingDurationMs);
    timer.unref?.();
    this.endingTimers.set(eventId, timer);
  }

  private notify(eventId: string, name: MutationEventName, payload: unknown, snapshot: EventSnapshot): void {
    const notice = { eventId, name, payload, snapshot } satisfies MutationNotice;
    for (const listener of this.listeners) {
      try {
        listener(notice);
      } catch {
        // Realtime delivery cannot roll back an already committed domain mutation.
      }
    }
  }

  private normalizeToken(token?: string): string {
    if (!token) return randomUUID();
    const normalized = token.trim();
    assertDomain(normalized.length >= 8 && normalized.length <= 256, 'INVALID_TOKEN', '匿名浏览器令牌无效');
    return normalized;
  }

  private normalizeModerationText(value: string): string {
    return value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}\u200B-\u200D\uFEFF]+/gu, '');
  }

  private createParticipant(event: EventRecord, token: string): ParticipantRecord {
    const participant = this.buildParticipant(event, token);
    this.storeParticipant(event, participant, true);
    return participant;
  }

  private buildParticipant(event: EventRecord, token: string): ParticipantRecord {
    const joinedAt = nowIso(this.clock);
    return {
      id: randomUUID(),
      token,
      nickname: this.makeNickname(event.participantsByToken.size),
      currentStance: 'uncommitted',
      joinedAt,
      joinedAfterInitialLock: event.initialSnapshot !== null,
      muted: false,
      connectionIds: new Set(),
      lastSeenAt: joinedAt,
      barrageTimestamps: [],
    };
  }

  private storeParticipant(event: EventRecord, participant: ParticipantRecord, touch: boolean): void {
    event.participantsByToken.set(participant.token, participant);
    event.participantsById.set(participant.id, participant);
    if (touch) this.touch(event);
  }

  private appendBarrage(
    event: EventRecord,
    participant: ParticipantRecord,
    input: ValidatedBarrageInput,
  ): { barrage: BarrageRecord; created: boolean } {
    const nowMs = this.clock.now().getTime();
    this.pruneBarrageIdempotency(event, nowMs);
    const storageKey = `${participant.id}:${input.clientMessageId}`;
    const existing = event.barrageIdempotency.get(storageKey);
    if (existing) {
      assertDomain(
        existing.content === input.content,
        'IDEMPOTENCY_CONFLICT',
        '同一弹幕请求标识不能用于不同内容',
        409,
      );
      const barrage = event.barrages.find((item) => item.id === existing.barrageId);
      if (barrage) return { barrage: { ...barrage }, created: false };
      event.barrageIdempotency.delete(storageKey);
    }

    assertDomain(!participant.muted, 'PARTICIPANT_MUTED', '你已被主持人禁言', 403);
    const recentTimestamps = participant.barrageTimestamps.filter(
      (timestamp) => nowMs - timestamp < this.barrageWindowMs,
    );
    assertDomain(
      recentTimestamps.length < this.barrageLimit,
      'BARRAGE_RATE_LIMITED',
      '弹幕发送太快，请稍后再试',
      429,
    );

    const barrage: BarrageRecord = {
      id: randomUUID(),
      participantId: participant.id,
      nickname: participant.nickname,
      content: input.content,
      side: participant.currentStance === 'uncommitted' ? null : participant.currentStance,
      createdAt: nowIso(this.clock),
      deletedAt: null,
    };
    participant.barrageTimestamps = [...recentTimestamps, nowMs];
    event.barrages.push(barrage);
    if (event.barrages.length > this.barrageHistoryLimit) {
      const removedIds = new Set(
        event.barrages
          .splice(0, event.barrages.length - this.barrageHistoryLimit)
          .map((item) => item.id),
      );
      for (const [key, record] of event.barrageIdempotency) {
        if (removedIds.has(record.barrageId)) event.barrageIdempotency.delete(key);
      }
    }
    while (event.barrageIdempotency.size >= this.barrageIdempotencyLimit) {
      const oldestKey = event.barrageIdempotency.keys().next().value as string | undefined;
      if (!oldestKey) break;
      event.barrageIdempotency.delete(oldestKey);
    }
    event.barrageIdempotency.set(storageKey, {
      content: input.content,
      barrageId: barrage.id,
      createdAtMs: nowMs,
    });
    this.touch(event);
    return { barrage: { ...barrage }, created: true };
  }

  private pruneBarrageIdempotency(event: EventRecord, nowMs: number): void {
    for (const [key, record] of event.barrageIdempotency) {
      if (nowMs - record.createdAtMs > this.barrageIdempotencyTtlMs) {
        event.barrageIdempotency.delete(key);
      }
    }
  }

  private requireParticipant(event: EventRecord, token: string): ParticipantRecord {
    const participant = event.participantsByToken.get(token.trim());
    if (!participant) throw new DomainError('PARTICIPANT_NOT_FOUND', '请先加入当前活动', 404);
    return participant;
  }

  private async isEligible(eventId: string, participantId: string): Promise<boolean> {
    return this.repository.readEvent(
      eventId,
      (event) => {
        const initial = event.initialSnapshot?.baselineByParticipantId.get(participantId);
        return initial === 'affirmative' || initial === 'negative';
      },
    );
  }

  private isParticipantEligible(event: EventRecord, participantId: string): boolean {
    const initial = event.initialSnapshot?.baselineByParticipantId.get(participantId);
    return initial === 'affirmative' || initial === 'negative';
  }

  private touch(event: EventRecord): void {
    event.version += 1;
    event.updatedAt = nowIso(this.clock);
  }

  private makeNickname(index: number): string {
    const adjective = NICKNAME_ADJECTIVES[index % NICKNAME_ADJECTIVES.length];
    const animal = NICKNAME_ANIMALS[Math.floor(index / NICKNAME_ADJECTIVES.length) % NICKNAME_ANIMALS.length];
    return `${adjective}${animal}${String(index + 1).padStart(2, '0')}`;
  }

  private counts(event: EventRecord): Counts {
    let affirmative = 0;
    let negative = 0;
    let uncommitted = 0;
    for (const participant of event.participantsByToken.values()) {
      if (participant.currentStance === 'affirmative') affirmative += 1;
      else if (participant.currentStance === 'negative') negative += 1;
      else uncommitted += 1;
    }
    return {
      affirmative,
      negative,
      uncommitted,
      effective: affirmative + negative,
      total: affirmative + negative + uncommitted,
    };
  }

  private conversion(event: EventRecord): Conversion {
    let affirmativeGained = 0;
    let affirmativeLost = 0;
    const baseline = event.initialSnapshot?.baselineByParticipantId;
    if (baseline) {
      for (const [participantId, initialStance] of baseline) {
        const currentStance = event.participantsById.get(participantId)?.currentStance;
        if (initialStance === 'negative' && currentStance === 'affirmative') affirmativeGained += 1;
        if (initialStance === 'affirmative' && currentStance === 'negative') affirmativeLost += 1;
      }
    }
    const eligibleAudience = baseline
      ? [...baseline.values()].filter((stance) => stance !== 'uncommitted').length
      : 0;
    return {
      affirmativeGained,
      affirmativeLost,
      affirmativeNet: affirmativeGained - affirmativeLost,
      negativeGained: affirmativeLost,
      negativeLost: affirmativeGained,
      negativeNet: affirmativeLost - affirmativeGained,
      eligibleAudience,
      withoutInitialStance: event.participantsByToken.size - eligibleAudience,
    };
  }

  private metrics(event: EventRecord): RoundMetrics {
    return { counts: this.counts(event), conversion: this.conversion(event) };
  }

  private chooseWinner(counts: Counts, conversion: Conversion): Pick<FinalResult, 'winner' | 'decidedBy'> {
    if (conversion.affirmativeNet > conversion.negativeNet) {
      return { winner: 'affirmative', decidedBy: 'net_conversion' };
    }
    if (conversion.negativeNet > conversion.affirmativeNet) {
      return { winner: 'negative', decidedBy: 'net_conversion' };
    }
    if (counts.affirmative > counts.negative) {
      return { winner: 'affirmative', decidedBy: 'final_popularity' };
    }
    if (counts.negative > counts.affirmative) {
      return { winner: 'negative', decidedBy: 'final_popularity' };
    }
    return { winner: 'draw', decidedBy: 'draw' };
  }

  private toPublicParticipant(participant: ParticipantRecord, eligibleForConversion: boolean): PublicParticipant {
    return {
      id: participant.id,
      token: participant.token,
      nickname: participant.nickname,
      currentStance: participant.currentStance,
      joinedAfterInitialLock: participant.joinedAfterInitialLock,
      eligibleForConversion,
      muted: participant.muted,
    };
  }

  private toPublicRound(round: EventRecord['rounds'][number]): PublicRound {
    return {
      id: round.id,
      speakerName: round.speakerName,
      speakerSide: round.speakerSide,
      startedAt: round.startedAt,
      endedAt: round.endedAt,
      snapshot: round.snapshot
        ? {
            ...round.snapshot,
            counts: { ...round.snapshot.counts },
            conversion: { ...round.snapshot.conversion },
            delta: { ...round.snapshot.delta },
          }
        : null,
    };
  }

  private toEventSummary(event: EventRecord, isCurrent: boolean): EventSummary {
    return {
      id: event.id,
      title: event.title,
      topic: event.topic,
      phase: event.phase,
      stage: eventPhaseToLiveStage(event.phase),
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
      participantCount: event.participantsByToken.size,
      onlineCount: [...event.participantsByToken.values()].filter((participant) =>
        this.isParticipantOnline(participant),
      ).length,
      isCurrent,
    };
  }

  private toSnapshot(event: EventRecord): EventSnapshot {
    const rounds = event.rounds.map((round) => this.toPublicRound(round));
    return {
      event: {
        id: event.id,
        title: event.title,
        topic: event.topic,
        affirmativeLabel: event.affirmativeLabel,
        negativeLabel: event.negativeLabel,
        phase: event.phase,
        version: event.version,
        updatedAt: event.updatedAt,
      },
      counts: this.counts(event),
      conversion: this.conversion(event),
      onlineCount: [...event.participantsByToken.values()].filter((participant) =>
        this.isParticipantOnline(participant),
      ).length,
      initialSnapshot: event.initialSnapshot
        ? {
            lockedAt: event.initialSnapshot.lockedAt,
            counts: { ...event.initialSnapshot.counts },
            eligibleAudience: [...event.initialSnapshot.baselineByParticipantId.values()].filter(
              (stance) => stance !== 'uncommitted',
            ).length,
          }
        : null,
      activeRound: rounds.find((round) => round.id === event.activeRoundId) ?? null,
      rounds,
      speakers: event.speakers.map((speaker) => ({ ...speaker })),
      barrages: event.barrages
        .filter((barrage) => !barrage.deletedAt)
        .slice(-100)
        .map((barrage) => ({ ...barrage })),
      ending: event.ending ? { ...event.ending } : null,
      finalResult: event.finalResult
        ? {
            ...event.finalResult,
            counts: { ...event.finalResult.counts },
            conversion: { ...event.finalResult.conversion },
          }
        : null,
    };
  }

  private isParticipantOnline(participant: ParticipantRecord): boolean {
    if (participant.connectionIds.size > 0) return true;
    if (this.presenceGraceMs === 0) return false;
    const lastSeenAt = Date.parse(participant.lastSeenAt);
    return Number.isFinite(lastSeenAt) && this.clock.now().getTime() - lastSeenAt <= this.presenceGraceMs;
  }

  private isParticipantActive(participant: ParticipantRecord): boolean {
    if (participant.connectionIds.size > 0) return true;
    const lastSeenAt = Date.parse(participant.lastSeenAt);
    return Number.isFinite(lastSeenAt) && this.clock.now().getTime() - lastSeenAt <= this.participantActiveWindowMs;
  }

  private activeParticipantCount(event: EventRecord): number {
    return [...event.participantsByToken.values()].filter((participant) => this.isParticipantActive(participant)).length;
  }

  private pruneInactiveUncommittedParticipants(event: EventRecord): void {
    for (const [token, participant] of event.participantsByToken) {
      if (participant.currentStance !== 'uncommitted' || this.isParticipantActive(participant)) continue;
      event.participantsByToken.delete(token);
      event.participantsById.delete(participant.id);
    }
  }
}
