"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Play, Pause, RotateCcw, Coffee, Brain, Zap, ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useLuminaStore } from "@/hooks/use-lumina-store";
import {
  calculateDecayedDebt,
  applySwitchPenalty,
  debtToFocusScore,
  getFlowState,
  type ContextSwitchEvent,
} from "@/lib/focus/cognitive-debt";
import { TaskSwitchTimeline } from "@/components/focus/task-switch-timeline";

export default function FocusPage() {
  const {
    focusSession,
    startFocus,
    pauseFocus,
    resumeFocus,
    stopFocus,
    updateFocusTimeLeft,
    setFocusMode,
    recordDistraction,
    setFocusDebt,
  } = useLuminaStore();

  const { isActive, mode, timeLeft, cognitiveDebt } = focusSession;
  const cognitiveDebtRef = useRef(cognitiveDebt);
  useEffect(() => {
    cognitiveDebtRef.current = cognitiveDebt;
  }, [cognitiveDebt]);

  const [timelineEvents, setTimelineEvents] = useState<ContextSwitchEvent[]>([]);
  const lastSwitchRef = useRef<number | null>(null);
  const lastFocusStretchRef = useRef<number | null>(null);

  const focusScore = debtToFocusScore(cognitiveDebt);
  const flowState = getFlowState(focusScore);

  const handleTimerComplete = useCallback(() => {
    if (mode === "focus") {
      toast.success("Focus block complete! Starting 5-minute break.");
      setFocusMode("break", 5 * 60);
    } else {
      toast.success("Break complete! Ready for the next focus block.");
      setFocusMode("focus", 25 * 60);
    }
  }, [mode, setFocusMode]);

  // Countdown tick + cognitive debt decay during active focus blocks
  useEffect(() => {
    if (!isActive) return;

    const timer = window.setInterval(() => {
      const current = useLuminaStore.getState().focusSession;
      if (!current.isActive) return;

      if (current.timeLeft <= 1) {
        updateFocusTimeLeft(0);
        handleTimerComplete();
        return;
      }

      updateFocusTimeLeft(current.timeLeft - 1);
      if (current.mode === "focus") {
        setFocusDebt(calculateDecayedDebt(current.cognitiveDebt, 1));
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isActive, updateFocusTimeLeft, setFocusDebt, handleTimerComplete]);

  // Tab / Window Visibility Tracking
  useEffect(() => {
    if (!isActive || mode !== "focus") return;
    if (lastFocusStretchRef.current === null) {
      lastFocusStretchRef.current = Date.now();
    }

    let isAway = false;
    const recordSwitchAway = () => {
      if (isAway) return;
      isAway = true;
      const now = Date.now();
      const stretchSeconds = Math.round(
        (now - (lastFocusStretchRef.current ?? now)) / 1000
      );

      const { newDebt, isRapid, penaltyApplied } = applySwitchPenalty(
        cognitiveDebtRef.current,
        lastSwitchRef.current,
        now
      );
      lastSwitchRef.current = now;
      cognitiveDebtRef.current = newDebt;
      setFocusDebt(newDebt);
      recordDistraction();

      setTimelineEvents((prev) => [
        ...prev,
        {
          id: `switch-${now}`,
          timestamp: now,
          type: "switch_away",
          label: isRapid
            ? "Rapid context switch detected"
            : "Switched away from Lumina",
          durationSeconds: stretchSeconds,
          debtAtEvent: newDebt,
        },
      ]);

      toast.error("Tab switch detected during focus block", {
        description: `+${penaltyApplied} cognitive debt applied.`,
      });
    };

    const recordReturn = () => {
      if (!isAway) return;
      isAway = false;
      const returnNow = Date.now();
      lastFocusStretchRef.current = returnNow;
      setTimelineEvents((prev) => [
        ...prev,
        {
          id: `return-${returnNow}`,
          timestamp: returnNow,
          type: "return",
          label: "Returned to study session",
          debtAtEvent: cognitiveDebtRef.current,
        },
      ]);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordSwitchAway();
      } else {
        recordReturn();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", recordSwitchAway);
    window.addEventListener("focus", recordReturn);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", recordSwitchAway);
      window.removeEventListener("focus", recordReturn);
    };
  }, [isActive, mode, setFocusDebt, recordDistraction]);

  const toggleTimer = () => {
    if (!isActive) {
      lastFocusStretchRef.current = Date.now();
      if (timeLeft === focusSession.totalDuration) {
        startFocus(Math.round(timeLeft / 60) || 25);
      } else {
        resumeFocus();
      }
    } else {
      pauseFocus();
    }
  };

  const resetTimer = () => {
    stopFocus();
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const progress =
    mode === "focus"
      ? ((25 * 60 - timeLeft) / (25 * 60)) * 100
      : ((5 * 60 - timeLeft) / (5 * 60)) * 100;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Deep Focus &amp; Context Tracker</h2>
          <p className="text-muted-foreground">
            Timed study blocks with automatic tab-switch tracking.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Badge variant="outline" className={cn("text-xs px-3 py-1 font-semibold", flowState.badgeClass)}>
            <Zap className="w-3.5 h-3.5 mr-1 fill-current" />
            {flowState.label} ({focusScore}%)
          </Badge>
          <div className="text-xs text-muted-foreground bg-accent px-3 py-1 rounded-full font-mono">
            Debt: {Math.round(cognitiveDebt)}/100
          </div>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-7">
        {/* Active Pomodoro & Debt Meter */}
        <div className="md:col-span-3 space-y-4">
          <Card className="border-2 text-center">
            <CardHeader>
              <div className="flex justify-center mb-2">
                <div
                  className={cn(
                    "p-4 rounded-full",
                    mode === "focus" ? "bg-blue-500/10 text-blue-500" : "bg-green-500/10 text-green-500"
                  )}
                >
                  {mode === "focus" ? <Brain className="w-8 h-8" /> : <Coffee className="w-8 h-8" />}
                </div>
              </div>
              <CardTitle className="text-5xl font-mono font-bold">{formatTime(timeLeft)}</CardTitle>
              <CardDescription className="capitalize font-medium text-base mt-1">
                {mode} Block • {isActive ? "Tracking Context Switches" : "Ready"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <Progress value={progress} className="h-2.5" />

              <div className="flex justify-center gap-4">
                <Button size="lg" className="w-32" onClick={toggleTimer}>
                  {isActive ? (
                    <>
                      <Pause className="w-4 h-4 mr-2" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 mr-2" /> Start Focus
                    </>
                  )}
                </Button>
                <Button size="lg" variant="outline" className="w-32" onClick={resetTimer}>
                  <RotateCcw className="w-4 h-4 mr-2" /> Reset
                </Button>
              </div>

              <div className="pt-4 border-t grid grid-cols-2 gap-2 text-xs">
                <div className="p-2 rounded-lg bg-accent/30 text-left">
                  <span className="text-muted-foreground block text-[10px] uppercase font-semibold">
                    Cognitive Debt
                  </span>
                  <span className="text-lg font-bold font-mono text-destructive">
                    {Math.round(cognitiveDebt)}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-accent/30 text-left">
                  <span className="text-muted-foreground block text-[10px] uppercase font-semibold">
                    Flow Clarity
                  </span>
                  <span className="text-lg font-bold font-mono text-green-500">
                    {focusScore}%
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="p-4 rounded-xl border bg-card text-xs text-muted-foreground space-y-1.5">
            <p className="font-semibold text-foreground flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5 text-primary" />
              Exponential Decay Model
            </p>
            <p>
              Tab switches add a <strong>+15 debt penalty</strong> (+25 for rapid switches).
              Uninterrupted focus cuts debt in half every <strong>3 minutes</strong>.
            </p>
          </div>
        </div>

        {/* Real-time Task-Switching Timeline */}
        <div className="md:col-span-4">
          <TaskSwitchTimeline events={timelineEvents} currentDebt={cognitiveDebt} />
        </div>
      </div>
    </div>
  );
}
