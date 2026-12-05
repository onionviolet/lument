import { useEffect, useRef } from "react";
import { useClock, useCountdown } from "./useCountdown";

const two = (n: number) => String(n).padStart(2, "0");

/** m:ss under an hour, h:mm:ss under a day, then whole days, so a run resumed weeks later stays readable. */
export const clockText = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  if (s >= 86400) {
    const days = Math.floor(s / 86400);
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
};

export default function QuizClock({ started, deadline, expire, announce }: {
  started: number;
  deadline?: number;
  expire: () => void;
  announce: (message: string) => void;
}) {
  const remaining = useCountdown(deadline, expire);
  const now = useClock(1000, deadline === undefined);
  const previous = useRef(remaining);
  useEffect(() => {
    const before = previous.current;
    previous.current = remaining;
    if (remaining === undefined || remaining <= 0 || before === undefined) return;
    if (before > 60 && remaining <= 60) announce("One minute remains.");
    else if (before > 300 && remaining <= 300) announce("Five minutes remain.");
  }, [remaining, announce]);
  if (remaining !== undefined) return <span role="timer" aria-label="Time remaining"
    className={`quiz-timer${remaining <= 300 ? " low" : ""}`}>{clockText(remaining)}</span>;
  return <span className="quiz-timer muted" aria-label="Time since you started">
    {clockText((now - started) / 1000)}
  </span>;
}
