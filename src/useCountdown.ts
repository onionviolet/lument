import { useEffect, useRef, useState } from "react";

export const remainingSeconds = (deadline: number, now: number) =>
  Math.max(0, Math.ceil((deadline - now) / 1000));

// Ticks once a second only while a deadline exists, and calls onExpire once
// when it passes. Returns the seconds left, or undefined when nothing is timed.
export function useCountdown(
  deadline: number | undefined,
  onExpire: () => void,
) {
  const [now, setNow] = useState(Date.now());
  const expire = useRef(onExpire);
  expire.current = onExpire;
  useEffect(() => {
    if (deadline === undefined) return;
    let fired = false;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (!fired && t >= deadline) {
        fired = true;
        expire.current();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  return deadline === undefined ? undefined : remainingSeconds(deadline, now);
}

// A clock that ticks every `ms` only while `active`, e.g. a live elapsed timer
// or a coarse refresh for "Due now" labels.
export function useClock(ms: number, active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms, active]);
  return now;
}
