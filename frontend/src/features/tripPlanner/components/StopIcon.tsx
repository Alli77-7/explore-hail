// أيقونة للمحطات اللي ما لها صورة (غداء، راحة...) بدل المربع الفاضي
import type { ActivityKind } from '../planner.types';

const paths: Record<ActivityKind, string> = {
  attraction: 'M3 20 9 9l4 6 2-3 6 8Z',
  restaurant: 'M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 3c-2 1-3 4-3 8h3v10',
  lunch: 'M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 3c-2 1-3 4-3 8h3v10',
  cafe: 'M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6ZM17 10h1a3 3 0 0 1 0 6h-1M8 3v3M12 3v3',
  rest: 'M20 15A9 9 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z',
};

export default function StopIcon({ kind }: { kind: ActivityKind }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[kind]} />
    </svg>
  );
}
