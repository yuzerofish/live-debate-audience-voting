import { randomUUID } from 'node:crypto';
import { DomainError, assertDomain } from '../domain/errors.js';
import type {
  BarrageRecord,
  Conversion,
  Counts,
  CurrentStance,
  EventPhase,
  EventRecord,
  EventSnapshot,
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
  | 'event:closed';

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
  sensitiveWords?: string[];
  clock?: ServiceClock;
}

const systemClock: ServiceClock = { now: () => new Date() };
const DEFAULT_SENSITIVE_WORDS = ['傻逼', '去死', '操你', '滚蛋'];
const NICKNAME_ADJECTIVES = ['清醒', '犀利', '淡定', '好奇', '坚定', '透明', '自由', '机智'];
const NICKNAME_ANIMALS = ['水獭', '猫头鹰', '海鸥', '火烈鸟', '刺猬', '雪豹', '白鲸', '浣熊'];

function nowIso(clock: ServiceClock): string {
  return clock.now().toISOString();
}

export function createSeedEvent(clock: ServiceClock = systemClock): EventRecord {
  const now = nowIso(clock);
  return {
    id: 'demo',
    title: '当前脱口秀场',
    topic: 'AI 会让人类变得更有创造力吗？',
    affirmativeLabel: '会，AI 是创造力放大器',
    negativeLabel: '不会，AI 会让创造趋同',
    phase: 'lobby',
    version: 1,
    createdAt: now,
    updatedAt: now,
    participantsByToken: new Map(),
    participantsById: new Map(),
    idempotency: new Map(),
    initialSnapshot: null,
    rounds: [],
    activeRoundId: null,
    speakers: [
      { id: 'speaker-linxiaotang', name: '林晓棠', side: 'affirmative' },
      { id: 'speaker-chenmo', name: '陈默', side: 'affirmative' },
      { id: 'speaker-zhouzihang', name: '周子航', side: 'negative' },
      { id: 'speaker-yetang', name: '叶棠', side: 'negative' },
    ],
    barrages: [],
    ending: null,
    finalResult: null,
  };
}

export class DebateService {
  private readonly endingDurationMs: number;
  private readonly barrageWindowMs: number;
  private readonly barrageLimit: number;
  private readonly sensitiveWords: string[];
  private readonly clock: ServiceClock;
  private readonly listeners = new Set<(notice: MutationNotice) => void>();
  private readonly endingTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly repository: EventRepository,
    options: DebateServiceOptions = {},
  ) {
    this.endingDurationMs = options.endingDurationMs ?? 10_000;
    this.barrageWindowMs = options.barrageWindowMs ?? 10_000;
    this.barrageLimit = options.barrageLimit ?? 3;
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

  async getSnapshot(eventId: string): Promise<EventSnapshot> {
    return this.repository.withEvent(eventId, (event) => this.toSnapshot(event));
  }

  async join(eventId: string, providedToken?: string): Promise<JoinResult> {
    const token = this.normalizeToken(providedToken);
    const outcome = await this.repository.withEvent(eventId, (event) => {
      let participant = event.participantsByToken.get(token);
      let created = false;
      if (!participant) {
        created = true;
        const joinedAt = nowIso(this.clock);
        participant = {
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
        event.participantsByToken.set(token, participant);
        event.participantsById.set(participant.id, participant);
        this.touch(event);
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
        this.touch(event);
      }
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
      event.phase = 'debating';
    });
  }

  async setStage(eventId: string, phase: EventPhase): Promise<EventSnapshot> {
    if (phase === 'opening') return this.startOpening(eventId);
    if (phase === 'initial_voting') return this.openInitialVoting(eventId);
    if (phase === 'debating') return this.lockInitialVoting(eventId);
    throw new DomainError('INVALID_PHASE_TRANSITION', '该阶段不能通过通用阶段接口设置', 409);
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

  async sendBarrage(eventId: string, token: string, rawContent: string): Promise<{ barrage: BarrageRecord; snapshot: EventSnapshot }> {
    const content = rawContent.trim();
    assertDomain(content.length >= 1 && content.length <= 80, 'INVALID_BARRAGE', '弹幕需为 1–80 个字符');
    const normalized = content.toLowerCase().replace(/\s+/g, '');
    assertDomain(
      !this.sensitiveWords.some((word) => normalized.includes(word.replace(/\s+/g, ''))),
      'BARRAGE_SENSITIVE',
      '弹幕包含不适合现场展示的内容',
      422,
    );
    const outcome = await this.repository.withEvent(eventId, (event) => {
      assertDomain(event.phase !== 'ended', 'BARRAGE_CLOSED', '活动已结束，弹幕已关闭', 409);
      const participant = this.requireParticipant(event, token);
      assertDomain(!participant.muted, 'PARTICIPANT_MUTED', '你已被主持人禁言', 403);
      const nowMs = this.clock.now().getTime();
      participant.barrageTimestamps = participant.barrageTimestamps.filter(
        (timestamp) => nowMs - timestamp < this.barrageWindowMs,
      );
      assertDomain(
        participant.barrageTimestamps.length < this.barrageLimit,
        'BARRAGE_RATE_LIMITED',
        '弹幕发送太快，请稍后再试',
        429,
      );
      participant.barrageTimestamps.push(nowMs);
      const barrage: BarrageRecord = {
        id: randomUUID(),
        participantId: participant.id,
        nickname: participant.nickname,
        content,
        side: participant.currentStance === 'uncommitted' ? null : participant.currentStance,
        createdAt: nowIso(this.clock),
        deletedAt: null,
      };
      event.barrages.push(barrage);
      this.touch(event);
      return { barrage: { ...barrage }, snapshot: this.toSnapshot(event) };
    });
    this.notify(eventId, 'barrage:created', outcome.barrage, outcome.snapshot);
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

  private requireParticipant(event: EventRecord, token: string): ParticipantRecord {
    const participant = event.participantsByToken.get(token.trim());
    if (!participant) throw new DomainError('PARTICIPANT_NOT_FOUND', '请先加入当前活动', 404);
    return participant;
  }

  private async isEligible(eventId: string, participantId: string): Promise<boolean> {
    return this.repository.withEvent(
      eventId,
      (event) => {
        const initial = event.initialSnapshot?.baselineByParticipantId.get(participantId);
        return initial === 'affirmative' || initial === 'negative';
      },
    );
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
      onlineCount: [...event.participantsByToken.values()].filter((participant) => participant.connectionIds.size > 0).length,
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
}
