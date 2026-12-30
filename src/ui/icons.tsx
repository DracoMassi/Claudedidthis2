import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  Atom,
  BookOpenText,
  Books,
  Camera,
  CaretRight,
  Check,
  CheckCircle,
  Clock,
  CloudArrowUp,
  Desktop,
  DownloadSimple,
  FileText,
  Flask,
  FolderOpen,
  GearSix,
  Graph,
  LinkSimple,
  MagnifyingGlass,
  MathOperations,
  Minus,
  PenNib,
  Plus,
  Scroll,
  ShareNetwork,
  SidebarSimple,
  SlidersHorizontal,
  Sparkle,
  Square,
  SquaresFour,
  Stack,
  TerminalWindow,
  Translate,
  Trash,
  UploadSimple,
  Warning,
  X,
  type IconProps,
} from '@phosphor-icons/react';
import type { ComponentType } from 'react';

export type MatiereMeta = {
  icon: ComponentType<IconProps>;
  shortLabel: string;
  hue: string;
};

const MATIERE_META: Record<string, MatiereMeta> = {
  maths: { icon: MathOperations, shortLabel: 'Maths', hue: '#DD0033' },
  physique: { icon: Atom, shortLabel: 'Physique', hue: '#2563EB' },
  chimie: { icon: Flask, shortLabel: 'Chimie', hue: '#0D9488' },
  si: { icon: GearSix, shortLabel: 'SI', hue: '#D97706' },
  informatique: { icon: TerminalWindow, shortLabel: 'Info', hue: '#4F46E5' },
  philosophie: { icon: BookOpenText, shortLabel: 'Philo', hue: '#9333EA' },
  histoire: { icon: Scroll, shortLabel: 'Histoire', hue: '#B45309' },
  anglais: { icon: Translate, shortLabel: 'Anglais', hue: '#0284C7' },
  autre: { icon: SquaresFour, shortLabel: 'Autre', hue: '#64748B' },
};

export function getMatiereMeta(value: string): MatiereMeta {
  return MATIERE_META[value] ?? MATIERE_META.autre;
}

export function MatiereIcon({
  value,
  size = 18,
  neon = false,
  className = '',
}: {
  value: string;
  size?: number;
  neon?: boolean;
  className?: string;
}) {
  const Icon = getMatiereMeta(value).icon;
  return (
    <Icon
      weight="fill"
      size={size}
      aria-hidden="true"
      className={`${neon ? 'icon-neon' : ''} ${className}`.trim()}
    />
  );
}

/** Monogramme « W » minimaliste façon Wikipédia (sans dépendance externe). */
export function WikipediaMark({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className || undefined}
    >
      <path
        d="M3.2 6.5h3.1l2.7 8.8 2.4-7.1-.7-1.7h2.8l2.5 8.8 2.6-8.8h2.2l-3.9 11.4h-2l-2.3-7.6-2.4 7.6h-2L3.2 6.5Z"
        fill="currentColor"
      />
      <line x1="2.8" y1="6.5" x2="6.8" y2="6.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <line x1="17.2" y1="6.5" x2="21.2" y2="6.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  Books,
  Camera,
  CaretRight,
  Check,
  CheckCircle,
  Clock,
  CloudArrowUp,
  Desktop,
  DownloadSimple,
  FileText,
  FolderOpen,
  GearSix,
  Graph,
  LinkSimple,
  MagnifyingGlass,
  MathOperations,
  Minus,
  PenNib,
  Plus,
  Scroll,
  ShareNetwork,
  SidebarSimple,
  SlidersHorizontal,
  Sparkle,
  Square,
  SquaresFour,
  Stack,
  TerminalWindow,
  Trash,
  UploadSimple,
  Warning,
  X,
};
