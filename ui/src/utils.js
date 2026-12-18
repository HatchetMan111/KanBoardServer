export const COLOR_META = {
  yellow: { hex: '#eab308', soft: '#fef3c7', ink: '#854d0e', label: 'Gelb' },
  blue: { hex: '#3b82f6', soft: '#dbeafe', ink: '#1e40af', label: 'Blau' },
  green: { hex: '#22c55e', soft: '#dcfce7', ink: '#166534', label: 'Grün' },
  purple: { hex: '#a855f7', soft: '#f3e8ff', ink: '#6b21a8', label: 'Lila' },
  red: { hex: '#ef4444', soft: '#fee2e2', ink: '#991b1b', label: 'Rot' },
  orange: { hex: '#f97316', soft: '#ffedd5', ink: '#9a3412', label: 'Orange' },
  grey: { hex: '#94a3b8', soft: '#f1f5f9', ink: '#334155', label: 'Grau' },
  brown: { hex: '#8d6e63', soft: '#efebe9', ink: '#4e342e', label: 'Braun' },
  deep_orange: { hex: '#ea580c', soft: '#ffedd5', ink: '#7c2d12', label: 'Dunkles Orange' },
  dark_grey: { hex: '#475569', soft: '#e2e8f0', ink: '#1e293b', label: 'Dunkelgrau' },
  pink: { hex: '#ec4899', soft: '#fce7f3', ink: '#9d174d', label: 'Pink' },
  teal: { hex: '#14b8a6', soft: '#ccfbf1', ink: '#115e59', label: 'Türkis' },
  cyan: { hex: '#06b6d4', soft: '#cffafe', ink: '#155e75', label: 'Cyan' },
  lime: { hex: '#84cc16', soft: '#ecfccb', ink: '#3f6212', label: 'Limette' },
  light_green: { hex: '#65a30d', soft: '#ecfccb', ink: '#365314', label: 'Hellgrün' },
  amber: { hex: '#f59e0b', soft: '#fef3c7', ink: '#92400e', label: 'Bernstein' },
};

export function colorMeta(colorId) {
  const key = String(colorId || '').toLowerCase().replace(/-/g, '_');
  return COLOR_META[key] || COLOR_META.grey;
}

export const TASK_COLOR_IDS = [
  'yellow', 'blue', 'green', 'purple', 'red', 'orange', 'grey', 'brown',
  'deep_orange', 'dark_grey', 'pink', 'teal', 'cyan', 'lime', 'light_green', 'amber',
];

const PROJECT_PALETTES = [
  { from: '#f59e0b', to: '#f97316', solid: '#f59e0b', ink: '#1c1917' },
  { from: '#4f46e5', to: '#7c3aed', solid: '#4f46e5', ink: '#ffffff' },
  { from: '#0ea5e9', to: '#06b6d4', solid: '#0ea5e9', ink: '#1c1917' },
  { from: '#10b981', to: '#14b8a6', solid: '#10b981', ink: '#1c1917' },
  { from: '#ec4899', to: '#f43f5e', solid: '#ec4899', ink: '#1c1917' },
  { from: '#6d28d9', to: '#9333ea', solid: '#6d28d9', ink: '#ffffff' },
  { from: '#f97316', to: '#ef4444', solid: '#f97316', ink: '#1c1917' },
  { from: '#14b8a6', to: '#0ea5e9', solid: '#14b8a6', ink: '#1c1917' },
];

export function projectPalette(project) {
  const id = typeof project === 'object' && project ? project.id : project;
  const seed = Number(id) || 0;
  return PROJECT_PALETTES[Math.abs(seed) % PROJECT_PALETTES.length];
}

const AVATAR_PALETTE = [
  ['#fde68a', '#92400e'], ['#bfdbfe', '#1e3a8a'], ['#bbf7d0', '#14532d'],
  ['#ddd6fe', '#4c1d95'], ['#fecdd3', '#881337'], ['#fed7aa', '#7c2d12'],
  ['#a5f3fc', '#155e75'], ['#f5d0fe', '#701a75'], ['#c7d2fe', '#312e81'],
];

export function avatarStyle(name) {
  const text = String(name || '?');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  const [bg, fg] = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  return { background: bg, color: fg };
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function projectInitials(project) {
  const source = project?.identifier || project?.name || '?';
  return String(source).trim().slice(0, 2).toUpperCase();
}

export function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function dueMeta(timestamp) {
  const ts = Number(timestamp) || 0;
  if (!ts) return null;
  const due = startOfDay(new Date(ts * 1000));
  const today = startOfDay();
  const diffDays = Math.round((due.getTime() - today.getTime()) / 86400000);
  const dateLabel = due.toLocaleDateString('de-DE', { day: '2-digit', month: 'short' });
  if (diffDays < 0) return { tone: 'overdue', label: dateLabel, longLabel: `Überfällig · ${dateLabel}` };
  if (diffDays === 0) return { tone: 'today', label: 'Heute', longLabel: `Heute · ${dateLabel}` };
  if (diffDays === 1) return { tone: 'soon', label: 'Morgen', longLabel: `Morgen · ${dateLabel}` };
  if (diffDays <= 7) return { tone: 'soon', label: due.toLocaleDateString('de-DE', { weekday: 'short' }), longLabel: dateLabel };
  const sameYear = due.getFullYear() === today.getFullYear();
  const label = sameYear ? dateLabel : due.toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: '2-digit' });
  return { tone: 'normal', label, longLabel: dateLabel };
}

export function formatDate(ts) {
  if (!ts) return '';
  return new Date(ts * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });
}

export function formatRelative(ts) {
  if (!ts) return '';
  const diff = Math.round(Date.now() / 1000) - Number(ts);
  if (diff < 60) return 'gerade eben';
  if (diff < 3600) return `vor ${Math.floor(diff / 60)} Min.`;
  if (diff < 86400) return `vor ${Math.floor(diff / 3600)} Std.`;
  if (diff < 172800) return 'gestern';
  if (diff < 604800) return `vor ${Math.floor(diff / 86400)} Tagen`;
  return new Date(Number(ts) * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function toDateInput(ts) {
  if (!ts) return '';
  const d = new Date(Number(ts) * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fromDateInput(value) {
  if (!value) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return Math.floor(new Date(`${value}T00:00:00`).getTime() / 1000);
  }
  return Math.floor(new Date(value).getTime() / 1000) || 0;
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Hallo';
  if (h < 22) return 'Guten Abend';
  return 'Gute Nacht';
}

export function todayLabel() {
  return new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}
