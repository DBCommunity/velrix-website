// Illustrative product art (placeholder until real product photography from samples).
export function FountainArt({ label = "Illustration of the Flow cordless cat water fountain" }: { label?: string }) {
  return (
    <svg viewBox="0 0 400 400" role="img" aria-label={label} width="100%">
      <ellipse cx="200" cy="330" rx="150" ry="22" fill="#cfe5e7" />
      <rect x="95" y="170" width="210" height="160" rx="70" fill="#ffffff" stroke="#d9e6e7" strokeWidth="4" />
      <rect x="95" y="230" width="210" height="16" fill="#eef6f6" />
      <ellipse cx="200" cy="178" rx="105" ry="26" fill="#bfe1e4" />
      <ellipse cx="200" cy="176" rx="88" ry="19" fill="#8fcbd1" />
      <path d="M200 176 C 200 140, 200 120, 200 104" stroke="#5fb3bb" strokeWidth="10" strokeLinecap="round" fill="none" />
      <path d="M200 104 C 170 110, 150 140, 146 168" stroke="#8fcbd1" strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M200 104 C 230 110, 250 140, 254 168" stroke="#8fcbd1" strokeWidth="7" strokeLinecap="round" fill="none" />
      <circle cx="200" cy="100" r="12" fill="#2c7a84" />
      <circle cx="270" cy="290" r="7" fill="#7ad07f" />
      <text x="200" y="300" textAnchor="middle" fontSize="18" fontWeight="700" fill="#2c7a84" fontFamily="system-ui">FLOW</text>
    </svg>
  );
}

export function LogoMark() {
  return (
    <svg className="dot" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="#2c7a84" />
      <path d="M16 7 C 11 13, 9 16, 9 19 a7 7 0 0 0 14 0 c0-3-2-6-7-12z" fill="#fff" />
    </svg>
  );
}
