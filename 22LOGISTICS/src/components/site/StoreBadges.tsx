// "Download on the App Store" / "GET IT ON Google Play" badges.
// Styled after the official store badges: black, rounded, thin grey border,
// store logo on the left and a two-line label.

export const APP_STORE_URL = "https://apps.apple.com/app/22logistics/id6849325346";
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.vendoramarketplace.logistics";

function AppleLogo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function PlayLogo({ className = "" }: { className?: string }) {
  // Four-colour Play triangle: left (blue), top (green), bottom (red), right (yellow).
  return (
    <svg viewBox="0 0 24 26" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="gp-blue" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#00A0FF" />
          <stop offset="1" stopColor="#00E3FF" />
        </linearGradient>
        <linearGradient id="gp-yellow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFBC00" />
          <stop offset="1" stopColor="#FFDA03" />
        </linearGradient>
        <linearGradient id="gp-green" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#00A06F" />
          <stop offset="1" stopColor="#00F076" />
        </linearGradient>
        <linearGradient id="gp-red" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#E22652" />
          <stop offset="1" stopColor="#FF3A44" />
        </linearGradient>
      </defs>
      <path d="M1.6 1.2 13.7 13 1.6 24.8c-.4-.3-.6-.8-.6-1.4V2.6c0-.6.2-1.1.6-1.4z" fill="url(#gp-blue)" />
      <path d="M17.7 9 13.7 13 1.6 1.2c.4-.4 1.1-.4 1.8 0L17.7 9z" fill="url(#gp-green)" />
      <path d="M17.7 17 3.4 25c-.7.4-1.4.3-1.8-.2L13.7 13l4 4z" fill="url(#gp-red)" />
      <path d="m17.7 9 4.2 2.4c1.2.7 1.2 1.8 0 2.5L17.7 17l-4-4 4-4z" fill="url(#gp-yellow)" />
    </svg>
  );
}

type BadgeProps = { size?: "sm" | "md" | "lg"; className?: string };

const SIZES = {
  sm: { box: "h-11 px-3 gap-2 rounded-lg", icon: "h-6 w-6", small: "text-[9px]", big: "text-[15px]" },
  md: { box: "h-12 px-3.5 gap-2.5 rounded-[10px]", icon: "h-7 w-7", small: "text-[10px]", big: "text-[17px]" },
  lg: { box: "h-14 px-4 gap-3 rounded-xl", icon: "h-8 w-8", small: "text-[11px]", big: "text-[20px]" },
} as const;

const base =
  "inline-flex items-center border border-[#A6A6A6] bg-black text-white shadow-sm transition " +
  "hover:-translate-y-0.5 hover:border-white/80 hover:shadow-lg focus-visible:outline-none " +
  "focus-visible:ring-2 focus-visible:ring-white/70";

export function AppStoreBadge({ size = "md", className = "" }: BadgeProps) {
  const s = SIZES[size];
  return (
    <a
      href={APP_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Download 22Logistics on the App Store"
      className={`${base} ${s.box} ${className}`}
    >
      <AppleLogo className={`${s.icon} -mt-0.5 shrink-0`} />
      <span className="flex flex-col items-start leading-none">
        <span className={`${s.small} font-medium tracking-wide`}>Download on the</span>
        <span className={`${s.big} mt-0.5 font-semibold tracking-tight`}>App Store</span>
      </span>
    </a>
  );
}

export function GooglePlayBadge({ size = "md", className = "" }: BadgeProps) {
  const s = SIZES[size];
  return (
    <a
      href={PLAY_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Get 22Logistics on Google Play"
      className={`${base} ${s.box} ${className}`}
    >
      <PlayLogo className={`${s.icon} shrink-0`} />
      <span className="flex flex-col items-start leading-none">
        <span className={`${s.small} font-medium uppercase tracking-wider`}>Get it on</span>
        <span className={`${s.big} mt-0.5 font-semibold tracking-tight`}>Google Play</span>
      </span>
    </a>
  );
}

export function StoreBadges({ size = "md", className = "" }: BadgeProps) {
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      <AppStoreBadge size={size} />
      <GooglePlayBadge size={size} />
    </div>
  );
}
