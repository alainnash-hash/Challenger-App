"use client";

// Prints the page it's on (the recovery room poster). Hidden when printing.
export function PrintButton() {
  return <button type="button" onClick={() => window.print()}>Print the poster</button>;
}
