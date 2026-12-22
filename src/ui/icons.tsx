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
  Lightning,
  MagnifyingGlass,
  MathOperations,
  Scroll,
  SlidersHorizontal,
  Sparkle,
  SquaresFour,
  Stack,
  TerminalWindow,
  Translate,
  Trash,
  UploadSimple,
  Warning,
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

export {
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
  Lightning,
  MagnifyingGlass,
  MathOperations,
  Scroll,
  SlidersHorizontal,
  Sparkle,
  SquaresFour,
  Stack,
  TerminalWindow,
  Translate,
  Trash,
  UploadSimple,
  Warning,
};
