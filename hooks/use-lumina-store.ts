import { create } from 'zustand';
import type {
  ChatMessage,
  ClassSession,
  Expense,
  Note,
  Subject,
  Task,
} from '@/lib/types';

export interface StudentProfile {
  name: string;
  email: string;
  college: string;
  branch: string;
  semester: string;
}

export interface FocusSessionState {
  isActive: boolean;
  mode: "focus" | "break";
  timeLeft: number;
  totalDuration: number;
  topic: string;
  distractionCount: number;
  cognitiveDebt: number;
}

const DEFAULT_PROFILE: StudentProfile = {
  name: "Student",
  email: "student@university.edu",
  college: "Institute of Technology",
  branch: "Computer Science & Engineering",
  semester: "Semester 5",
};

const DEFAULT_FOCUS_SESSION: FocusSessionState = {
  isActive: false,
  mode: "focus",
  timeLeft: 25 * 60,
  totalDuration: 25 * 60,
  topic: "Deep Study",
  distractionCount: 0,
  cognitiveDebt: 0,
};

interface LuminaState {
  profile: StudentProfile;
  notes: Note[];
  attendance: Subject[];
  expenses: Expense[];
  tasks: Task[];
  chatHistory: ChatMessage[];
  timetable: ClassSession[];
  focusSession: FocusSessionState;
  updateProfile: (profile: Partial<StudentProfile>) => void;
  startFocus: (durationMinutes?: number, topic?: string) => void;
  pauseFocus: () => void;
  resumeFocus: () => void;
  stopFocus: () => void;
  updateFocusTimeLeft: (timeLeft: number) => void;
  setFocusMode: (mode: FocusSessionState["mode"], timeLeft: number) => void;
  recordDistraction: () => void;
  setFocusDebt: (debt: number) => void;
  fetchNotes: () => Promise<void>;
  fetchAttendance: () => Promise<void>;
  fetchExpenses: () => Promise<void>;
  fetchTasks: () => Promise<void>;
  fetchChatHistory: () => Promise<void>;
  fetchTimetable: () => Promise<void>;
  clearData: (target?: string) => Promise<void>;
}

export const useLuminaStore = create<LuminaState>((set, get) => ({
  profile: DEFAULT_PROFILE,
  notes: [],
  attendance: [],
  expenses: [],
  tasks: [],
  chatHistory: [],
  timetable: [],
  focusSession: DEFAULT_FOCUS_SESSION,

  startFocus: (durationMinutes = 25, topic = "Deep Study") => {
    set((state) => ({
      focusSession: {
        ...state.focusSession,
        isActive: true,
        mode: "focus",
        timeLeft: durationMinutes * 60,
        totalDuration: durationMinutes * 60,
        topic,
        distractionCount: 0,
      },
    }));
  },

  pauseFocus: () => {
    set((state) => ({
      focusSession: { ...state.focusSession, isActive: false },
    }));
  },

  resumeFocus: () => {
    set((state) => ({
      focusSession: { ...state.focusSession, isActive: true },
    }));
  },

  stopFocus: () => {
    set((state) => ({
      focusSession: {
        ...DEFAULT_FOCUS_SESSION,
        cognitiveDebt: state.focusSession.cognitiveDebt,
      },
    }));
  },

  updateFocusTimeLeft: (timeLeft: number) => {
    set((state) => ({
      focusSession: { ...state.focusSession, timeLeft },
    }));
  },

  setFocusMode: (mode, timeLeft) => {
    set((state) => ({
      focusSession: {
        ...state.focusSession,
        isActive: false,
        mode,
        timeLeft,
        totalDuration: timeLeft,
      },
    }));
  },

  recordDistraction: () => {
    set((state) => ({
      focusSession: {
        ...state.focusSession,
        distractionCount: state.focusSession.distractionCount + 1,
      },
    }));
  },

  setFocusDebt: (cognitiveDebt: number) => {
    set((state) => ({
      focusSession: {
        ...state.focusSession,
        cognitiveDebt,
      },
    }));
  },

  updateProfile: (updated) => {
    set((state) => {
      const next = { ...state.profile, ...updated };
      if (typeof window !== "undefined") {
        localStorage.setItem("lumina_student_profile", JSON.stringify(next));
      }
      return { profile: next };
    });
  },

  fetchNotes: async () => {
    try {
      const res = await fetch('/api/notes');
      const data = await res.json();
      set({ notes: Array.isArray(data) ? data : [] });
    } catch {
      set({ notes: [] });
    }
  },

  fetchAttendance: async () => {
    try {
      const res = await fetch('/api/attendance');
      const data = await res.json();
      set({ attendance: Array.isArray(data) ? data : [] });
    } catch {
      set({ attendance: [] });
    }
  },

  fetchExpenses: async () => {
    try {
      const res = await fetch('/api/expenses');
      const data = await res.json();
      set({ expenses: Array.isArray(data) ? data : [] });
    } catch {
      set({ expenses: [] });
    }
  },

  fetchTasks: async () => {
    try {
      const res = await fetch('/api/tasks');
      const data = await res.json();
      set({ tasks: Array.isArray(data) ? data : [] });
    } catch {
      set({ tasks: [] });
    }
  },

  fetchChatHistory: async () => {
    try {
      const res = await fetch('/api/ai/chat');
      const data = await res.json();
      set({ chatHistory: Array.isArray(data) ? data : [] });
    } catch {
      set({ chatHistory: [] });
    }
  },

  fetchTimetable: async () => {
    try {
      const res = await fetch('/api/timetable');
      const data = await res.json();
      set({ timetable: Array.isArray(data) ? data : [] });
    } catch {
      set({ timetable: [] });
    }
  },

  clearData: async (target = "all") => {
    const res = await fetch('/api/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target, confirm: 'RESET_LUMINA_DATA' }),
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload?.error || `Reset failed (HTTP ${res.status})`);
    }
    await Promise.all([
      get().fetchAttendance(),
      get().fetchNotes(),
      get().fetchExpenses(),
      get().fetchTasks(),
      get().fetchTimetable(),
      get().fetchChatHistory(),
    ]);
  },
}));
