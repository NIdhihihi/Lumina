"use client";

import { useState, useMemo } from "react";
import { Upload, FileText, Loader2, Check, Trash2, Plus, AlertCircle, Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  extractTextFromPDF,
  parseTimetableText,
  extractUniqueSubjects,
  type ParsedTimetableEntry,
} from "@/lib/timetable/parser";
import { DAY_NAMES } from "@/lib/constants";
import type { Subject, ClassSession } from "@/lib/types";

interface TimetableUploadDialogProps {
  existingSubjects: Subject[];
  onImportComplete: () => void;
}

const DAYS = [1, 2, 3, 4, 5, 6, 0].map((idx) => ({
  value: String(idx),
  label: DAY_NAMES[idx],
}));

export function TimetableUploadDialog({ existingSubjects, onImportComplete }: TimetableUploadDialogProps) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [parsedEntries, setParsedEntries] = useState<ParsedTimetableEntry[]>([]);
  const [syncToAttendance, setSyncToAttendance] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const detectedSubjects = useMemo(() => extractUniqueSubjects(parsedEntries), [parsedEntries]);

  const applyParsedText = (text: string) => {
    if (!text.trim()) {
      toast.error("No schedule text found to parse.");
      return;
    }

    const results = parseTimetableText(text);
    if (results.length === 0) {
      toast.warning("Could not detect structured schedule times. You can add or edit rows below.");
      setParsedEntries([
        {
          id: `manual-${Date.now()}`,
          subjectName: "Sample Subject",
          dayOfWeek: 1,
          startTime: "09:00",
          endTime: "10:00",
          location: "Room 101",
        },
      ]);
    } else {
      setParsedEntries(results);
      const uniqueCount = extractUniqueSubjects(results).length;
      toast.success(`Detected ${results.length} class session(s) across ${uniqueCount} unique subject(s).`);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setParsedEntries([]);
    }
  };

  const handleParseFile = async () => {
    if (!file) return;
    setIsProcessing(true);

    try {
      const extractedText =
        file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
          ? await extractTextFromPDF(file)
          : await file.text();

      setRawText(extractedText);
      applyParsedText(extractedText);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to extract schedule text";
      toast.error(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleEntryChange = <K extends keyof ParsedTimetableEntry>(
    id: string,
    field: K,
    value: ParsedTimetableEntry[K]
  ) => {
    setParsedEntries((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveEntry = (id: string) => {
    setParsedEntries((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAddManualEntry = () => {
    setParsedEntries((prev) => [
      ...prev,
      {
        id: `entry-${Date.now()}`,
        subjectName: "",
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "10:00",
        location: "",
      },
    ]);
  };

  const handleImport = async () => {
    if (parsedEntries.length === 0) {
      toast.error("No entries to import.");
      return;
    }

    setIsSaving(true);
    try {
      // 1. Build map of existing subjects
      const subjectMap = new Map<string, string>(); // name.toLowerCase() -> subjectId
      existingSubjects.forEach((s) => {
        subjectMap.set(s.name.toLowerCase().trim(), s.id);
        if (s.code) subjectMap.set(s.code.toLowerCase().trim(), s.id);
      });

      let newSubjectsCreated = 0;

      // 2. Pre-create missing unique subjects if auto-sync is enabled
      if (syncToAttendance) {
        for (const sub of detectedSubjects) {
          const key = sub.name.toLowerCase().trim();
          const codeKey = sub.code ? sub.code.toLowerCase().trim() : "";
          if (!subjectMap.has(key) && (!codeKey || !subjectMap.has(codeKey))) {
            const newSubRes = await fetch("/api/attendance", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: sub.name,
                code: sub.code || "",
                color: sub.color,
                type: "college",
              }),
            });
            if (newSubRes.ok) {
              const created = await newSubRes.json();
              if (created && created.id) {
                const newId = String(created.id);
                subjectMap.set(key, newId);
                if (codeKey) subjectMap.set(codeKey, newId);
                newSubjectsCreated++;
              }
            }
          }
        }
      }

      // 3. Map parsed entries to final sessions
      const finalSessions: ClassSession[] = [];

      for (const entry of parsedEntries) {
        const cleanName = entry.subjectName.trim() || entry.subjectCode || "Class";
        const key = cleanName.toLowerCase();
        const codeKey = entry.subjectCode ? entry.subjectCode.toLowerCase().trim() : "";
        let subjectId = subjectMap.get(key) || (codeKey ? subjectMap.get(codeKey) : undefined);

        if (!subjectId) {
          // If auto-sync was disabled or subject wasn't in map, attempt creation
          const newSubRes = await fetch("/api/attendance", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: cleanName,
              code: entry.subjectCode || "",
              color: "#3b82f6",
              type: "college",
            }),
          });
          if (newSubRes.ok) {
            const created = await newSubRes.json();
            if (created && created.id) {
              const newId = String(created.id);
              subjectId = newId;
              subjectMap.set(key, newId);
            }
          }
        }

        if (subjectId) {
          finalSessions.push({
            id: `session-${Date.now()}-${finalSessions.length}`,
            subjectId,
            dayOfWeek: entry.dayOfWeek,
            startTime: entry.startTime,
            endTime: entry.endTime,
            location: entry.location || "",
          });
        }
      }

      // 4. Save sessions to timetable.json
      const ttRes = await fetch("/api/timetable?replace=false", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(finalSessions),
      });

      if (ttRes.ok) {
        const msg = newSubjectsCreated > 0
          ? `Imported ${finalSessions.length} classes & auto-synced ${newSubjectsCreated} new subject(s) to 75% Attendance Tracker!`
          : `Successfully imported ${finalSessions.length} classes into your timetable!`;
        toast.success(msg);
        setOpen(false);
        setFile(null);
        setRawText("");
        setParsedEntries([]);
        onImportComplete();
      } else {
        toast.error("Failed to save timetable sessions.");
      }
    } catch {
      toast.error("An error occurred during timetable import.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="w-4 h-4 mr-2" /> Import Timetable
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Import Timetable</DialogTitle>
          <DialogDescription className="text-xs">
            Paste schedule text directly or extract embedded text from a digital PDF / .txt schedule locally.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 overflow-y-auto flex-1 pr-1">
          <div className="space-y-2">
            <Textarea
              aria-label="Paste timetable schedule text"
              placeholder={"MONDAY\n09:00 - 10:00 Data Structures CS201 Room 204\n11:00 AM - 12:00 PM Operating Systems CS302 Lab 1"}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={4}
              className="text-xs font-mono"
            />
            <div className="flex justify-end">
              <Button size="sm" variant="secondary" onClick={() => applyParsedText(rawText)} disabled={!rawText.trim()}>
                Parse Pasted Text
              </Button>
            </div>
          </div>

          <div className="border-2 border-dashed rounded-lg p-5 text-center space-y-2.5 bg-accent/20">
            <div className="flex justify-center text-muted-foreground">
              <FileText className="w-7 h-7" />
            </div>
            <div>
              <p className="text-sm font-medium">Or upload a text-based PDF / .txt schedule</p>
              <p className="text-xs text-muted-foreground">Parsed locally in your browser without sending files anywhere</p>
            </div>
            <input
              id="timetable-file"
              name="timetableFile"
              aria-label="Upload timetable PDF or text file"
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={handleFileChange}
              className="text-xs file:mr-4 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-primary file:text-primary-foreground hover:file:opacity-90"
            />
          </div>

          {file && !parsedEntries.length && (
            <div className="flex items-center justify-between p-3 rounded-lg border bg-card">
              <span className="text-sm font-medium truncate max-w-[280px]">{file.name}</span>
              <Button size="sm" onClick={handleParseFile} disabled={isProcessing}>
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Extracting...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 mr-2" /> Extract & Parse
                  </>
                )}
              </Button>
            </div>
          )}

          {parsedEntries.length > 0 && (
            <div className="space-y-4">
              {/* Auto-sync to Attendance Tracker Banner */}
              <div className="p-3 rounded-lg border border-primary/20 bg-primary/5 space-y-2">
                <div className="flex items-start gap-2">
                  <Checkbox 
                    id="sync-attendance" 
                    checked={syncToAttendance}
                    onCheckedChange={(checked) => setSyncToAttendance(!!checked)}
                    className="mt-0.5"
                  />
                  <div className="space-y-1">
                    <label 
                      htmlFor="sync-attendance" 
                      className="text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5 text-primary" />
                      Auto-sync detected subjects into 75% Attendance Tracker
                    </label>
                    <p className="text-[11px] text-muted-foreground">
                      Creates attendance monitoring cards with safe bunk analytics and cut-off thresholds.
                    </p>
                  </div>
                </div>

                {detectedSubjects.length > 0 && (
                  <div className="pt-1 border-t border-primary/10 flex flex-wrap gap-1.5">
                    {detectedSubjects.map((sub) => {
                      const exists = existingSubjects.some(
                        (es) => es.name.toLowerCase().trim() === sub.name.toLowerCase().trim()
                      );
                      return (
                        <Badge 
                          key={sub.name} 
                          variant="secondary" 
                          className="text-[10px] gap-1 py-0 px-2"
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sub.color }} />
                          <span>{sub.name}</span>
                          {sub.code && <span className="text-muted-foreground font-mono text-[9px]">({sub.code})</span>}
                          <span className="opacity-70 text-[9px]">{sub.sessionCount}x/wk</span>
                          {exists ? (
                            <span className="text-emerald-500 font-semibold text-[9px]">✓ linked</span>
                          ) : (
                            <span className="text-primary font-semibold text-[9px]">+ new card</span>
                          )}
                        </Badge>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Detected Class Sessions ({parsedEntries.length})</span>
                  <Button size="sm" variant="ghost" onClick={handleAddManualEntry}>
                    <Plus className="w-3 h-3 mr-1" /> Add Row
                  </Button>
                </div>

                <div className="space-y-2 max-h-[220px] overflow-y-auto">
                  {parsedEntries.map((item) => (
                    <div key={item.id} className="grid grid-cols-12 gap-2 items-center p-2 rounded-md border bg-card text-xs">
                      <div className="col-span-3">
                        <Input
                          placeholder="Subject"
                          value={item.subjectName}
                          onChange={(e) => handleEntryChange(item.id, "subjectName", e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="col-span-2">
                        <Select
                          value={String(item.dayOfWeek)}
                          onValueChange={(val) =>
                            handleEntryChange(
                              item.id,
                              "dayOfWeek",
                              Number(val) as ParsedTimetableEntry["dayOfWeek"]
                            )
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {DAYS.map((d) => (
                              <SelectItem key={d.value} value={d.value}>
                                {d.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="col-span-2">
                        <Input
                          type="time"
                          value={item.startTime}
                          onChange={(e) => handleEntryChange(item.id, "startTime", e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="col-span-2">
                        <Input
                          type="time"
                          value={item.endTime}
                          onChange={(e) => handleEntryChange(item.id, "endTime", e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="col-span-2">
                        <Input
                          placeholder="Room"
                          value={item.location || ""}
                          onChange={(e) => handleEntryChange(item.id, "location", e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => handleRemoveEntry(item.id)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="border-t pt-3 flex justify-between sm:justify-between items-center">
          <p className="text-[11px] text-muted-foreground flex items-center gap-1">
            <AlertCircle className="w-3 h-3" />
            {syncToAttendance 
              ? "Detected subjects will automatically create cards in the 75% Attendance Tracker." 
              : "Only timetable schedule sessions will be saved."}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleImport} disabled={parsedEntries.length === 0 || isSaving}>
              {isSaving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Check className="w-4 h-4 mr-1" />}
              Import & Sync
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
