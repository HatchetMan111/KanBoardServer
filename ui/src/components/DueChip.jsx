import { CalendarDays } from 'lucide-react';
import { dueMeta, cx } from '../utils.js';

export default function DueChip({ ts, long = false, className = '' }) {
  const meta = dueMeta(ts);
  if (!meta) return null;
  return (
    <span className={cx('due-chip', `tone-${meta.tone}`, className)}>
      <CalendarDays size={13} strokeWidth={2.2} />
      {long ? meta.longLabel : meta.label}
    </span>
  );
}
