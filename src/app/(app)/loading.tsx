import { PageSkeleton } from "@/components/page-skeleton";

// Shown while a page's data loads (security review UI #9): Home's shape by default.
export default function Loading() {
  return <PageSkeleton variant="home" />;
}
