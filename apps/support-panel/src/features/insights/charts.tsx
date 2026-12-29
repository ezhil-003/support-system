/**
 * Single-series bar charts, so no legend. The pale fill from the theme has an
 * ink frame for contrast, and every value is readable as text.
 */

export interface Datum {
  label: string;
  value: number;
}

const BAR = 'border border-ink hatch-sky';

/** Magnitude across named groups: one row each, the value at its end. */
export function BarList({ data, unit }: { data: Datum[]; unit: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-2">
      {data.map((d) => (
        <li
          key={d.label}
          className="grid grid-cols-[7rem_1fr] items-center gap-2 text-xs"
          title={`${d.label}: ${d.value} ${unit}`}
        >
          <span className="truncate text-ink-soft">{d.label}</span>
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={d.value > 0 ? `h-4 ${BAR}` : 'h-4'}
              style={{ width: `${(d.value / max) * 85}%` }}
            />
            <span className="font-bold tabular-nums">
              {d.value.toLocaleString()}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Change over days: columns, with the peak labelled and a table behind it. */
export function DayColumns({ data, unit }: { data: Datum[]; unit: string }) {
  const max = Math.max(0, ...data.map((d) => d.value));
  const day = (date: string) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-ink-faint">
        Peak: {max.toLocaleString()} {unit} in a day
      </p>
      <div
        aria-hidden="true"
        className="flex h-32 items-end gap-0.5 border-b-2 border-ink"
      >
        {data.map((d) => (
          <div
            key={d.label}
            className="group flex h-full flex-1 items-end"
            title={`${day(d.label)}: ${d.value.toLocaleString()} ${unit}`}
          >
            <div
              className={
                d.value > 0
                  ? `w-full border-b-0 ${BAR} group-hover:bg-accent`
                  : 'w-full'
              }
              style={{ height: `${max ? (d.value / max) * 100 : 0}%` }}
            />
          </div>
        ))}
      </div>
      <p className="flex justify-between text-[11px] text-ink-faint">
        <span>{data[0] ? day(data[0].label) : null}</span>
        <span>{data.at(-1) ? day(data.at(-1)!.label) : null}</span>
      </p>
      <details className="text-xs">
        <summary className="text-ink-soft">Show as table</summary>
        <table className="mt-2 w-full">
          <thead>
            <tr className="text-left">
              <th scope="col">Day</th>
              <th scope="col" className="text-right">
                {unit}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label} className="border-t border-line">
                <td>{day(d.label)}</td>
                <td className="text-right tabular-nums">
                  {d.value.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
