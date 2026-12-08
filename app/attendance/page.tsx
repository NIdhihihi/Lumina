"use client";

import { useState, useEffect } from "react";
import { Plus, Check, X, Trash2, AlertTriangle, Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { useLuminaStore } from "@/hooks/use-lumina-store";
import { classesCanMiss, currentAttendancePercent } from "@/lib/ai/tools/attendance";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { TimetableUploadDialog } from "@/components/attendance/timetable-upload-dialog";
import type { Subject } from "@/lib/types";

export default function AttendancePage() {
  const { attendance, fetchAttendance, fetchTimetable } = useLuminaStore();
  const [isAdding, setIsAdding] = useState(false);
  const [newSubject, setNewSubject] = useState("");

  useEffect(() => {
    fetchAttendance();
    fetchTimetable();
  }, [fetchAttendance, fetchTimetable]);

  const handleAddSubject = async () => {
    if (!newSubject.trim()) return;
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newSubject }),
      });
      if (res.ok) {
        toast.success("Subject added");
        setIsAdding(false);
        setNewSubject("");
        fetchAttendance();
      }
    } catch {
      toast.error("Failed to add subject");
    }
  };

  const updateAttendance = async (subject: Subject, attendedInc: number, totalInc: number) => {
    const updated = {
      ...subject,
      attended: Math.max(0, subject.attended + attendedInc),
      total: Math.max(0, subject.total + totalInc),
    };
    try {
      const res = await fetch("/api/attendance", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updated),
      });
      if (res.ok) fetchAttendance();
    } catch {
      toast.error("Failed to update");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/attendance?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Subject deleted");
        fetchAttendance();
      }
    } catch {
      toast.error("Failed to delete");
    }
  };

  const calculateBunks = (subject: Subject) => ({
    percent: currentAttendancePercent(subject),
    safeBunks: classesCanMiss(subject),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Attendance Tracker</h2>
          <p className="text-muted-foreground">Keep your attendance above 75% threshold with live Bunk Analytics.</p>
        </div>
        <div className="flex items-center gap-2">
          <TimetableUploadDialog
            existingSubjects={Array.isArray(attendance) ? attendance : []}
            onImportComplete={() => {
              fetchAttendance();
              fetchTimetable();
            }}
          />
          <Dialog open={isAdding} onOpenChange={setIsAdding}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="w-4 h-4 mr-2" /> Add Subject
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add Subject</DialogTitle>
                <DialogDescription className="text-xs">
                  Add a course to track attendance and safe bunks.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5 py-2">
                <Label htmlFor="subject-name" className="text-xs font-medium">
                  Subject Name
                </Label>
                <Input
                  id="subject-name"
                  name="subjectName"
                  placeholder="e.g. Theory of Computation"
                  value={newSubject}
                  onChange={e => setNewSubject(e.target.value)}
                />
              </div>
              <DialogFooter>
                <Button onClick={handleAddSubject}>Add</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {(Array.isArray(attendance) ? attendance : []).map((subject) => {
          const { percent, safeBunks } = calculateBunks(subject);
          const isDanger = percent < 75 && subject.total > 0;

          return (
            <Card key={subject.id} className={cn("overflow-hidden border-2", isDanger ? "border-destructive/50" : "border-border")}>
              <CardHeader className="pb-2">
                <div className="flex justify-between items-start">
                  <div>
                    <CardTitle className="text-xl">{subject.name}</CardTitle>
                    <CardDescription>{subject.attended} / {subject.total} classes</CardDescription>
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => handleDelete(subject.id)} aria-label={`Delete subject ${subject.name}`}>
                    <Trash2 className="w-4 h-4 text-muted-foreground" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex justify-between text-sm font-medium">
                    <span>Attendance Rate</span>
                    <span className={cn(isDanger ? "text-destructive" : "text-green-500")}>
                      {percent.toFixed(1)}%
                    </span>
                  </div>
                  <Progress value={percent} className={isDanger ? "bg-destructive/20 h-2" : "h-2"} />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className={cn("p-3 rounded-lg border flex flex-col items-center justify-center text-center", 
                    safeBunks > 0 ? "bg-green-500/10 border-green-500/20" : "bg-destructive/10 border-destructive/20")}>
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                      Safe Bunks
                    </span>
                    <span className={cn("text-2xl font-bold", safeBunks > 0 ? "text-green-500" : "text-destructive")}>
                      {safeBunks}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Button variant="outline" size="sm" className="w-full" onClick={() => updateAttendance(subject, 1, 1)}>
                      <Check className="w-3 h-3 mr-2" /> Present
                    </Button>
                    <Button variant="outline" size="sm" className="w-full text-destructive" onClick={() => updateAttendance(subject, 0, 1)}>
                      <X className="w-3 h-3 mr-2" /> Absent
                    </Button>
                  </div>
                </div>

                {safeBunks > 2 && (
                  <div className="flex items-center gap-2 text-xs text-green-500 bg-green-500/10 p-2 rounded border border-green-500/20">
                    <Smile className="w-4 h-4 shrink-0" />
                    <span>Cooling Day! You can afford to take a break.</span>
                  </div>
                )}
                {isDanger && (
                  <div className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 p-2 rounded border border-destructive/20">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Warning: Below threshold! No more bunks allowed.</span>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
