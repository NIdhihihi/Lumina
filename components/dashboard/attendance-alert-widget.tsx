"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useLuminaStore } from "@/hooks/use-lumina-store";
import { currentAttendancePercent } from "@/lib/ai/tools/attendance";

export function AttendanceAlertWidget() {
  const { attendance } = useLuminaStore();
  const subjects = Array.isArray(attendance) ? attendance : [];

  const risky = subjects
    .map((subject) => ({
      subject,
      percent: currentAttendancePercent(subject),
    }))
    .filter((item) => item.percent < 75)
    .sort((a, b) => a.percent - b.percent)[0];

  const message =
    subjects.length === 0
      ? "No attendance data recorded yet. Add subjects or import a timetable to monitor the 75% threshold."
      : risky
      ? `${risky.subject.name} is at ${risky.percent}% attendance (below 75%). Avoid skipping upcoming classes.`
      : `Attendance is at or above 75% across all ${subjects.length} tracked courses.`;

  return (
    <Card
      className={
        risky
          ? "col-span-4 border-amber-500/30 bg-amber-500/5"
          : "col-span-4 border-border"
      }
    >
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          {risky ? (
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          )}
          Attendance Alert
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{message}</p>
      </CardContent>
    </Card>
  );
}
