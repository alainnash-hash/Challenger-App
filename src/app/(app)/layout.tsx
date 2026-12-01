import type { ReactNode } from "react";

// Session 1, Step 10 adds the app shell and bottom navigation.
export default function AppLayout({ children }: { children: ReactNode }) {
  return <main>{children}</main>;
}
