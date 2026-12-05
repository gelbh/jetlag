import { Box } from "@mantine/core";
import type { KeyboardEvent, ReactNode } from "react";
import type { AdminTablePrefs } from "@/domain/admin/adminTablePrefs";
import { DESK_HAIRLINE } from "../shared/adminSurface";

export interface AdminColumn<Row> {
  id: string;
  label: string;
  defaultVisible: boolean;
  pinned?: boolean;
  numeric?: boolean;
  headerTitle?: string;
  render(row: Row): ReactNode;
  sortValue?(row: Row): number | string | null;
}

export interface AdminDataTableSelection {
  selectedKeys: ReadonlySet<string>;
  onChange(next: Set<string>): void;
}

export interface AdminDataTableProps<Row> {
  columns: AdminColumn<Row>[];
  rows: Row[];
  rowKey(row: Row): string;
  prefs: AdminTablePrefs;
  onPrefsChange(prefs: AdminTablePrefs): void;
  selectedKey?: string | null;
  onOpen(row: Row): void;
  rowMuted?(row: Row): boolean;
  empty?: ReactNode;
  footer?: ReactNode;
  selection?: AdminDataTableSelection;
}

const cellSeparator = "0.5px solid color-mix(in oklch, var(--color-rule) 30%, transparent)";

export function sortAdminRows<Row>(
  rows: readonly Row[],
  column: AdminColumn<Row> | undefined,
  dir: "asc" | "desc",
): Row[] {
  const sortValue = column?.sortValue;
  if (!sortValue) return [...rows];
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: sortValue(row) }))
    .sort((a, b) => {
      if (a.value == null && b.value == null) return a.index - b.index;
      if (a.value == null) return 1;
      if (b.value == null) return -1;
      const delta =
        typeof a.value === "number" && typeof b.value === "number"
          ? a.value - b.value
          : String(a.value).localeCompare(String(b.value));
      return delta === 0 ? a.index - b.index : delta * sign;
    })
    .map((entry) => entry.row);
}

export function AdminDataTable<Row>({
  columns,
  rows,
  rowKey,
  prefs,
  onPrefsChange,
  selectedKey,
  onOpen,
  rowMuted,
  empty,
  footer,
  selection,
}: AdminDataTableProps<Row>) {
  const byId = new Map(columns.map((column) => [column.id, column]));
  const visible = prefs.visible.flatMap((id) => {
    const column = byId.get(id);
    return column ? [column] : [];
  });
  const sorted = prefs.sort ? sortAdminRows(rows, byId.get(prefs.sort.id), prefs.sort.dir) : rows;
  const rowHeight = prefs.density === "compact" ? 40 : 48;
  const visibleKeys = sorted.map((row) => rowKey(row));
  const allVisibleSelected =
    Boolean(selection) &&
    visibleKeys.length > 0 &&
    visibleKeys.every((key) => selection!.selectedKeys.has(key));
  const someVisibleSelected =
    Boolean(selection) && visibleKeys.some((key) => selection!.selectedKeys.has(key));

  const cycleSort = (id: string) => {
    const current = prefs.sort;
    const next =
      current?.id !== id
        ? { id, dir: "desc" as const }
        : current.dir === "desc"
          ? { id, dir: "asc" as const }
          : null;
    onPrefsChange({ ...prefs, sort: next });
  };

  const onRowKey = (event: KeyboardEvent, row: Row) => {
    if (event.key === "Enter" && event.target === event.currentTarget) {
      event.preventDefault();
      onOpen(row);
    }
  };

  const toggleKey = (key: string) => {
    if (!selection) return;
    const next = new Set(selection.selectedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    selection.onChange(next);
  };

  const toggleAllVisible = () => {
    if (!selection) return;
    const next = new Set(selection.selectedKeys);
    if (allVisibleSelected) {
      for (const key of visibleKeys) next.delete(key);
    } else {
      for (const key of visibleKeys) next.add(key);
    }
    selection.onChange(next);
  };

  const checkboxCell = (content: ReactNode, index: number, opts?: { header?: boolean }) => (
    <Box
      component={opts?.header ? "th" : "td"}
      scope={opts?.header ? "col" : undefined}
      style={{
        position: opts?.header ? "sticky" : undefined,
        top: opts?.header ? 0 : undefined,
        zIndex: opts?.header ? 1 : undefined,
        background: opts?.header ? "var(--color-surface-panel)" : undefined,
        height: opts?.header ? 34 : rowHeight,
        width: 36,
        padding: "0 8px",
        borderBottom: DESK_HAIRLINE,
        borderLeft: index > 0 ? cellSeparator : undefined,
        verticalAlign: "middle",
      }}
    >
      {content}
    </Box>
  );

  return (
    <Box style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
      <Box
        component="table"
        style={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: 13,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        <thead>
          <tr>
            {selection
              ? checkboxCell(
                  <input
                    type="checkbox"
                    aria-label="Select all visible rows"
                    checked={allVisibleSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someVisibleSelected && !allVisibleSelected;
                    }}
                    onChange={toggleAllVisible}
                    onClick={(event) => event.stopPropagation()}
                  />,
                  0,
                  { header: true },
                )
              : null}
            {visible.map((column, index) => {
              const sortable = Boolean(column.sortValue);
              const active = prefs.sort?.id === column.id ? prefs.sort : null;
              const borderIndex = selection ? index + 1 : index;
              return (
                <Box
                  component="th"
                  key={column.id}
                  scope="col"
                  title={column.headerTitle}
                  aria-sort={
                    active ? (active.dir === "desc" ? "descending" : "ascending") : undefined
                  }
                  style={{
                    position: "sticky",
                    top: 0,
                    zIndex: 1,
                    background: "var(--color-surface-panel)",
                    height: 34,
                    padding: 0,
                    borderBottom: DESK_HAIRLINE,
                    borderLeft: borderIndex > 0 ? cellSeparator : undefined,
                    textAlign: column.numeric ? "right" : "left",
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: "0.06em",
                    textTransform: "uppercase",
                    whiteSpace: "nowrap",
                    color: active ? "var(--color-ink)" : "var(--color-ink-muted)",
                  }}
                >
                  {sortable ? (
                    <Box
                      component="button"
                      type="button"
                      className="admin-unstyled-control"
                      onClick={() => cycleSort(column.id)}
                      style={{
                        boxSizing: "border-box",
                        display: "block",
                        width: "100%",
                        height: 34,
                        lineHeight: "34px",
                        padding: "0 10px",
                        cursor: "pointer",
                      }}
                    >
                      {column.label}
                      {active && (
                        <Box
                          component="span"
                          aria-hidden="true"
                          style={{ color: "var(--color-flag)" }}
                        >
                          {active.dir === "desc" ? " ↓" : " ↑"}
                        </Box>
                      )}
                    </Box>
                  ) : (
                    <Box component="span" style={{ display: "block", padding: "0 10px" }}>
                      {column.label}
                    </Box>
                  )}
                </Box>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const key = rowKey(row);
            const selected = key === selectedKey;
            const muted = rowMuted?.(row) ?? false;
            const checked = selection?.selectedKeys.has(key) ?? false;
            return (
              <Box
                component="tr"
                key={key}
                tabIndex={0}
                aria-current={selected ? "true" : undefined}
                data-selected={selected ? "true" : undefined}
                onClick={() => onOpen(row)}
                onKeyDown={(event: KeyboardEvent) => onRowKey(event, row)}
                style={{ cursor: "pointer" }}
              >
                {selection ? (
                  <Box
                    component="td"
                    style={{
                      height: rowHeight,
                      width: 36,
                      padding: "0 8px",
                      borderBottom: DESK_HAIRLINE,
                      verticalAlign: "middle",
                      background: selected ? "var(--color-flag-soft)" : undefined,
                      boxShadow: selected ? "inset 3px 0 0 var(--color-flag)" : undefined,
                    }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select row ${key}`}
                      checked={checked}
                      onChange={() => toggleKey(key)}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </Box>
                ) : null}
                {visible.map((column, index) => {
                  const borderIndex = selection ? index + 1 : index;
                  return (
                    <Box
                      component="td"
                      key={column.id}
                      style={{
                        height: rowHeight,
                        padding: "0 10px",
                        borderBottom: DESK_HAIRLINE,
                        borderLeft: borderIndex > 0 ? cellSeparator : undefined,
                        whiteSpace: "nowrap",
                        textAlign: column.numeric ? "right" : "left",
                        color: muted ? "var(--color-ink-muted)" : "var(--color-ink-secondary)",
                        background: selected ? "var(--color-flag-soft)" : undefined,
                        boxShadow:
                          selected && !selection && index === 0
                            ? "inset 3px 0 0 var(--color-flag)"
                            : undefined,
                      }}
                    >
                      {column.render(row)}
                    </Box>
                  );
                })}
              </Box>
            );
          })}
        </tbody>
      </Box>
      {sorted.length === 0 && empty}
      {footer}
    </Box>
  );
}
