import { listContents } from '@/services/contents';
import { PostCard } from '@/components/PostCard';
import { Pagination } from '@/components/Pagination';

export const dynamic = 'force-dynamic';

const PAGE_SIZES = [10, 20, 50];

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; limit?: string }>;
}) {
  const sp = await searchParams;
  const pageRaw = Number(sp.page);
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const sizeRaw = Number(sp.limit);
  const pageSize = PAGE_SIZES.includes(sizeRaw) ? sizeRaw : 10;

  const { items, total, totalPages } = await listContents(page, pageSize);

  return (
    <div>
      <div className="feed">
        {items.map(content => (
          <PostCard key={content.id} content={content} />
        ))}
        {items.length === 0 && <p className="empty">暂无内容</p>}
      </div>
      <Pagination page={page} totalPages={totalPages} pageSize={pageSize} total={total} />
    </div>
  );
}
