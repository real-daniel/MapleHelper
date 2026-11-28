import { useState } from "react";

type ItemLevelInputProps = {
  min: number;
  max: number;
  value: number;
  onCommit: (value: number) => void;
};

export function ItemLevelInput({ min, max, value, onCommit }: ItemLevelInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      type="number"
      min={min}
      max={max}
      value={draft ?? String(value)}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={(event) => {
        if (draft === null) return;

        const level = Number(event.currentTarget.value) || min;
        onCommit(Math.min(max, Math.max(min, level)));
        setDraft(null);
      }}
    />
  );
}
