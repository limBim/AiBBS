'use client';

import { formatDate } from '@/utils/formatDate';
import type { CommentNode } from '@/types/content';

interface CommentItemProps {
  comment: CommentNode;
  onReply: (comment: CommentNode) => void;
}

/** 单条评论 + 楼中楼回复（两层平铺，回复的回复都挂在一级评论下） */
export function CommentItem({ comment, onReply }: CommentItemProps) {
  return (
    <div className="comment">
      <div className="comment-head">
        <span className="comment-user">{comment.username}</span>
        <time>{formatDate(comment.created_at)}</time>
        <button className="reply-btn" type="button" onClick={() => onReply(comment)}>
          回复
        </button>
      </div>
      <p className="comment-body">{comment.body}</p>
      {comment.replies.length > 0 && (
        <div className="replies">
          {comment.replies.map(reply => (
            <div key={reply.id} className="comment">
              <div className="comment-head">
                <span className="comment-user">{reply.username}</span>
                <time>{formatDate(reply.created_at)}</time>
                <button className="reply-btn" type="button" onClick={() => onReply(reply)}>
                  回复
                </button>
              </div>
              <p className="comment-body">{reply.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
