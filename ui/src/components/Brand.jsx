export default function BrandMark({ size = 34 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="brand-mark"
    >
      <defs>
        <linearGradient id="kb-brand-grad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFD234" />
          <stop offset="1" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#kb-brand-grad)" />
      <rect x="9" y="10" width="6" height="15" rx="2" fill="#1C1917" />
      <rect x="17" y="10" width="6" height="20" rx="2" fill="#1C1917" opacity="0.86" />
      <rect x="25" y="10" width="6" height="10" rx="2" fill="#1C1917" opacity="0.7" />
    </svg>
  );
}
