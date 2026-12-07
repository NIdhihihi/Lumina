import { z } from "zod";

export const studyPlanBlockSchema = z.object({
  date: z.string(),
  subjectId: z.string().optional(),
  topic: z.string(),
  durationMinutes: z.number().int().positive(),
});

export const studyPlanSchema = z.object({
  summary: z.string(),
  blocks: z.array(studyPlanBlockSchema).min(1),
});

export const taskPrioritySchema = z.object({
  taskId: z.string(),
  title: z.string(),
  priority: z.enum(["low", "medium", "high"]),
  reason: z.string(),
});

export const taskPriorityListSchema = z.array(taskPrioritySchema).min(1);

function extractBalancedJson(raw: string, openChar: "{" | "["): string | null {
  const closeChar = openChar === "{" ? "}" : "]";
  for (let start = raw.indexOf(openChar); start !== -1; start = raw.indexOf(openChar, start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < raw.length; i++) {
      const ch = raw[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === openChar) {
        depth += 1;
      } else if (ch === closeChar) {
        depth -= 1;
        if (depth === 0) {
          const candidate = raw.slice(start, i + 1);
          try {
            JSON.parse(candidate);
            return candidate;
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

function parseWithSchema<T>(
  raw: string,
  openChar: "{" | "[",
  schema: z.ZodType<T>,
  missingMsg: string,
  parseErrorMsg: string
) {
  const jsonText = extractBalancedJson(raw, openChar);
  if (!jsonText) return { ok: false as const, error: missingMsg };
  try {
    const parsed = JSON.parse(jsonText);
    const validated = schema.safeParse(parsed);
    if (!validated.success) {
      return { ok: false as const, error: validated.error.message };
    }
    return { ok: true as const, data: validated.data };
  } catch {
    return { ok: false as const, error: parseErrorMsg };
  }
}

export function parseStudyPlan(raw: string) {
  return parseWithSchema(
    raw,
    "{",
    studyPlanSchema,
    "No JSON study plan found in model output.",
    "Study plan JSON could not be parsed."
  );
}

export function parseTaskPriorities(raw: string) {
  return parseWithSchema(
    raw,
    "[",
    taskPriorityListSchema,
    "No JSON task priority list found in model output.",
    "Task priority JSON could not be parsed."
  );
}
