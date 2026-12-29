/** 三类内容共用一张表，type 区分（宪法第 10 条） */
export type ContentType = 'news' | 'review' | 'post';

/** 信息流卡片所需字段（id 为 pg bigint，JSON 序列化后为字符串） */
export interface ContentSummary {
  id: string;
  type: ContentType;
  title: string;
  body: string;
  /** 封面图地址（来自原文页 og:image，无封面为 null） */
  cover_url: string | null;
  publish_at: string;
  /** 点赞数（实时 COUNT 聚合，无缓存字段） */
  like_count?: number;
  /** 一级评论数（不含楼中楼回复，实时 COUNT 聚合） */
  comment_count?: number;
}

/** 详情页字段 */
export interface ContentDetail extends ContentSummary {
  status: string;
  created_at: string;
  source_url: string | null;
  /** 正文图片列表（元素 {url, para}，para 为图片前方正文段数，按序原位插图）；无图为 null */
  body_images: { url: string; para: number }[] | null;
}

/** 互动数据：点赞/点踩计数与当前用户投票态（1=已赞，-1=已踩，0=未投） */
export interface Interactions {
  likeCount: number;
  dislikeCount: number;
  myInteraction: number;
}

/** 评论：楼中楼两层，回复平铺在所属一级评论的 replies 下 */
export interface CommentNode {
  id: string;
  body: string;
  user_id: string;
  username: string;
  parent_id: string | null;
  root_id: string | null;
  created_at: string;
  replies: CommentNode[];
}

/** 登录成功返回的用户信息 */
export interface UserInfo {
  id: string;
  username: string;
  role: string;
}
