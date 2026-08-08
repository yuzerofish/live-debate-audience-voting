import type { LiveSnapshot, Stage } from '../types';

const barrages = [
  {
    id: 'barrage-1',
    nickname: '有梗海獭',
    content: '“选择很多”不等于“自由很多”！',
    side: 'affirmative' as const,
    createdAt: '2026-08-08T11:02:00.000Z',
    status: 'visible' as const,
  },
  {
    id: 'barrage-2',
    nickname: '醒目袋鼠',
    content: '反方这句把我拉回来了',
    side: 'negative' as const,
    createdAt: '2026-08-08T11:02:08.000Z',
    status: 'visible' as const,
  },
  {
    id: 'barrage-3',
    nickname: '沉着水豚',
    content: '先别急，听完这一轮再站',
    side: null,
    createdAt: '2026-08-08T11:02:14.000Z',
    status: 'visible' as const,
  },
  {
    id: 'barrage-4',
    nickname: '犀利雨燕',
    content: '好笑，但论点还差临门一脚',
    side: 'negative' as const,
    createdAt: '2026-08-08T11:02:19.000Z',
    status: 'visible' as const,
  },
];

export function getMockSnapshot(stage: Stage = 'debate'): LiveSnapshot {
  const countsByStage = {
    lobby: { affirmative: 0, negative: 0, undecided: 74, online: 74, initialUnaligned: 0 },
    opening: { affirmative: 0, negative: 0, undecided: 186, online: 186, initialUnaligned: 0 },
    initial: { affirmative: 118, negative: 92, undecided: 37, online: 247, initialUnaligned: 0 },
    debate: { affirmative: 142, negative: 106, undecided: 19, online: 261, initialUnaligned: 19 },
    ending: { affirmative: 151, negative: 103, undecided: 18, online: 268, initialUnaligned: 18 },
    result: { affirmative: 158, negative: 102, undecided: 18, online: 255, initialUnaligned: 18 },
    closed: { affirmative: 158, negative: 102, undecided: 18, online: 41, initialUnaligned: 18 },
  } satisfies Record<Stage, LiveSnapshot['counts']>;

  return {
    version: 42,
    event: {
      id: 'show-2026-summer-01',
      title: '年轻人的选择越多，真的越自由吗？',
      seriesName: '当前脱口秀场',
      venue: '夏夜剧场 · A 厅',
      joinCode: 'TALK88',
      stage,
      lockEndsAt: stage === 'ending' ? new Date(Date.now() + 10_000).toISOString() : null,
    },
    counts: countsByStage[stage],
    conversion:
      stage === 'lobby' || stage === 'opening' || stage === 'initial'
        ? { affirmative: 0, negative: 0 }
        : { affirmative: 14, negative: -14 },
    round:
      stage === 'debate' || stage === 'ending'
        ? {
            id: 'round-4',
            number: 4,
            speaker: '周子航',
            side: 'negative',
            status: stage === 'debate' ? 'speaking' : 'complete',
            startedAt: new Date(Date.now() - 92_000).toISOString(),
            change: { affirmative: 7, negative: -7 },
          }
        : null,
    speakers: [
      { id: 'speaker-linxiaotang', name: '林晓棠', side: 'affirmative' },
      { id: 'speaker-chenmo', name: '陈默', side: 'affirmative' },
      { id: 'speaker-zhouzihang', name: '周子航', side: 'negative' },
      { id: 'speaker-yetang', name: '叶棠', side: 'negative' },
    ],
    barrages: stage === 'lobby' || stage === 'opening' ? barrages.slice(0, 2) : barrages,
    audience: {
      nickname: '冷静海獭',
      stance: stage === 'lobby' || stage === 'opening' ? 'undecided' : 'affirmative',
      muted: false,
    },
    result:
      stage === 'result' || stage === 'closed'
        ? {
            winner: 'affirmative',
            decidedBy: 'conversion',
          }
        : null,
  };
}
