import { describe, it, expect } from "vitest";
import { parseMoodleIcal, parseIcalDate } from "./moodle-ical";

const TEST_MOODLE_ICAL_FEED = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Moodle Pty Ltd//NONSGML Moodle 2026//EN
CALSCALE:GREGORIAN
BEGIN:VEVENT
UID:assign_401@moodle.engineering.edu
SUMMARY:[CS301] Assignment 3: Lexical & Syntax Analyzer Due
DESCRIPTION:Upload your flex/bison specifications and test outputs as a zip archive before 11:59 PM.
DTSTART:20261122T182900Z
DTEND:20261122T182900Z
CATEGORIES:Assignment
END:VEVENT
BEGIN:VEVENT
UID:quiz_402@moodle.engineering.edu
SUMMARY:[CS304] Mid-Semester Online Quiz (Operating Systems)
DESCRIPTION:20 multiple choice questions covering Deadlocks, Memory Management and Paging. Duration: 30 minutes.
DTSTART:20261124T093000Z
DTEND:20261124T100000Z
CATEGORIES:Quiz
END:VEVENT
BEGIN:VEVENT
UID:lab_403@moodle.engineering.edu
SUMMARY:[EE301] DSP Hardware Lab Report & ModelSim Simulation Submission
DESCRIPTION:Submit compiled lab report with oscilloscope waveforms and signed Bode plots.
DTSTART:20261125T113000Z
DTEND:20261125T113000Z
CATEGORIES:Lab Report
END:VEVENT
END:VCALENDAR`;

describe("College Moodle iCalendar (.ics) Parser", () => {
  it("parses standard iCal date timestamps accurately", () => {
    const res = parseIcalDate("20261122T182900Z");
    expect(res.date).toBe("2026-11-22");
    expect(res.time).toBe("18:29");

    const allDay = parseIcalDate("20261125");
    expect(allDay.date).toBe("2026-11-25");
  });

  it("extracts real college Moodle assignments, quizzes, and labs from raw .ics feed", () => {
    const events = parseMoodleIcal(TEST_MOODLE_ICAL_FEED);

    expect(events.length).toBe(3);

    // Assignment 1
    expect(events[0].courseName).toBe("CS301");
    expect(events[0].type).toBe("assignment");
    expect(events[0].dueDate).toBe("2026-11-22");
    expect(events[0].title).toContain("Assignment 3");

    // Quiz 2
    expect(events[1].courseName).toBe("CS304");
    expect(events[1].type).toBe("quiz");
    expect(events[1].urgency).toBe("high");

    // Lab 3
    expect(events[2].courseName).toBe("EE301");
    expect(events[2].type).toBe("lab");
  });

  it("handles malformed or empty feed gracefully without crashing", () => {
    expect(parseMoodleIcal("")).toEqual([]);
    expect(parseMoodleIcal("HELLO WORLD NOT CALENDAR")).toEqual([]);
  });
});
