import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatNumber } from '../lib/format';
import { Button } from './ui';

export function Pager({ offset, limit, total, count, onChange }: { offset: number; limit: number; total?: number; count: number; onChange: (offset: number) => void }) {
  const end = offset + count;
  const hasNext = total !== undefined ? end < total : count === limit;
  if (offset === 0 && !hasNext) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
      <span>
        {count ? `${formatNumber(offset + 1)}–${formatNumber(end)}` : '0'}
        {total !== undefined && ` de ${formatNumber(total)}`}
      </span>
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))} icon={<ChevronLeft className="size-3.5" aria-hidden />}>
          Anterior
        </Button>
        <Button size="sm" variant="ghost" disabled={!hasNext} onClick={() => onChange(offset + limit)}>
          Siguiente <ChevronRight className="size-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
