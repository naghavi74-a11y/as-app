import type { ReactNode } from 'react';

function Icon({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const HomeIcon = () => (
  <Icon>
    <path d="M3 11.5 12 4l9 7.5" />
    <path d="M5.5 10v9.5h13V10" />
    <path d="M10 19.5v-5h4v5" />
  </Icon>
);
export const ListIcon = () => (
  <Icon>
    <rect x="4" y="3.5" width="16" height="17" rx="3" />
    <path d="M8 9h8M8 13h8M8 17h5" />
  </Icon>
);
export const ChartIcon = () => (
  <Icon>
    <path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z" />
    <path d="M15 3.8A8.5 8.5 0 0 1 20.2 9H15z" />
  </Icon>
);
export const MoreIcon = () => (
  <Icon>
    <circle cx="5.5" cy="12" r="1.6" />
    <circle cx="12" cy="12" r="1.6" />
    <circle cx="18.5" cy="12" r="1.6" />
  </Icon>
);
export const PlusIcon = ({ size = 28 }: { size?: number }) => (
  <Icon size={size}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);
export const FoodIcon = () => (
  <Icon size={22}>
    <path d="M7 3v8a2 2 0 0 0 2 2v8M7 3v5M11 3v8a2 2 0 0 1-2 2" />
    <path d="M17 21V3c-2 1.5-3 4-3 7v3h3" />
  </Icon>
);
export const CarIcon = () => (
  <Icon size={22}>
    <path d="M5 16V11l2-5h10l2 5v5" />
    <path d="M3.5 16h17v3h-17z" />
    <circle cx="7.5" cy="13" r="0.8" />
    <circle cx="16.5" cy="13" r="0.8" />
  </Icon>
);
export const SalaryIcon = () => (
  <Icon size={22}>
    <rect x="3" y="7" width="18" height="13" rx="2.5" />
    <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18" />
  </Icon>
);
export const ArrowDownIcon = () => (
  <Icon size={20}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </Icon>
);
export const ArrowUpIcon = () => (
  <Icon size={20}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Icon>
);
export const TransferIcon = () => (
  <Icon size={22}>
    <path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4" />
  </Icon>
);
