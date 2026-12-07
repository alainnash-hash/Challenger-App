import { PageSkeleton } from "@/components/page-skeleton";

// The You screen's own shape while it loads (it used to borrow Home's, which then jumped).
export default function Loading() {
  return <PageSkeleton variant="you" />;
}
