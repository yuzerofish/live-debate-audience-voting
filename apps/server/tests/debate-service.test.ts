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

  it('锁定不可变的初始快照，并从净转化中排除迟到与初始未站队观众', async () => {
    const affirmative = await join('device-affirmative');
    const negative = await join('device-negative');
    await join('device-uncommitted');

    await service.openInitialVoting('demo');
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
    await service.openInitialVoting('demo');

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

  it('手动开始与结束轮次，保存本轮人数与净转化变化', async () => {
    const a = await join('device-round-a');
    const n = await join('device-round-n');
    await service.openInitialVoting('demo');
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

  it('结束倒计期内可撤销且可继续改票，到期后以净转化锁定正式结果', async () => {
    const a = await join('device-ending-a');
    const n = await join('device-ending-n');
    await service.openInitialVoting('demo');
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
    const finished = await service.finalizeEnding('demo');
    expect(finished.event.phase).toBe('ended');
    expect(finished.finalResult).toMatchObject({
      winner: 'negative',
      decidedBy: 'net_conversion',
      conversion: { negativeNet: 1, affirmativeNet: -1 },
    });
    await expect(service.setStance('demo', n.token, 'affirmative', 'too-late')).rejects.toMatchObject({
      code: 'VOTING_CLOSED',
    });
  });
});
