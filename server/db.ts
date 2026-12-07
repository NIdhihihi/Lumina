import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const fileLocks = new Map<string, Promise<unknown>>();

function getDataDir(): string {
  const customDir = process.env.LUMINA_DATA_DIR?.trim();
  return customDir ? path.resolve(customDir) : path.join(process.cwd(), "data");
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function resolveSafeFile(dataDir: string, filename: string): string {
  const safeName = path.basename(filename);
  return path.join(dataDir, safeName);
}

function getSamplePath(dataDir: string, filename: string): string | null {
  const safeName = path.basename(filename);
  if (!safeName.endsWith(".json") || safeName.endsWith(".sample.json")) {
    return null;
  }
  const sampleName = safeName.replace(/\.json$/, ".sample.json");
  return path.join(dataDir, sampleName);
}

export async function withFileLock<T>(filename: string, fn: () => Promise<T>): Promise<T> {
  const key = path.basename(filename);
  const prev = fileLocks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => fn());
  fileLocks.set(key, next);
  try {
    return await next;
  } finally {
    if (fileLocks.get(key) === next) {
      fileLocks.delete(key);
    }
  }
}

export function readJSON<T>(filename: string, defaultValue: T): T {
  const dataDir = getDataDir();
  ensureDir(dataDir);
  const filePath = resolveSafeFile(dataDir, filename);

  if (fs.existsSync(filePath)) {
    const data = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(data) as T;
  }

  const samplePath = getSamplePath(dataDir, filename);
  if (samplePath && fs.existsSync(/*turbopackIgnore: true*/ samplePath)) {
    const sampleData = fs.readFileSync(/*turbopackIgnore: true*/ samplePath, "utf-8");
    return JSON.parse(sampleData) as T;
  }

  return defaultValue;
}

export function writeJSON(filename: string, data: unknown): void {
  const dataDir = getDataDir();
  ensureDir(dataDir);
  const filePath = resolveSafeFile(dataDir, filename);
  const tmpPath = path.join(
    dataDir,
    `.${path.basename(filename)}.${process.pid}.${crypto.randomUUID()}.tmp`
  );

  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}
