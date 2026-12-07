"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Timer, Zap, ArrowRight } from "lucide-react";
import Link from "next/link";
import { debtToFocusScore, getFlowState } from "@/lib/focus/cognitive-debt";
import { useLuminaStore } from "@/hooks/use-lumina-store";

export function FocusWidget() {
  const { focusSession } = useLuminaStore();
  const focusScore = debtToFocusScore(focusSession.cognitiveDebt);
  const flow = getFlowState(focusScore);

  return (
    <Card className="hover:border-primary/40 transition-colors">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">Focus &amp; Flow Score</CardTitle>
        <Timer className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="flex items-baseline justify-between">
          <div className="text-2xl font-bold">{focusScore}/100</div>
          <Link href="/focus" className="text-[10px] text-muted-foreground hover:text-primary flex items-center gap-0.5">
            Focus Room <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
        <div className="flex items-center gap-1.5 mt-1 text-green-500">
          <Zap className="h-3 w-3 fill-current" />
          <p className="text-[10px] font-medium">
            {flow.label} • Debt: {Math.round(focusSession.cognitiveDebt)}
            {focusSession.isActive ? " • Live" : ""}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
