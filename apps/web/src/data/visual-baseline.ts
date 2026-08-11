import type { LiveSnapshot } from '../types';

const baselineBarrages: LiveSnapshot['barrages'] = [
  {
    id: 'visual-barrage-1',
    nickname: '现场观众',
    content: '真正稀缺的是提出好问题',
    side: null,
    createdAt: '2026-08-11T12:00:00.000Z',
    status: 'visible',
  },
  {
    id: 'visual-barrage-2',
    nickname: '现场观众',
    content: '工具越强，审美越重要',
    side: null,
    createdAt: '2026-08-11T12:00:01.000Z',
    status: 'visible',
  },
  {
    id: 'visual-barrage-3',
    nickname: '现场观众',
    content: 'AI 是放大器，关键仍是人的判断',
    side: null,
    createdAt: '2026-08-11T12:00:02.000Z',
    status: 'visible',
  },
  {
    id: 'visual-barrage-4',
    nickname: '现场观众',
    content: '我想听反方解释原创性的边界',
    side: null,
    createdAt: '2026-08-11T12:00:03.000Z',
    status: 'visible',
  },
];

export function withDebateVisualBaseline(snapshot: LiveSnapshot): LiveSnapshot {
  return {
    ...snapshot,
    event: {
      ...snapshot.event,
      title: 'AI 会让人类变得更有创造力吗？',
      joinCode: 'DEMO',
      stage: 'debate',
    },
    counts: {
      affirmative: 65.2,
      negative: 34.8,
      undecided: 0,
      online: 100,
      initialUnaligned: 0,
    },
    round: {
      id: 'visual-baseline-round-3',
      number: 3,
      speaker: '林晓棠',
      side: 'affirmative',
      status: 'speaking',
      startedAt: null,
      change: { affirmative: 8, negative: -8 },
    },
    barrages: baselineBarrages,
  };
}
