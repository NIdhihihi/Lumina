export type EmbeddingResult =
  | { ok: true; vector: number[] }
  | { ok: false; error: string };

const HASH_VECTOR_DIM = 256;

function getEmbeddingConfig() {
  return {
    provider: (process.env.EMBEDDING_PROVIDER || "local").toLowerCase(),
    apiKey: process.env.EMBEDDING_API_KEY || process.env.AI_API_KEY || "",
    model: process.env.EMBEDDING_MODEL || "text-embedding-3-small",
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
  };
}

/**
 * 32-bit FNV-1a hash algorithm for deterministic subword feature hashing.
 */
function fnv1a(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function addHashedFeature(vec: Float64Array, token: string, weight: number): void {
  const h = fnv1a(token);
  const dim = h % HASH_VECTOR_DIM;
  const sign = (h & 0x80000000) === 0 ? 1 : -1;
  vec[dim] += sign * weight;
}

/**
 * Pure-JS local keyword-hash retrieval vector (word + char 3/4-gram feature hashing + L2 norm).
 * Runs completely offline without external ML runtimes.
 */
export function embedKeywordHash(text: string): EmbeddingResult {
  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return { ok: true, vector: new Array(HASH_VECTOR_DIM).fill(0) };
  }

  const rawVector = new Float64Array(HASH_VECTOR_DIM);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  for (const word of words) {
    addHashedFeature(rawVector, word, 1.5);
    for (let j = 0; j <= word.length - 3; j++) {
      addHashedFeature(rawVector, word.slice(j, j + 3), 0.8);
    }
    for (let j = 0; j <= word.length - 4; j++) {
      addHashedFeature(rawVector, word.slice(j, j + 4), 0.5);
    }
  }

  let sumSq = 0;
  for (let i = 0; i < HASH_VECTOR_DIM; i++) {
    sumSq += rawVector[i] * rawVector[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) {
    return { ok: true, vector: new Array(HASH_VECTOR_DIM).fill(0) };
  }

  const normalized = new Array<number>(HASH_VECTOR_DIM);
  for (let i = 0; i < HASH_VECTOR_DIM; i++) {
    normalized[i] = rawVector[i] / norm;
  }
  return { ok: true, vector: normalized };
}

const EMBEDDING_TIMEOUT_MS = 15_000;

async function embedOpenAI(text: string, apiKey: string, model: string): Promise<EmbeddingResult> {
  if (!apiKey) {
    return embedKeywordHash(text);
  }

  try {
    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, input: text }),
    });

    if (!response.ok) {
      return {
        ok: false,
        error: `OpenAI embedding request failed (HTTP ${response.status}).`,
      };
    }

    const data = await response.json();
    const vector = data.data?.[0]?.embedding;
    if (!Array.isArray(vector)) {
      return { ok: false, error: "OpenAI embedding response missing vector." };
    }
    return { ok: true, vector };
  } catch {
    return { ok: false, error: "OpenAI embedding request timed out or failed." };
  }
}

async function embedOllama(text: string, baseUrl: string): Promise<EmbeddingResult> {
  try {
    const response = await fetch(`${baseUrl}/api/embeddings`, {
      method: "POST",
      signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "nomic-embed-text", prompt: text }),
    });

    if (!response.ok) {
      return {
        ok: false,
        error: `Ollama embedding request failed (HTTP ${response.status}).`,
      };
    }

    const data = await response.json();
    if (!Array.isArray(data.embedding)) {
      return { ok: false, error: "Ollama embedding response missing vector." };
    }
    return { ok: true, vector: data.embedding };
  } catch {
    return { ok: false, error: "Ollama embedding request timed out or failed." };
  }
}

export async function embedText(text: string): Promise<EmbeddingResult> {
  const { provider, apiKey, model, ollamaBaseUrl } = getEmbeddingConfig();

  switch (provider) {
    case "openai":
      return embedOpenAI(text, apiKey, model);
    case "ollama":
      return embedOllama(text, ollamaBaseUrl);
    case "local":
    case "keyword":
    case "hash":
    default:
      return embedKeywordHash(text);
  }
}

export async function embedTexts(texts: string[]): Promise<EmbeddingResult[] | { ok: false; error: string }> {
  const results: EmbeddingResult[] = [];
  for (const text of texts) {
    const result = await embedText(text);
    if (!result.ok) return result;
    results.push(result);
  }
  return results;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
