'use client';

import { useState } from 'react';
import { listComments, postComment } from '@/services/contents';
import { ApiError } from '@/services/api';
import { CommentItem } from './CommentItem';
import type { CommentNode } from '@/types/content';

interface CommentSectionProps {
  contentId: string;
  initialItems: CommentNode[];
}

/** 评论区：楼中楼两层展示 + 登录后发表评论（未登录 401 时提示去登录） */
export function CommentSection({ contentId, initialItems }: CommentSectionProps) {
  const [items, setItems] = useState<CommentNode[]>(initialItems);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [replyTo, setReplyTo] = useState<CommentNode | null>(null);

  async function refresh(): Promise<void> {
    const { items: fresh } = await listComments(contentId);
    setItems(fresh);
  }

  async function submit(): Promise<void> {
    setError('');
    if (text.trim().length === 0) {
      setError('评论内容不能为空');
      return;
    }
    try {
      await postComment(contentId, text, replyTo ? Number(replyTo.id) : undefined);
      setText('');
      setReplyTo(null);
      await refresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('请先登录后再评论');
      } else {
        setError(err instanceof Error ? err.message : '评论失败');
      }
    }
  }

  return (
    <section className="comments">
      <h2>评论（{items.length}）</h2>
      <div className="comment-box">
        {replyTo && (
          <p className="replying">
            回复 @{replyTo.username}：
            <button className="btn-light btn" type="button" onClick={() => setReplyTo(null)}>
              取消回复
            </button>
          </p>
        )}
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={replyTo ? `回复 @${replyTo.username}…` : '写下你的看法…'}
        />
        {error && (
          <p className="form-error">
            {error}
            {error.includes('登录') && <a href="/login">去登录</a>}
          </p>
        )}
        <button className="btn" type="button" onClick={submit}>
          发表评论
        </button>
      </div>
      <div className="comment-list">
        {items.map(comment => (
          <CommentItem key={comment.id} comment={comment} onReply={setReplyTo} />
        ))}
      </div>
    </section>
  );
}
