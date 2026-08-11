import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ServiceClock } from '../src/domain/types.js';
import { InMemoryEventRepository } from '../src/repositories/in-memory-event-repository.js';
import { createSeedEvent, DebateService } from '../src/services/debate-service.js';

class MutableClock implements ServiceClock {
  constructor(private value: number) {}
  now(): Date {
    return new Date(this.value);
  }
  advance(milliseconds: number): void {
    this.value += milliseconds;
  }
}

describe('DebateService', () => {
  let clock: MutableClock;
  let service: DebateService;

  beforeEach(async () => {
    clock = new MutableClock(Date.UTC(2026, 7, 8, 10, 0, 0));
    const repository = new InMemoryEventRepository();
    await repository.add(createSeedEvent(clock));
    service = new DebateService(repository, {
      clock,
      endingDurationMs: 10_000,
      barrageWindowMs: 10_000,
      barrageLimit: 2,
    });
  });

  afterEach(() => service.close());

  async function join(token: string) {
    return service.join('demo', token);
  }

  async function openInitialVoting() {
    await service.startOpening('demo');
    await service.openInitialVoting('demo');
  }

  it('锁定不可变的初始快照，并从净转化中排除迟到与初始未站队观众', async () => {
    const affirmative = await join('device-affirmative');
    const negative = await join('device-negative');
    await join('device-uncommitted');

    await openInitialVoting();
    await service.setStance('demo', affirmative.token, 'affirmative', 'a-initial');
    await service.setStance('demo', negative.token, 'negative', 'n-initial');
    const locked = await service.lockInitialVoting('demo');

    expect(locked.initialSnapshot).toMatchObject({
      counts: { affirmative: 1, negative: 1, uncommitted: 1 },
      eligibleAudience: 2,
    });

    await service.setStance('demo', affirmative.token, 'negative', 'a-converted');
    const late = await join('device-late-audience');
    await service.setStance('demo', late.token, 'affirmative', 'late-vote');
    const current = await service.getSnapshot('demo');

    expect(current.initialSnapshot?.counts).toMatchObject({ affirmative: 1, negative: 1, uncommitted: 1 });
    expect(current.counts).toMatchObject({ affirmative: 1, negative: 2, uncommitted: 1, total: 4 });
    expect(current.conversion).toMatchObject({
      affirmativeGained: 0,
      affirmativeLost: 1,
      affirmativeNet: -1,
      negativeGained: 1,
      negativeNet: 1,
      eligibleAudience: 2,
      withoutInitialStance: 2,
    });
    expect(late.participant.joinedAfterInitialLock).toBe(true);
    expect((await join('device-uncommitted')).participant.eligibleForConversion).toBe(false);
  });

  it('按目标立场串行化并发请求，幂等重试不增票也不漂移', async () => {
    const joined = await join('device-idempotent');
    await openInitialVoting();

    const results = await Promise.all(
      Array.from({ length: 150 }, (_, index) =>
        service.setStance('demo', joined.token, 'affirmative', `burst-${index}`),
      ),
    );
    const afterBurst = await service.getSnapshot('demo');
    expect(results.filter((result) => result.vote.changed)).toHaveLength(1);
    expect(afterBurst.counts).toMatchObject({ affirmative: 1, negative: 0, effective: 1 });

    const first = await service.setStance('demo', joined.token, 'negative', 'same-command');
    const retry = await service.setStance('demo', joined.token, 'negative', 'same-command');
    expect(retry.vote).toEqual(first.vote);
    expect(retry.snapshot.event.version).toBe(first.snapshot.event.version);
    await expect(
      service.setStance('demo', joined.token, 'affirmative', 'same-command'),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT', statusCode: 409 });
  });

  it('立场幂等记录达上限后先重放已有键，新键只淘汰最旧记录', async () => {
    const repository = new InMemoryEventRepository();
    await repository.add(createSeedEvent(clock));
    const limited = new DebateService(repository, {
      clock,
      stanceIdempotencyLimit: 2,
    });
    try {
      const joined = await limited.join('demo', 'stance-idempotency-device');
      await limited.startOpening('demo');
      await limited.openInitialVoting('demo');
      const oldest = await limited.setStance('demo', joined.token, 'affirmative', 'stance-oldest');
      await limited.setStance('demo', joined.token, 'affirmative', 'stance-kept');

      const replay = await limited.setStance('demo', joined.token, 'affirmative', 'stance-oldest');
      expect(replay.vote).toEqual(oldest.vote);
      const versionAtLimit = replay.snapshot.event.version;

      const newest = await limited.setStance('demo', joined.token, 'affirmative', 'stance-newest');
      expect(newest.snapshot.event.version).toBe(versionAtLimit + 1);
      expect(await repository.withEvent('demo', (event) => [...event.idempotency.keys()])).toEqual([
        `${joined.participant.id}:stance-kept`,
        `${joined.participant.id}:stance-newest`,
      ]);
      await expect(
        limited.setStance('demo', joined.token, 'negative', 'stance-kept'),
      ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT', statusCode: 409 });
    } finally {
      limited.close();
    }
  });

  it('手动开始与结束轮次，保存本轮人数与净转化变化', async () => {
    const a = await join('device-round-a');
    const n = await join('device-round-n');
    await openInitialVoting();
    await service.setStance('demo', a.token, 'affirmative', 'a');
    await service.setStance('demo', n.token, 'negative', 'n');
    await service.lockInitialVoting('demo');
    await service.startRound('demo', { speakerName: '陈小乐', speakerSide: 'affirmative' });
    await service.setStance('demo', n.token, 'affirmative', 'persuaded');

    const ended = await service.endRound('demo');
    expect(ended.activeRound).toBeNull();
    expect(ended.rounds[0]?.snapshot).toMatchObject({
      counts: { affirmative: 2, negative: 0 },
      conversion: { affirmativeNet: 1, negativeNet: -1 },
      delta: { affirmative: 1, negative: -1, affirmativeNet: 1, negativeNet: -1 },
    });
  });

  it('保存双方参赛者，并在发言进行中锁定名单', async () => {
    const configured = await service.configureSpeakers('demo', [
      { id: 'speaker-a', name: '正方甲', side: 'affirmative' },
      { id: 'speaker-n', name: '反方乙', side: 'negative' },
    ]);
    expect(configured.speakers).toEqual([
      { id: 'speaker-a', name: '正方甲', side: 'affirmative' },
      { id: 'speaker-n', name: '反方乙', side: 'negative' },
    ]);

    await openInitialVoting();
    await service.lockInitialVoting('demo');
    await service.startRound('demo', { speakerName: '正方甲', speakerSide: 'affirmative' });
    await expect(service.configureSpeakers('demo', [
      { id: 'speaker-a', name: '正方甲', side: 'affirmative' },
      { id: 'speaker-n2', name: '反方丙', side: 'negative' },
    ])).rejects.toMatchObject({ code: 'ACTIVE_ROUND_EXISTS' });
  });

  it('弹幕经过敏感词、限频、删除与禁言治理', async () => {
    const joined = await join('device-barrage');
    await expect(service.sendBarrage('demo', joined.token, '你去死吧')).rejects.toMatchObject({
      code: 'BARRAGE_SENSITIVE',
      statusCode: 422,
    });

    const first = await service.sendBarrage('demo', joined.token, '这个观点有点意思');
    await service.sendBarrage('demo', joined.token, '请反方继续说');
    await expect(service.sendBarrage('demo', joined.token, '第三条太快了')).rejects.toMatchObject({
      code: 'BARRAGE_RATE_LIMITED',
      statusCode: 429,
    });

    const afterDelete = await service.deleteBarrage('demo', first.barrage.id);
    expect(afterDelete.barrages.map((item) => item.id)).not.toContain(first.barrage.id);
    await service.setMuted('demo', joined.participant.id, true);
    clock.advance(10_001);
    await expect(service.sendBarrage('demo', joined.token, '我还能说话吗')).rejects.toMatchObject({
      code: 'PARTICIPANT_MUTED',
      statusCode: 403,
    });
  });

  it('限制参与者总量并只保留最近的弹幕历史', async () => {
    const repository = new InMemoryEventRepository();
    await repository.add(createSeedEvent(clock));
    const limited = new DebateService(repository, {
      barrageHistoryLimit: 2,
      barrageLimit: 10,
      clock,
      participantLimit: 2,
    });
    try {
      const first = await limited.join('demo', 'capacity-device-1');
      await limited.join('demo', 'capacity-device-2');
      await expect(limited.join('demo', 'capacity-device-3')).rejects.toMatchObject({
        code: 'EVENT_CAPACITY_REACHED',
        statusCode: 429,
      });
      await expect(limited.join('demo', first.token)).resolves.toMatchObject({ token: first.token });

      await limited.startOpening('demo');
      await limited.openInitialVoting('demo');
      await limited.lockInitialVoting('demo');

      await limited.sendBarrage('demo', first.token, '第一条', 'capacity-barrage-0001');
      await limited.sendBarrage('demo', first.token, '第二条', 'capacity-barrage-0002');
      await limited.sendBarrage('demo', first.token, '第三条', 'capacity-barrage-0003');
      expect((await limited.getSnapshot('demo')).barrages.map((item) => item.content)).toEqual([
        '第二条',
        '第三条',
      ]);
    } finally {
      limited.close();
    }
  });

  it('过期残留令牌不占用现场容量，并允许 300 名新观众入场', async () => {
    const repository = new InMemoryEventRepository();
    await repository.add(createSeedEvent(clock));
    const capacity = new DebateService(repository, {
      clock,
      participantLimit: 320,
      participantActiveWindowMs: 30 * 60_000,
    });
    try {
      for (let index = 0; index < 75; index += 1) await capacity.join('demo', `residual-device-${index}`);
      clock.advance(31 * 60_000);
      for (let index = 0; index < 300; index += 1) await capacity.join('demo', `onsite-device-${index}`);
      expect((await capacity.listEvents()).events[0]).toMatchObject({ participantCount: 300 });
      for (let index = 300; index < 320; index += 1) await capacity.join('demo', `onsite-device-${index}`);
      await expect(capacity.join('demo', 'onsite-device-over-capacity')).rejects.toMatchObject({
        code: 'EVENT_CAPACITY_REACHED', statusCode: 429,
      });
    } finally {
      capacity.close();
    }
  });

  it('结束倒计期内可撤销且可继续改票，到期后以净转化锁定正式结果', async () => {
    const a = await join('device-ending-a');
    const n = await join('device-ending-n');
    await openInitialVoting();
    await service.setStance('demo', a.token, 'affirmative', 'initial-a');
    await service.setStance('demo', n.token, 'negative', 'initial-n');
    await service.lockInitialVoting('demo');

    await service.startEnding('demo');
    await service.setStance('demo', a.token, 'negative', 'countdown-change');
    const undone = await service.undoEnding('demo');
    expect(undone.event.phase).toBe('debating');

    await service.startEnding('demo');
    await expect(service.finalizeEnding('demo')).rejects.toMatchObject({ code: 'ENDING_WINDOW_ACTIVE' });
    clock.advance(10_001);
    const revealed = await service.finalizeEnding('demo');
    expect(revealed.event.phase).toBe('result_reveal');
    expect(revealed.finalResult).toMatchObject({
      winner: 'negative',
      decidedBy: 'net_conversion',
      conversion: { negativeNet: 1, affirmativeNet: -1 },
    });
    await expect(service.setStance('demo', n.token, 'affirmative', 'too-late')).rejects.toMatchObject({
      code: 'VOTING_CLOSED',
    });
    const closed = await service.closeEvent('demo');
    expect(closed.event.phase).toBe('ended');
  });

  it('支持完整开场阶段，配置辩题时不重置票数并广播配置事件', async () => {
    const notices: string[] = [];
    service.onMutation((notice) => notices.push(notice.name));
    const joined = await join('device-config');

    expect((await service.startOpening('demo')).event.phase).toBe('opening');
    expect((await service.openInitialVoting('demo')).event.phase).toBe('initial_voting');
    await service.setStance('demo', joined.token, 'affirmative', 'config-vote');
    const configured = await service.configureEvent('demo', { topic: 'AI 应该成为每个人的创作搭档吗？' });
    expect(configured.event.topic).toBe('AI 应该成为每个人的创作搭档吗？');
    expect(configured.counts.affirmative).toBe(1);
    expect(notices).toContain('event:configured');

    await expect(service.configureEvent('demo', { topic: '太短' })).rejects.toMatchObject({
      code: 'INVALID_TOPIC',
    });
    await service.lockInitialVoting('demo');
    await service.startRound('demo', { speakerName: '林晓棠', speakerSide: 'negative' });
    await expect(
      service.configureEvent('demo', { topic: '发言进行时不应修改辩题' }),
    ).rejects.toMatchObject({ code: 'ACTIVE_ROUND_EXISTS' });
    await service.endRound('demo');

    await service.startEnding('demo');
    clock.advance(10_001);
    await service.finalizeEnding('demo');
    await expect(
      service.configureEvent('demo', { topic: '结果揭晓后不应修改辩题' }),
    ).rejects.toMatchObject({ code: 'EVENT_CONFIG_LOCKED' });
  });
});
