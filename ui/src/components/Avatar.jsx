import { avatarStyle, initials } from '../utils.js';

export default function Avatar({ name, size = 28, className = '' }) {
  const label = String(name || '?');
  return (
    <span
      className={`avatar ${className}`}
      style={{
        ...avatarStyle(label),
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.38)),
      }}
      title={label}
      aria-label={label}
    >
      {initials(label)}
    </span>
  );
}
