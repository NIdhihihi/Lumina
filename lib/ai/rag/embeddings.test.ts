import { describe, it, expect } from "vitest";
import { embedKeywordHash, cosineSimilarity, embedText } from "./embeddings";

describe("Local Keyword-Hash Retrieval Vectors", () => {
  it("generates a 256-dimensional unit-normalized hash vector on-device", () => {
    const text = "All students must maintain 75% attendance for examinations.";
    const result = embedKeywordHash(text);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.vector).toHaveLength(256);
    let sumSq = 0;
    for (const v of result.vector) {
      sumSq += v * v;
    }
    expect(Math.abs(Math.sqrt(sumSq) - 1.0)).toBeLessThan(0.001);
  });

  it("scores overlapping keyword/subword text higher than unrelated text", () => {
    const textA = "minimum attendance threshold requirement of 75 percent";
    const textB = "minimum attendance 75 percent required for exams";
    const unrelated = "making chocolate chip pancakes on sunday morning";

    const resA = embedKeywordHash(textA);
    const resB = embedKeywordHash(textB);
    const resUnrelated = embedKeywordHash(unrelated);

    expect(resA.ok && resB.ok && resUnrelated.ok).toBe(true);
    if (!resA.ok || !resB.ok || !resUnrelated.ok) return;

    const simRelated = cosineSimilarity(resA.vector, resB.vector);
    const simUnrelated = cosineSimilarity(resA.vector, resUnrelated.vector);

    expect(simRelated).toBeGreaterThan(simUnrelated);
    expect(simRelated).toBeGreaterThan(0.2);
  });

  it("embedText defaults gracefully to local keyword-hash retrieval when no key is set", async () => {
    const res = await embedText("Theory of computation and finite state machines");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.vector.length).toBe(256);
  });
});
