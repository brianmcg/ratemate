import { useEffect, useState } from 'react';

// A filter box changes on every keystroke, and each distinct value is a request.
// This holds the last one back until the typing stops, so "admin" is one query
// rather than five.
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}
