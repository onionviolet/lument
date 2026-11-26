export const questionPageStart = (page: number, total: number, size: number) =>
  Math.max(0, Math.min(page, Math.ceil(total / size) - 1)) * size;

export function QuestionPager({ label, first, total, size, onPage, unit = "questions" }: {
  label: string;
  unit?: "questions" | "quizzes";
  first: number;
  total: number;
  size: number;
  onPage: (page: number) => void;
}) {
  if (total <= size) return null;
  const page = Math.floor(first / size);
  return <nav className="row wrap" aria-label={label}>
    <button disabled={first === 0} onClick={() => onPage(page - 1)}>Previous {unit}</button>
    <button disabled={first + size >= total} onClick={() => onPage(page + 1)}>Next {unit}</button>
  </nav>;
}
