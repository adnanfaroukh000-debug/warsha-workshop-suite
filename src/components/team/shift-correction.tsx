import { cairoMinute } from "@/lib/team-preview-records";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { translate as tr } from "@/lib/language";
import { formatDateTime } from "@/lib/format";
import type { Shift } from "@/lib/team-preview-records";

// Resolve the Cairo wall clock, including DST boundaries. Ambiguous new times must be reselected.
function resolveTime(wall: string, original?: string) {
  if (original && cairoMinute(original) === wall) return original;
  const clock = Date.parse(wall + ":00Z");
  if (!Number.isFinite(clock)) return undefined;
  const offsets = [-86400000, 86400000].map((delta) => {
    const sample = clock + delta;
    return (
      Date.parse(cairoMinute(new Date(sample).toISOString()) + ":00Z") - sample
    );
  });
  const matches = [...new Set(offsets)]
    .map((offset) => new Date(clock - offset).toISOString())
    .filter((iso) => cairoMinute(iso) === wall);
  return matches.length === 1 ? matches[0] : undefined;
}

export function ShiftCorrection({
  shifts,
  index,
  actor,
  disabled,
  save,
}: {
  shifts: Shift[];
  index: number;
  actor: string;
  disabled: boolean;
  save: (shifts: Shift[]) => Promise<boolean>;
}) {
  const shift = shifts[index]!;
  const [edit, setEdit] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => {
          setEdit(!edit);
          setStart(cairoMinute(shift.start));
          setEnd(shift.end ? cairoMinute(shift.end) : "");
          setReason("");
          setInvalid(false);
        }}
      >
        {tr(edit ? "إلغاء" : "تصحيح الوردية")}
      </Button>
      {edit && (
        <form
          className="grid gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const a = resolveTime(start, shift.start),
              b = end ? resolveTime(end, shift.end) : undefined;
            const next = shifts[index + 1],
              prev = shifts[index - 1];
            const now = new Date().toISOString();
            if (
              !a ||
              (end && !b) ||
              (shift.end && !b) ||
              !reason.trim() ||
              (a === shift.start && b === shift.end) ||
              a > now ||
              (b && (b < a || b > now)) ||
              (next && (!b || b > next.start)) ||
              (prev && (!prev.end || a < prev.end))
            ) {
              setInvalid(true);
              return;
            }
            const change = {
              at: now,
              actor,
              reason: reason.trim(),
              before: shift.start,
              after: a,
              ...(shift.end ? { beforeEnd: shift.end } : {}),
              ...(b ? { afterEnd: b } : {}),
            };
            const corrected: Shift = {
              start: a,
              ...(b ? { end: b } : {}),
              changes: [...(shift.changes ?? []), change],
            };
            if (await save(shifts.map((s, i) => (i === index ? corrected : s))))
              setEdit(false);
          }}
        >
          <label>
            {tr("وقت الحضور بالقاهرة")}
            <Input
              type="datetime-local"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            {tr("وقت الانصراف بالقاهرة")}
            <Input
              type="datetime-local"
              required={!!shift.end}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <label>
            {tr("سبب التصحيح")}
            <Input
              required
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {invalid && (
            <p role="alert">
              {tr(
                "راجع أوقات الوردية وسبب التصحيح. يجب تغيير الوقت دون تداخل مع وردية أخرى.",
              )}
            </p>
          )}
          <Button disabled={disabled}>{tr("حفظ التصحيح")}</Button>
        </form>
      )}
      {shift.changes?.map((c) => (
        <p key={c.at} className="text-sm">
          {c.actor} · {formatDateTime(c.at)} · {c.reason}
          <br />
          {formatDateTime(c.before)} /{" "}
          {c.beforeEnd ? formatDateTime(c.beforeEnd) : "—"} →{" "}
          {formatDateTime(c.after)} /{" "}
          {c.afterEnd ? formatDateTime(c.afterEnd) : "—"}
        </p>
      ))}
    </div>
  );
}
