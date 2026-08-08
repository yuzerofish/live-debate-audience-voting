import { useState } from 'react';
import { Countdown } from '../components/Countdown';
import { PersuasionLine } from '../components/PersuasionLine';
import { ResultPanel } from '../components/ResultPanel';
import { Notice, StageChrome, StageKicker } from '../components/StageChrome';
import { useLiveEvent } from '../hooks/useLiveEvent';
import type { LiveActions, LiveSnapshot, Side } from '../types';
import { stanceLabels } from '../types';

function AudienceIdentity({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  const stance = snapshot.audience.stance;
  return (
    <div className={`audience-identity audience-identity--${stance}`}>
      <div className="avatar-glyph" aria-hidden="true">{snapshot.audience.nickname.slice(0, 1)}</div>
      <div>
        <span>{snapshot.audience.nickname}</span>
        <strong>{stance === 'undecided' ? '等待你站队' : `你当前站在${stanceLabels[stance]}`}</strong>
      </div>
      <i aria-hidden="true" />
    </div>
  );
}

function StanceButtons({
  snapshot,
  onChange,
  disabled = false,
}: {
  snapshot: LiveSnapshot;
  onChange: (side: Side) => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <div className="stance-buttons">
      <button
        className={`stance-button stance-button--affirmative ${snapshot.audience.stance === 'affirmative' ? 'is-active' : ''}`}
        type="button"
        onClick={() => onChange('affirmative')}
        aria-pressed={snapshot.audience.stance === 'affirmative'}
        disabled={disabled}
      >
        <span>支持命题</span>
        <strong>站正方</strong>
        <i aria-hidden="true">→</i>
      </button>
      <button
        className={`stance-button stance-button--negative ${snapshot.audience.stance === 'negative' ? 'is-active' : ''}`}
        type="button"
        onClick={() => onChange('negative')}
        aria-pressed={snapshot.audience.stance === 'negative'}
        disabled={disabled}
      >
        <span>反对命题</span>
        <strong>站反方</strong>
        <i aria-hidden="true">→</i>
      </button>
    </div>
  );
}

function BarrageComposer({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  const [content, setContent] = useState('');
  const send = () => {
    if (!content.trim()) return;
    void actions.sendBarrage(content);
    setContent('');
  };

  return (
    <section className="audience-barrage">
      <div className="section-heading">
        <div>
          <span>现场弹幕</span>
          <strong>把你的这一句送上大屏</strong>
        </div>
        <small>{content.length}/80</small>
      </div>
      {snapshot.audience.muted ? (
        <div className="muted-message">当前设备暂时不能发送弹幕</div>
      ) : (
        <div className="barrage-composer">
          <label htmlFor="barrage-content" className="sr-only">弹幕内容</label>
          <input
            id="barrage-content"
            value={content}
            maxLength={80}
            onChange={(event) => setContent(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') send();
            }}
            placeholder="这一轮，哪句话打动了你？"
          />
          <button type="button" onClick={send} disabled={!content.trim()} aria-label="发送弹幕">发送</button>
        </div>
      )}
      <div className="audience-barrage__latest">
        {snapshot.barrages.filter((item) => item.status === 'visible').slice(-3).reverse().map((item) => (
          <p key={item.id}><strong>{item.nickname}</strong>{item.content}</p>
        ))}
      </div>
    </section>
  );
}

function AudienceLobby({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="audience-main audience-main--lobby">
      <StageKicker stage="lobby" />
      <span className="audience-question-label">今晚辩题</span>
      <h1>{snapshot.event.title}</h1>
      <div className="audience-waiting">
        <span className="live-orbit"><i /></span>
        <div>
          <strong>欢迎来到现场</strong>
          <p>主持人正在准备，正式开场后会自动更新。</p>
        </div>
      </div>
      <AudienceIdentity snapshot={snapshot} />
    </main>
  );
}

function AudienceOpening({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="audience-main audience-main--opening">
      <StageKicker stage="opening" label="演出已经开始" />
      <span className="audience-question-label">今晚辩题</span>
      <h1>{snapshot.event.title}</h1>
      <div className="audience-opening-cue">
        <span>正方</span>
        <i aria-hidden="true" />
        <strong>先听开场</strong>
        <i aria-hidden="true" />
        <span>反方</span>
      </div>
      <p className="stance-hint">初始站队即将开放，你的第一印象不必保留。</p>
      <AudienceIdentity snapshot={snapshot} />
    </main>
  );
}

function AudienceInitial({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  return (
    <main className="audience-main">
      <StageKicker stage="initial" label="先凭第一印象" />
      <span className="audience-question-label">你此刻更相信哪一边？</span>
      <h1>{snapshot.event.title}</h1>
      <StanceButtons snapshot={snapshot} onChange={(side) => void actions.changeStance(side)} />
      <p className="stance-hint">正式交锋后仍可随时改变立场，没有标准答案。</p>
      <AudienceIdentity snapshot={snapshot} />
    </main>
  );
}

function AudienceDebate({ snapshot, actions }: { snapshot: LiveSnapshot; actions: LiveActions }): JSX.Element {
  return (
    <main className="audience-main audience-main--debate">
      <AudienceIdentity snapshot={snapshot} />
      <div className="mobile-round-card">
        <span>第 {snapshot.round?.number ?? 0} 轮 · {snapshot.round?.side === 'negative' ? '反方发言' : '正方发言'}</span>
        <strong>{snapshot.round?.speaker ?? '等待下一位发言者'}</strong>
        <i aria-hidden="true" />
      </div>
      <section className="audience-question">
        <span>今晚辩题</span>
        <h1>{snapshot.event.title}</h1>
      </section>
      <PersuasionLine counts={snapshot.counts} compact />
      <div className="switch-prompt">
        <strong>{snapshot.audience.stance === 'undecided' ? '现在，站到你相信的一边' : '被说服了吗？你可以随时换边'}</strong>
        <small>你的当前立场以服务端确认结果为准</small>
      </div>
      <StanceButtons snapshot={snapshot} onChange={(side) => void actions.changeStance(side)} />
      <BarrageComposer snapshot={snapshot} actions={actions} />
    </main>
  );
}

function AudienceEnding({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="audience-main audience-main--ending">
      <StageKicker stage="ending" label="最后站队" />
      <h1>{snapshot.event.title}</h1>
      <Countdown endsAt={snapshot.event.lockEndsAt} label="距离锁定立场" />
      <AudienceIdentity snapshot={snapshot} />
      <StanceButtons snapshot={snapshot} onChange={() => undefined} disabled />
      <p className="stance-hint">主持人已开始最后站队；倒计时内请确认你的最终立场。</p>
    </main>
  );
}

function AudienceResult({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="audience-main audience-main--result">
      <AudienceIdentity snapshot={snapshot} />
      <section className="audience-question">
        <span>本场辩题</span>
        <h1>{snapshot.event.title}</h1>
      </section>
      <ResultPanel snapshot={snapshot} compact />
      <p className="result-thanks">观点可以不同，谢谢你认真站过这一边。</p>
    </main>
  );
}

function AudienceClosed({ snapshot }: { snapshot: LiveSnapshot }): JSX.Element {
  return (
    <main className="audience-main audience-main--closed">
      <StageKicker stage="closed" label="本场活动已结束" />
      <h1>谢谢你认真站过这一边。</h1>
      <p className="closed-topic">{snapshot.event.title}</p>
      <AudienceIdentity snapshot={snapshot} />
      <div className="audience-closed-note">
        <strong>立场没有标准答案</strong>
        <span>但每一次改变，都让这场对话真实发生。</span>
      </div>
    </main>
  );
}

export function AudiencePage(): JSX.Element {
  const { snapshot, connection, notice, actions } = useLiveEvent('audience');
  const stage = snapshot.event.stage;
  return (
    <StageChrome
      stage={stage}
      connection={connection}
      venue={snapshot.event.venue}
      roleLabel="观众席"
      className="audience-app"
    >
      {stage === 'lobby' && <AudienceLobby snapshot={snapshot} />}
      {stage === 'opening' && <AudienceOpening snapshot={snapshot} />}
      {stage === 'initial' && <AudienceInitial snapshot={snapshot} actions={actions} />}
      {stage === 'debate' && <AudienceDebate snapshot={snapshot} actions={actions} />}
      {stage === 'ending' && <AudienceEnding snapshot={snapshot} />}
      {stage === 'result' && <AudienceResult snapshot={snapshot} />}
      {stage === 'closed' && <AudienceClosed snapshot={snapshot} />}
      <Notice>{notice}</Notice>
    </StageChrome>
  );
}
