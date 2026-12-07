import { useCallback, useState } from "react";

export type StoredValueParser<TValue> = (stored: string | null) => TValue;
export type StoredValueSetter<TValue> = (value: TValue) => void;
type StoredValueState<TValue> = [value: TValue, setValue: StoredValueSetter<TValue>];

function readStorage(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    // Storage can be unavailable (private windows, blocked site data).
    return null;
  }
}

/** A per-browser preference. `parse` turns whatever is stored, including nothing, into a valid value. */
export function useStoredValue<TValue>(key: string, parse: StoredValueParser<TValue>): StoredValueState<TValue> {
  const [value, setValue] = useState<TValue>(() => parse(readStorage(key)));

  const storeValue = useCallback(
    (nextValue: TValue) => {
      setValue(nextValue);
      try {
        localStorage.setItem(key, typeof nextValue === "string" ? nextValue : JSON.stringify(nextValue));
      } catch {
        // Keep the in-memory choice when storage is unavailable.
      }
    },
    [key],
  );

  return [value, storeValue];
}
