import { armies } from '../describe';

interface Props {
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}

/** Picks a number of armies. The parent holds the value and is told when it changes. */
export function CountSlider({ min, max, value, onChange }: Props) {
  return (
    <label className="slider">
      <span>{min}</span>
      <input
        type="range"
        aria-label="Armies to move"
        aria-valuetext={armies(value)}
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span>{max}</span>
    </label>
  );
}
