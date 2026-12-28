/** Small building blocks that several screens share. */
import { useEffect, useId, useRef, type ReactNode } from 'react';

interface ChoiceProps<T extends string> {
  label: string;
  /** Each value and the words for it. */
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}

/**
 * A row of options, where one is always picked.
 *
 * <T> is a type parameter, like TypeVar in Python. It ties the options, the value and
 * onChange together, so a Choice of bot speeds can only ever give back a bot speed.
 */
export function Choice<T extends string>(props: ChoiceProps<T>) {
  const { label, options, value, onChange } = props;
  const id = useId();
  return (
    <div className="setting">
      <span id={id}>{label}</span>
      <div className="choice" role="radiogroup" aria-labelledby={id}>
        {(Object.entries(options) as [T, string][]).map(([option, words]) => (
          <label key={option}>
            <input
              type="radio"
              name={id}
              checked={option === value}
              onChange={() => onChange(option)}
            />
            {words}
          </label>
        ))}
      </div>
    </div>
  );
}

interface ToggleProps {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

export function Toggle({ label, hint, value, onChange }: ToggleProps) {
  return (
    <label className="setting">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={value}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

interface ConfirmProps {
  children: ReactNode;
  /** The words on the button that goes ahead. */
  action: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks a question on top of everything else. Show it by adding it to the page. */
export function Confirm({ children, action, onConfirm, onCancel }: ConfirmProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  // showModal keeps taps and VoiceOver inside the question until it is answered.
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} onCancel={onCancel}>
      <p>{children}</p>
      <div className="buttons">
        <button onClick={onCancel}>Cancel</button>
        <button className="primary" onClick={onConfirm}>
          {action}
        </button>
      </div>
    </dialog>
  );
}

/** The heading of a screen, with a way back to the menu. */
export function ScreenHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="screen-header">
      <button onClick={onBack}>Back</button>
      <h1>{title}</h1>
    </header>
  );
}
