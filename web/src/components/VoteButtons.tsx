'use client';

import { useState } from 'react';
import { voteContent } from '@/services/contents';
import { ApiError } from '@/services/api';
import type { Interactions } from '@/types/content';

interface VoteButtonsProps {
  contentId: string;
  /** 服务端渲染时预取的初始互动数据（拉取失败时为全 0） */
  initial: Interactions;
}

/** 本地状态机：与服务端投票规则一致，用于乐观更新（服务端以唯一索引保证同一结论） */
function applyVote(prev: Interactions, type: 1 | -1): Interactions {
  if (prev.myInteraction === type) {
    // 同向再点 → 取消
    return type === 1
      ? { ...prev, likeCount: prev.likeCount - 1, myInteraction: 0 }
      : { ...prev, dislikeCount: prev.dislikeCount - 1, myInteraction: 0 };
  }
  if (prev.myInteraction === 0) {
    // 无记录 → 投出
    return type === 1
      ? { ...prev, likeCount: prev.likeCount + 1, myInteraction: 1 }
      : { ...prev, dislikeCount: prev.dislikeCount + 1, myInteraction: -1 };
  }
  // 反向切换
  return type === 1
    ? { ...prev, likeCount: prev.likeCount + 1, dislikeCount: prev.dislikeCount - 1, myInteraction: 1 }
    : { ...prev, likeCount: prev.likeCount - 1, dislikeCount: prev.dislikeCount + 1, myInteraction: -1 };
}

/** 点赞/点踩：先乐观更新高亮与计数，请求失败回滚并提示；未登录复用「去登录」跳转交互 */
export function VoteButtons({ contentId, initial }: VoteButtonsProps) {
  const [state, setState] = useState<Interactions>(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function vote(type: 1 | -1): Promise<void> {
    if (busy) return;
    const snapshot = state;
    setError('');
    // 乐观更新：先渲染翻转结果，再发请求
    setState(applyVote(state, type));
    setBusy(true);
    try {
      const res = await voteContent(contentId, type);
      // 以服务端裁决的投票态为准校正（计数保持乐观值，规则与服务端一致）
      setState(prev => ({ ...prev, myInteraction: res.myInteraction }));
    } catch (err) {
      // 失败回滚到点击前状态
      setState(snapshot);
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录后再点赞');
      } else {
        setError(err instanceof Error ? err.message : '操作失败，请稍后再试');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vote-bar">
      <button
        type="button"
        className={state.myInteraction === 1 ? 'vote-btn active' : 'vote-btn'}
        onClick={() => vote(1)}
      >
        赞 {state.likeCount}
      </button>
      <button
        type="button"
        className={state.myInteraction === -1 ? 'vote-btn active' : 'vote-btn'}
        onClick={() => vote(-1)}
      >
        踩 {state.dislikeCount}
      </button>
      {error && (
        <p className="vote-error">
          {error}
          {error.includes('登录') && <a href="/login">去登录</a>}
        </p>
      )}
    </div>
  );
}
