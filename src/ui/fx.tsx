import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type Fx = 'magnetic' | 'shine' | 'spotlight';

export const fxClass = (_fx?: Fx): string => '';

export function FxButton({ fx: _fx, className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { fx?: Fx }) {
  return (
    <button {...rest} className={className.trim()}>
      {children}
    </button>
  );
}

export function Magnetic({ children }: { children: ReactNode; disabled?: boolean }) {
  return <>{children}</>;
}
