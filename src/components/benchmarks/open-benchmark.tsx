"use client";

// For other screens (the Summer Benchmark challenge card on Missions): a button
// that opens the 1,000 m row's sheet in the Benchmarks section, where the time
// is entered once and also does the week-1 challenge.
export const openBenchmarkEvent = "ahp-open-benchmark";
export type OpenBenchmarkDetail = { row: true };

export function OpenRowButton({ className = "survivor-button", children = "Log my row time" }: { className?: string; children?: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent<OpenBenchmarkDetail>(openBenchmarkEvent, { detail: { row: true } }))}>
      {children}
    </button>
  );
}
