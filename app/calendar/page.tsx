"use client";

import { useState, useEffect } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar as CalendarIcon, GraduationCap, FileText, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StressHeatmap } from "@/components/calendar/stress-heatmap";
import { MoodleClassroomSyncDialog } from "@/components/calendar/moodle-classroom-sync-dialog";
import type { StressMeterSummary } from "@/lib/sync/stress-meter";
import { toast } from "sonner";
import type { AcademicEmail, ScannedDeadline } from "@/lib/sync/scanner";

export default function CalendarPage() {
  const [summary, setSummary] = useState<StressMeterSummary | null>(null);
  const [emails, setEmails] = useState<AcademicEmail[]>([]);
  const [scannedDeadlines, setScannedDeadlines] = useState<ScannedDeadline[]>([]);
  const [lastSynced, setLastSynced] = useState<string>(new Date().toISOString());
  const [isSyncing, setIsSyncing] = useState(false);
  const [activeTab, setActiveTab] = useState("heatmap");
  const [moodleOpen, setMoodleOpen] = useState(false);
  const [noticeSubject, setNoticeSubject] = useState("");
  const [noticeSnippet, setNoticeSnippet] = useState("");
  const [isAddingNotice, setIsAddingNotice] = useState(false);

  const loadSyncData = async () => {
    try {
      const res = await fetch("/api/sync/deadlines");
      if (res.ok) {
        const data = await res.json();
        setSummary(data.stressSummary);
        setEmails(data.emails || []);
        setScannedDeadlines(data.scannedDeadlines || []);
        setLastSynced(data.lastSynced || new Date().toISOString());
      }
    } catch {
      toast.error("Failed to load deadline scan data.");
    }
  };

  useEffect(() => {
    queueMicrotask(() => {
      void loadSyncData();
    });
  }, []);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch("/api/sync/deadlines", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setSummary(data.stressSummary);
        setEmails(data.emails || []);
        setScannedDeadlines(data.scannedDeadlines || []);
        setLastSynced(data.lastSynced);
        toast.success("Deadline stress summary refreshed.");
      }
    } catch {
      toast.error("Scan refresh failed.");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeSubject.trim() || isAddingNotice) return;
    setIsAddingNotice(true);
    try {
      const res = await fetch("/api/sync/deadlines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newNotice: {
            source: "notice",
            sender: "Manual Notice",
            subject: noticeSubject.trim(),
            snippet: noticeSnippet.trim(),
          },
        }),
      });
      if (!res.ok) {
        toast.error("Failed to scan notice.");
        return;
      }
      const data = await res.json();
      setSummary(data.stressSummary);
      setEmails(data.emails || []);
      setScannedDeadlines(data.scannedDeadlines || []);
      setLastSynced(data.lastSynced);
      setNoticeSubject("");
      setNoticeSnippet("");
      toast.success("Notice added and scanned for deadlines.");
    } catch {
      toast.error("Failed to add notice.");
    } finally {
      setIsAddingNotice(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-3xl font-bold tracking-tight">Academic Calendar &amp; Stress Meter</h2>
            <Badge variant="outline" className="text-xs text-blue-500 border-blue-500/30">
              Moodle .ics &amp; Notice Scanner
            </Badge>
          </div>
          <p className="text-muted-foreground">
            Combines Moodle iCal feeds, pasted academic notices, exams, and tasks into your 30-day workload heatmap.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMoodleOpen(true)}
            className="text-xs h-9 border-primary/40 hover:border-primary text-primary gap-1.5"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            Import Moodle Calendar
          </Button>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid grid-cols-2 w-56 h-9">
              <TabsTrigger value="heatmap" className="text-xs flex items-center gap-1.5">
                <CalendarIcon className="w-3.5 h-3.5" /> Heatmap
              </TabsTrigger>
              <TabsTrigger value="emails" className="text-xs flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Notices ({emails.length})
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      <MoodleClassroomSyncDialog
        open={moodleOpen}
        onOpenChange={setMoodleOpen}
        onSyncSuccess={loadSyncData}
      />

      {summary ? (
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsContent value="heatmap" className="mt-0">
            <StressHeatmap
              summary={summary}
              onSync={handleManualSync}
              isSyncing={isSyncing}
              lastSynced={lastSynced}
            />
          </TabsContent>

          <TabsContent value="emails" className="mt-0 space-y-4">
            <Card className="border">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base flex items-center gap-2">
                  <Plus className="w-4 h-4 text-primary" />
                  Paste Academic Notice
                </CardTitle>
                <CardDescription className="text-xs">
                  Paste an announcement or syllabus notice below to extract keywords and due dates into the Stress Heatmap.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                <form onSubmit={handleAddNotice} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="notice-subject" className="text-xs font-medium">
                      Notice Subject
                    </Label>
                    <Input
                      id="notice-subject"
                      name="noticeSubject"
                      placeholder="e.g. CS301 Midterm Exam on 2026-12-18"
                      value={noticeSubject}
                      onChange={(e) => setNoticeSubject(e.target.value)}
                      required
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="notice-snippet" className="text-xs font-medium">
                      Details / Date Snippet
                    </Label>
                    <Textarea
                      id="notice-snippet"
                      name="noticeSnippet"
                      placeholder="e.g. Assignment submission closes Dec 18 at 11:59 PM"
                      value={noticeSnippet}
                      onChange={(e) => setNoticeSnippet(e.target.value)}
                      className="min-h-[70px] text-xs"
                    />
                  </div>
                  <Button type="submit" size="sm" disabled={isAddingNotice || !noticeSubject.trim()}>
                    <Plus className="w-3.5 h-3.5 mr-1.5" />
                    {isAddingNotice ? "Scanning..." : "Add & Scan Notice"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="border">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary" />
                  Academic Notice Feed
                </CardTitle>
                <CardDescription className="text-xs">
                  Imported announcements and Moodle entries with extracted deadline keywords and urgency weights.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 space-y-3">
                {emails.map((mail) => {
                  const deadline = scannedDeadlines.find((d) => d.emailId === mail.id);

                  return (
                    <div
                      key={mail.id}
                      className="p-3.5 rounded-lg border bg-card space-y-2 text-xs transition-colors hover:border-primary/40"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-foreground">{mail.subject}</span>
                            <Badge
                              variant="outline"
                              className={
                                mail.source === "notice"
                                  ? "text-blue-500 border-blue-500/30 text-[10px]"
                                  : "text-amber-500 border-amber-500/30 text-[10px]"
                              }
                            >
                              {mail.source.toUpperCase()}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            From: {mail.sender} • Received: {new Date(mail.receivedAt).toLocaleDateString()}
                          </p>
                        </div>

                        {deadline && (
                          <div className="text-right shrink-0">
                            <Badge
                              variant="outline"
                              className={
                                deadline.urgency === "high"
                                  ? "bg-destructive/10 text-destructive border-destructive/30"
                                  : "bg-amber-500/10 text-amber-500 border-amber-500/30"
                              }
                            >
                              Due: {deadline.detectedDate}
                            </Badge>
                          </div>
                        )}
                      </div>

                      <p className="text-muted-foreground leading-relaxed">{mail.snippet}</p>

                      {deadline && (
                        <div className="pt-2 border-t flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="text-muted-foreground font-semibold">Matched Keywords:</span>
                          {deadline.matchedKeywords.map((kw) => (
                            <span
                              key={kw}
                              className="px-1.5 py-0.5 rounded bg-primary/10 text-primary font-mono font-medium"
                            >
                              #{kw}
                            </span>
                          ))}
                          <span className="ml-auto text-muted-foreground font-mono">
                            Stress Weight: {deadline.stressScore}/10
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <div className="py-12 text-center text-sm text-muted-foreground">
          Loading Academic Stress Heatmap...
        </div>
      )}
    </div>
  );
}
