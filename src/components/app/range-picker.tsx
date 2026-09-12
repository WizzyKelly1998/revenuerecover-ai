"use client";

import * as React from "react";
import { SegmentedTabs } from "@/components/ui/primitives";
import { inputClass } from "@/components/ui/primitives";

type RangeKey = "today" | "yesterday" | "7d" | "30d" | "custom";

export function useRange(initial: RangeKey = "30d") {
  const [range, setRange] = React.useState<RangeKey>(initial);
  const [from, setFrom] = React.useState<string>("");
  const [to, setTo] = React.useState<string>("");
  const tz = -new Date().getTimezoneOffset();
  const query = React.useMemo(() => {
    const p = new URLSearchParams({ range, tz: String(tz) });
    if (range === "custom" && from) p.set("from", new Date(from).toISOString());
    if (range === "custom" && to) p.set("to", new Date(new Date(to).getTime() + 86_400_000).toISOString());
    return p.toString();
  }, [range, from, to, tz]);
  return { range, setRange, from, setFrom, to, setTo, query };
}

export function RangePicker({ range, setRange, from, setFrom, to, setTo }: ReturnType<typeof useRange>) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedTabs
        ariaLabel="Date range"
        value={range}
        onChange={setRange}
        options={[
          { value: "today", label: "Today" },
          { value: "yesterday", label: "Yesterday" },
          { value: "7d", label: "7 days" },
          { value: "30d", label: "30 days" },
          { value: "custom", label: "Custom" },
        ]}
      />
      {range === "custom" ? (
        <div className="flex items-center gap-1.5">
          <input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass + " h-8 w-[140px] text-[13px]"} />
          <span className="text-fg-subtle">–</span>
          <input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass + " h-8 w-[140px] text-[13px]"} />
        </div>
      ) : null}
    </div>
  );
}
