"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { GraduationCap, CheckCircle2, Loader2, Link as LinkIcon, FileText } from "lucide-react";
import { toast } from "sonner";

interface MoodleClassroomSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSyncSuccess: () => void;
}

export function MoodleClassroomSyncDialog({
  open,
  onOpenChange,
  onSyncSuccess,
}: MoodleClassroomSyncDialogProps) {
  const [moodleUrl, setMoodleUrl] = useState("");
  const [moodleIcalText, setMoodleIcalText] = useState("");
  const [showRawIcal, setShowRawIcal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSyncMoodle = async () => {
    const trimmedUrl = moodleUrl.trim();
    const trimmedText = moodleIcalText.trim();

    if (!trimmedUrl && !trimmedText) {
      toast.error("Enter a Moodle HTTPS calendar URL or paste .ics content.");
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = trimmedUrl
        ? { action: "sync_moodle_url", icalUrl: trimmedUrl }
        : { action: "sync_moodle_text", icalText: trimmedText };

      const res = await fetch("/api/sync/moodle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Synced ${data.syncedCount} Moodle deadline(s) into Calendar & Tasks.`);
        onSyncSuccess();
        onOpenChange(false);
      } else {
        toast.error(data.error || "Moodle sync failed.");
      }
    } catch {
      toast.error("Failed to connect to Moodle sync API.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <GraduationCap className="w-5 h-5 text-primary" />
            Sync College Moodle Calendar (iCal)
          </DialogTitle>
          <DialogDescription className="text-xs">
            Import assignment deadlines, lab submissions, and quizzes from your Moodle iCalendar feed.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="bg-accent/40 border rounded-lg p-3 space-y-1.5 text-xs">
            <div className="font-semibold text-primary flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              How to get your Moodle export URL:
            </div>
            <ol className="list-decimal list-inside space-y-1 text-muted-foreground text-[11px] leading-relaxed">
              <li>Log in to your university Moodle portal.</li>
              <li>Open <strong>Calendar</strong> and click <strong>&quot;Export Calendar&quot;</strong>.</li>
              <li>Select <strong>&quot;All events&quot;</strong> and click <strong>&quot;Get calendar URL&quot;</strong>.</li>
              <li>Paste your HTTPS Moodle URL below, or paste raw <code>.ics</code> text directly.</li>
            </ol>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="moodle-url" className="text-xs flex items-center gap-1">
              <LinkIcon className="w-3.5 h-3.5 text-muted-foreground" />
              Moodle Calendar Export URL
            </Label>
            <Input
              id="moodle-url"
              placeholder="https://moodle.yourcollege.edu/calendar/export_execute.php?userid=..."
              value={moodleUrl}
              onChange={(e) => setMoodleUrl(e.target.value)}
              className="h-8 text-xs font-mono"
            />
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowRawIcal(!showRawIcal)}
              className="text-[11px] text-primary hover:underline flex items-center gap-1"
            >
              <FileText className="w-3 h-3" />
              {showRawIcal ? "Hide raw .ics text box" : "Or paste raw .ics text"}
            </button>
          </div>

          {showRawIcal && (
            <div className="space-y-1">
              <Label htmlFor="moodle-ics-raw" className="text-xs">Raw iCalendar (.ics) Content</Label>
              <Textarea
                id="moodle-ics-raw"
                value={moodleIcalText}
                onChange={(e) => setMoodleIcalText(e.target.value)}
                placeholder="BEGIN:VCALENDAR..."
                className="font-mono text-xs min-h-[90px]"
              />
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2 border-t">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button size="sm" onClick={handleSyncMoodle} disabled={isSubmitting} className="gap-1.5">
            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GraduationCap className="w-3.5 h-3.5" />}
            Sync Moodle Deadlines
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
