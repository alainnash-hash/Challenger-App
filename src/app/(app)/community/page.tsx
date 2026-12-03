import { CommunityFeed } from "@/components/community-feed";
import { requestTime } from "@/lib/request-time";

export default function CommunityPage() {
  return <CommunityFeed now={requestTime()} />;
}
