export default function MatrixFields({ rows, columns, values, change }: {
  rows: number;
  columns: number;
  values: string[];
  change?: (values: string[]) => void;
}) {
  const rowIndexes = Array.from({ length: rows }, (_, row) => row);
  const columnIndexes = Array.from({ length: columns }, (_, column) => column);
  return (
    <div className="matrix-scroll">
      <table className="quiz-table">
        <caption>Matrix entries</caption>
        <thead>
          <tr>
            <td />
            {columnIndexes.map((column) => <th key={column} scope="col">{column + 1}</th>)}
          </tr>
        </thead>
        <tbody>
          {rowIndexes.map((row) => (
            <tr key={row}>
              <th scope="row">{row + 1}</th>
              {columnIndexes.map((column) => {
                const index = row * columns + column;
                return (
                  <td key={column}>
                    <input aria-label={`Row ${row + 1}, column ${column + 1}`} inputMode="decimal"
                      value={values[index] ?? ""} readOnly={!change}
                      onChange={(event) => {
                        const next = Array.from({ length: rows * columns }, (_, i) =>
                          i === index ? event.target.value : values[i] ?? "",
                        );
                        change?.(next.some((value) => value.trim()) ? next : []);
                      }} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
