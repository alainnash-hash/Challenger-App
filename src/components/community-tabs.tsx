"use client";

import type { ReactNode } from "react";
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

// Community's two views, styled like the Missions tabs: the feed and the
// Summer Survivor board. ?tab=board opens the board.
export function CommunityTabs({ feed, board, initial = "feed" }: { feed: ReactNode; board: ReactNode; initial?: "feed" | "board" }) {
  return (
    <Tabs defaultValue={initial} className="missions-tabs">
      <TabsList className="missions-tab-list" aria-label="Community views" activateOnFocus>
        <TabsTrigger value="feed">Feed</TabsTrigger>
        <TabsTrigger value="board">Board</TabsTrigger>
        <TabsPrimitive.Indicator className="missions-tab-indicator" />
      </TabsList>
      <TabsContent value="feed" className="missions-panel">{feed}</TabsContent>
      <TabsContent value="board" className="missions-panel">{board}</TabsContent>
    </Tabs>
  );
}
