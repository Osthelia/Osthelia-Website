import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { Icon } from "./icons.tsx";

type Column<Row> = { label: string; value: (row: Row) => string | number };
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function SortableTable<Row>({
  label,
  columns,
  rows,
  children,
}: {
  label: string;
  columns: readonly Column<Row>[];
  rows: Row[];
  children: (row: Row) => ComponentChildren;
}) {
  const [sort, setSort] = useState<{ index: number; direction: "ascending" | "descending" }>();
  const sortedRows = sort
    ? rows.toSorted((left, right) => {
        const { value } = columns[sort.index]!;
        const a = value(left);
        const b = value(right);
        const comparison = typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));
        return sort.direction === "ascending" ? comparison : -comparison;
      })
    : rows;

  return (
    <div class="table-scroll">
      <table class="sortable-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map(({ label }, index) => {
              const direction = sort?.index === index ? sort.direction : undefined;
              return (
                <th scope="col" key={label} aria-sort={direction}>
                  <button type="button" onClick={() => setSort({ index, direction: direction === "ascending" ? "descending" : "ascending" })}>
                    {label} <Icon name={direction === "ascending" ? "sortUp" : direction === "descending" ? "sortDown" : "sort"} />
                  </button>
                </th>
              );
            })}
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>{sortedRows.map(children)}</tbody>
      </table>
    </div>
  );
}
