"use client";

import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function MissionsTabs({ weekly, challenges }: { weekly: ReactNode; challenges: ReactNode }) {
  return (
    <Tabs defaultValue="week" className="missions-tabs">
      <TabsList className="missions-tab-list" aria-label="Mission views" activateOnFocus>
        <TabsTrigger value="week">This week</TabsTrigger>
        <TabsTrigger value="challenges">Challenges</TabsTrigger>
      </TabsList>
      <TabsContent value="week" className="missions-panel">{weekly}</TabsContent>
      <TabsContent value="challenges" className="missions-panel">{challenges}</TabsContent>
    </Tabs>
  );
}
