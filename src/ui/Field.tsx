import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

type Base = {
  label: string;
  hint?: string;
  fieldStyle?: CSSProperties;
  /** Exemples affichés en auto-typing fluide quand le champ est vide et inactif. */
  autoTypeSamples?: string[];
};

function useAutoType(samples: string[] | undefined, active: boolean): string {
  const [text, setText] = useState('');
  const key = samples ? samples.join('\0') : '';

  useEffect(() => {
    if (!active || !samples || samples.length === 0) {
      setText('');
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setText(samples[0]);
      return;
    }
    let idx = 0;
    let charIdx = 0;
    let deleting = false;
    let timer = 0;
    let alive = true;

    const tick = () => {
      if (!alive) return;
      const word = samples[idx % samples.length];
      if (!deleting) {
        charIdx += 1;
        setText(word.slice(0, charIdx));
        if (charIdx >= word.length) {
          deleting = true;
          timer = window.setTimeout(tick, 1750);
        } else {
          timer = window.setTimeout(tick, 44 + Math.random() * 28);
        }
      } else {
        charIdx -= 1;
        setText(word.slice(0, Math.max(0, charIdx)));
        if (charIdx <= 0) {
          deleting = false;
          idx = (idx + 1) % samples.length;
          timer = window.setTimeout(tick, 360);
        } else {
          timer = window.setTimeout(tick, 22);
        }
      }
    };

    timer = window.setTimeout(tick, 280);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);

  return text;
}

export function TextField({ label, hint, fieldStyle, autoTypeSamples, onFocus, onBlur, value, defaultValue, ...rest }: Base & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const isEmpty = value !== undefined ? String(value).length === 0 : defaultValue === undefined || String(defaultValue).length === 0;
  const typed = useAutoType(autoTypeSamples, isEmpty && !focused);
  const showOverlay = Boolean(autoTypeSamples && autoTypeSamples.length > 0 && isEmpty && !focused);

  return (
    <div className="field field-clean" style={fieldStyle}>
      <label htmlFor={id}>{label}</label>
      <div className="field-control-wrap">
        <input
          id={id}
          aria-describedby={hint ? `${id}-h` : undefined}
          value={value}
          defaultValue={defaultValue}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          {...rest}
          placeholder=" "
        />
        {showOverlay && (
          <span className="field-autotype" aria-hidden="true">
            {typed}
            <span className="field-autotype-caret" />
          </span>
        )}
      </div>
      {hint && <small id={`${id}-h`} className="hint">{hint}</small>}
    </div>
  );
}

export function TextArea({ label, hint, fieldStyle, autoTypeSamples, onFocus, onBlur, value, defaultValue, ...rest }: Base & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const isEmpty = value !== undefined ? String(value).length === 0 : defaultValue === undefined || String(defaultValue).length === 0;
  const typed = useAutoType(autoTypeSamples, isEmpty && !focused);
  const showOverlay = Boolean(autoTypeSamples && autoTypeSamples.length > 0 && isEmpty && !focused);

  return (
    <div className="field field-clean field-clean-area" style={fieldStyle}>
      <label htmlFor={id}>{label}</label>
      <div className="field-control-wrap">
        <textarea
          id={id}
          aria-describedby={hint ? `${id}-h` : undefined}
          value={value}
          defaultValue={defaultValue}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          {...rest}
          placeholder=" "
        />
        {showOverlay && (
          <span className="field-autotype field-autotype-area" aria-hidden="true">
            {typed}
            <span className="field-autotype-caret" />
          </span>
        )}
      </div>
      {hint && <small id={`${id}-h`} className="hint">{hint}</small>}
    </div>
  );
}

export function SelectField({ label, hint, fieldStyle, children, ...rest }: Base & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="field field-select field-clean" style={fieldStyle}>
      <label htmlFor={id}>{label}</label>
      <select id={id} aria-describedby={hint ? `${id}-h` : undefined} {...rest}>{children}</select>
      {hint && <small id={`${id}-h`} className="hint">{hint}</small>}
    </div>
  );
}
