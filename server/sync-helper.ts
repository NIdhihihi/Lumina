import { readJSON } from "@/server/db";
import { scanEmailBatch, type AcademicEmail, type ScannedDeadline } from "@/lib/sync/scanner";
import { calculateDailyStress, type StressMeterSummary } from "@/lib/sync/stress-meter";
import type { MoodleEvent } from "@/lib/sync/moodle-ical";
import type { ClassSession, Exam, Task } from "@/lib/types";

export const SYNC_FILENAME = "sync.json";
export const MOODLE_SENDER = "moodle_notifications@university.edu";

export interface SyncFileState {
  lastSynced: string;
  emails: AcademicEmail[];
  scannedDeadlines?: ScannedDeadline[];
  stressSummary?: StressMeterSummary;
}

export function moodleEventsToDeadlines(events: MoodleEvent[]): ScannedDeadline[] {
  return events.map((evt) => ({
    emailId: evt.id,
    sender: MOODLE_SENDER,
    matchedKeywords: [evt.type],
    urgency: evt.urgency,
    subjectHint: evt.courseName,
    detectedDate: evt.dueDate,
    extractedTitle: evt.title,
    stressScore: evt.urgency === "high" ? 8 : 5,
  }));
}

export function mergeEmailAndExternalDeadlines(
  emails: AcademicEmail[],
  existingDeadlines: ScannedDeadline[] = []
): ScannedDeadline[] {
  const emailDeadlines = scanEmailBatch(emails);
  const emailDeadlineIds = new Set(emailDeadlines.map((d) => d.emailId));
  const preservedExternal = existingDeadlines.filter(
    (d) => d.sender === MOODLE_SENDER && !emailDeadlineIds.has(d.emailId)
  );
  return [...emailDeadlines, ...preservedExternal];
}

export function recomputeStressFromWorkspace(
  deadlines: ScannedDeadline[],
  tasksOverride?: Task[]
): StressMeterSummary {
  const exams = readJSON<Exam[]>("exams.json", []);
  const tasks = tasksOverride ?? readJSON<Task[]>("tasks.json", []);
  const timetable = readJSON<ClassSession[]>("timetable.json", []);
  return calculateDailyStress(new Date(), 30, deadlines, exams, tasks, timetable);
}
