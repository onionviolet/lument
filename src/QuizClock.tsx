import { useEffect, useRef } from "react";
import { useClock, useCountdown } from "./useCountdown";

const mmss = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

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
    className={`quiz-timer${remaining <= 300 ? " low" : ""}`}>{mmss(remaining)}</span>;
  return <span className="quiz-timer muted" aria-label="Time since you started">
    {mmss(Math.max(0, Math.floor((now - started) / 1000)))}
  </span>;
}
