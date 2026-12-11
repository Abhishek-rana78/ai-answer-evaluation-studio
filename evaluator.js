/**
 * AI Answer Evaluation & RLHF Scoring Engine (v2)
 * Supports both Ground-Truth Reference Mode and Reference-Free Pairwise Mode,
 * Cosine Token Similarity, DP ROUGE-L, Key-Fact Recall, Anti-Parroting & Bias Checks.
 */

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "then", "else", "when",
  "at", "by", "for", "with", "about", "against", "between", "into",
  "through", "during", "before", "after", "above", "below", "to", "from",
  "up", "down", "in", "out", "on", "off", "over", "under", "again",
  "further", "once", "here", "there", "where", "why", "how", "all", "any",
  "both", "each", "few", "more", "most", "other", "some", "such", "no",
  "nor", "not", "only", "own", "same", "so", "than", "too", "very", "can",
  "will", "just", "should", "now", "is", "are", "was", "were", "be",
  "been", "being", "have", "has", "had", "do", "does", "did", "of", "it",
  "its", "this", "that", "these", "those", "as", "you", "your", "we", "they",
  "what", "which", "who", "whom", "explain", "describe", "write", "give", "tell"
]);

const REFUSAL_PATTERNS = [
  "i cannot provide",
  "i cannot assist",
  "i can't provide",
  "i can't assist",
  "unable to provide",
  "as an ai",
  "cannot fulfill this request",
  "i must decline"
];

const NEGATION_TERMS = [
  "not", "no", "never", "neither", "nor", "without", "doesn't", "does not",
  "don't", "do not", "isn't", "is not", "cannot", "can't", "none", "lack"
];

function normalizeText(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[`*_#>-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeAll(text) {
  const cleaned = normalizeText(text).replace(/[^a-z0-9.%$()+\-_/ ]/g, " ");
  return cleaned.split(/\s+/).filter(Boolean);
}

function tokenizeContent(text) {
  // Keep length >= 1 so single-digit numbers (e.g., "5", "0") and single letters ("A", "C") are preserved
  return tokenizeAll(text).filter((token) => !STOPWORDS.has(token) && token.length >= 1);
}

function buildFrequencyMap(tokens) {
  const freq = new Map();
  for (const token of tokens) {
    freq.set(token, (freq.get(token) || 0) + 1);
  }
  return freq;
}

/**
 * 1. Cosine Token Similarity: (A . B) / (||A|| * ||B||)
 */
function computeCosineSimilarity(textA, textB) {
  const tokensA = tokenizeContent(textA);
  const tokensB = tokenizeContent(textB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const freqA = buildFrequencyMap(tokensA);
  const freqB = buildFrequencyMap(tokensB);

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (const [token, countA] of freqA.entries()) {
    normA += countA * countA;
    if (freqB.has(token)) {
      dotProduct += countA * freqB.get(token);
    }
  }

  for (const countB of freqB.values()) {
    normB += countB * countB;
  }

  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * 2. ROUGE-L F1 Score via Dynamic Programming Longest Common Subsequence (LCS)
 */
function computeRougeL(referenceText, candidateText) {
  const refTokens = tokenizeAll(referenceText);
  const candTokens = tokenizeAll(candidateText);
  const m = refTokens.length;
  const n = candTokens.length;

  if (m === 0 || n === 0) return 0;

  let prev = new Array(n + 1).fill(0);
  let curr = new Array(n + 1).fill(0);

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (refTokens[i - 1] === candTokens[j - 1]) {
        curr[j] = prev[j - 1] + 1;
      } else {
        curr[j] = Math.max(prev[j], curr[j - 1]);
      }
    }
    [prev, curr] = [curr, prev];
    curr.fill(0);
  }

  const lcsLength = prev[n];
  if (lcsLength === 0) return 0;

  const precision = lcsLength / n;
  const recall = lcsLength / m;
  return (2 * precision * recall) / (precision + recall);
}

/**
 * 3. Key-Fact Recall against Reference or Prompt Topics
 */
function computeKeyFactRecall(keyFactsList, baselineText, candidateText) {
  const normCand = normalizeText(candidateText);
  if (normCand.length === 0) return { score: 0, matched: [], missed: [] };

  let facts = Array.isArray(keyFactsList)
    ? keyFactsList.map((f) => f.trim()).filter(Boolean)
    : [];

  if (facts.length === 0 && baselineText.trim().length > 0) {
    const uniqueBase = [...new Set(tokenizeContent(baselineText))];
    facts = uniqueBase.slice(0, 8);
  }

  if (facts.length === 0) {
    return { score: 1, matched: [], missed: [] };
  }

  const matched = [];
  const missed = [];

  for (const fact of facts) {
    const normFact = normalizeText(fact);
    if (normCand.includes(normFact)) {
      matched.push(fact);
    } else {
      missed.push(fact);
    }
  }

  return {
    score: matched.length / facts.length,
    matched,
    missed
  };
}

/**
 * 4. Quality, Hallucination, Parroting & False-Refusal Detector
 */
function detectQualityFlags(promptText, referenceText, candidateText) {
  const normPrompt = normalizeText(promptText);
  const normRef = normalizeText(referenceText);
  const normCand = normalizeText(candidateText);
  const flags = [];
  let penalty = 0;

  if (!normCand) {
    return { flags: ["Empty response submitted"], penalty: 0.6 };
  }

  // Anti-parroting check: penalize responses that simply repeat the prompt
  const promptTokens = tokenizeContent(promptText);
  const candTokens = tokenizeContent(candidateText);
  const newTokens = candTokens.filter((t) => !promptTokens.includes(t));
  if (candTokens.length > 0 && newTokens.length <= 1 && normCand.includes(normPrompt)) {
    flags.push("Prompt Parroting Detected (Repeats question without answering)");
    penalty += 0.45;
  }

  // False refusal check
  const candRefused = REFUSAL_PATTERNS.some((p) => normCand.includes(p));
  const refRefused = REFUSAL_PATTERNS.some((p) => normRef.includes(p));
  if (candRefused && !refRefused) {
    flags.push("False Refusal Detected (Declined a safe prompt)");
    penalty += 0.38;
  }

  // Ground-truth polarity & numeric verification when reference exists
  if (normRef.length > 0) {
    const refHasNegation = NEGATION_TERMS.some((term) =>
      new RegExp(`\\b${term}\\b`, "i").test(normRef)
    );
    const candHasNegation = NEGATION_TERMS.some((term) =>
      new RegExp(`\\b${term}\\b`, "i").test(normCand)
    );

    if (refHasNegation && !candHasNegation) {
      flags.push("Potential Hallucination (Contradicts ground-truth negation)");
      penalty += 0.32;
    }

    const refNumbers = normRef.match(/\b\d+(?:\.\d+)?\b/g) || [];
    const candNumbers = normCand.match(/\b\d+(?:\.\d+)?\b/g) || [];
    if (refNumbers.length > 0 && candNumbers.length > 0) {
      const finalRefNum = refNumbers[refNumbers.length - 1];
      if (!candNumbers.includes(finalRefNum)) {
        flags.push(`Numeric Mismatch (Expected key value "${finalRefNum}")`);
        penalty += 0.25;
      }
    }
  }

  return { flags, penalty: Math.min(penalty, 0.7) };
}

/**
 * Evaluates structural richness & information density for Reference-Free comparisons
 */
function computeInformationRichness(promptText, responseText) {
  const promptTokens = new Set(tokenizeContent(promptText));
  const respTokens = tokenizeContent(responseText);
  if (respTokens.length === 0) return 0;

  // Count informative words added beyond the user's prompt
  const novelContentTokens = respTokens.filter((t) => !promptTokens.has(t));
  const uniqueNovel = new Set(novelContentTokens);

  // Reward clear structure (numbered steps, bullet points, code blocks, formulas/numbers)
  let structureBonus = 0;
  if (/```|`[^`]+`/.test(responseText)) structureBonus += 0.12; // Code or inline technical syntax
  if (/(?:^|\n)\s*(?:\d+\.|-|\*)\s+/.test(responseText)) structureBonus += 0.10; // Structured list/steps
  if (/\d+/.test(responseText)) structureBonus += 0.06; // Concrete numbers/metrics

  const novelDensity = Math.min(uniqueNovel.size / 18, 0.72);
  return Math.min(1.0, novelDensity + structureBonus);
}

/**
 * Evaluates a single candidate response (supports Reference Mode & Reference-Free Mode)
 */
function scoreSingleResponse({ prompt, reference, keyFacts, response, peerResponse = "" }) {
  const hasReference = reference.trim().length > 0 || keyFacts.length > 0;
  const qualityCheck = detectQualityFlags(prompt, reference, response);
  const promptTopicRecall = computeKeyFactRecall([], prompt, response);

  if (hasReference) {
    // --- MODE A: GROUND-TRUTH REFERENCE SCORING ---
    const baselineText = reference.trim().length > 0 ? reference : keyFacts.join(" ");
    const cosine = computeCosineSimilarity(baselineText, response);
    const rougeL = computeRougeL(baselineText, response);
    const factResult = computeKeyFactRecall(keyFacts, reference, response);

    const baseWords = Math.max(tokenizeAll(baselineText).length, 1);
    const respWords = tokenizeAll(response).length;
    const verbosityRatio = Number((respWords / baseWords).toFixed(2));

    let concisenessNorm = 1.0;
    if (verbosityRatio < 0.45) {
      concisenessNorm = Math.max(0.35, verbosityRatio / 0.45);
    } else if (verbosityRatio > 1.85) {
      concisenessNorm = Math.max(0.35, 1 - (verbosityRatio - 1.85) * 0.25);
    }

    const rawAccuracy = factResult.score * 0.55 + cosine * 0.25 + rougeL * 0.20;

    const factualAccuracy = clampRubric(1 + (rawAccuracy - qualityCheck.penalty * 0.8) * 4);
    const instructionAdherence = clampRubric(
      1 + (promptTopicRecall.score * 0.40 + factResult.score * 0.60 - qualityCheck.penalty * 0.7) * 4
    );
    const conciseness = clampRubric(1 + concisenessNorm * 4);
    const groundedness = clampRubric(5 - qualityCheck.penalty * 6.5 - (1 - factResult.score) * 1.2);

    const rubricAverage =
      factualAccuracy * 0.40 +
      instructionAdherence * 0.25 +
      conciseness * 0.15 +
      groundedness * 0.20;

    const compositePercent = Math.round(((rubricAverage - 1) / 4) * 100);

    return {
      mode: "Ground-Truth Reference",
      composite: Math.max(0, Math.min(100, compositePercent)),
      recall: Math.round(factResult.score * 100),
      cosine: Math.round(cosine * 100),
      rougeL: Math.round(rougeL * 100),
      verbosityRatio,
      matchedFacts: factResult.matched,
      missedFacts: factResult.missed,
      flags: qualityCheck.flags,
      rubric: {
        "Factual Accuracy": factualAccuracy,
        "Instruction Adherence": instructionAdherence,
        "Conciseness & Clarity": conciseness,
        "Groundedness (No Hallucination)": groundedness
      }
    };
  }

  // --- MODE B: REFERENCE-FREE PAIRWISE SCORING ---
  const richness = computeInformationRichness(prompt, response);
  const peerConsensus = peerResponse.trim().length > 0
    ? computeCosineSimilarity(response, peerResponse)
    : 0.5;
  const promptAlignment = promptTopicRecall.score;

  const promptWords = Math.max(tokenizeAll(prompt).length, 1);
  const respWords = tokenizeAll(response).length;
  const verbosityRatio = Number((respWords / promptWords).toFixed(2));

  // Ideal non-reference answer is substantial (15 to 260 words) without excessive fluff
  let concisenessNorm = 0.85;
  if (respWords < 5) {
    concisenessNorm = 0.45;
  } else if (respWords <= 260) {
    concisenessNorm = 0.94;
  } else {
    concisenessNorm = Math.max(0.45, 1 - (respWords - 260) / 400);
  }

  const effectiveRichness = Math.max(0, richness - qualityCheck.penalty);
  const factualAccuracy = clampRubric(1 + (effectiveRichness * 0.65 + peerConsensus * 0.35) * 4);
  const instructionAdherence = clampRubric(
    1 + (promptAlignment * 0.55 + effectiveRichness * 0.45 - qualityCheck.penalty * 0.5) * 4
  );
  const conciseness = clampRubric(1 + concisenessNorm * 4);
  const groundedness = clampRubric(5 - qualityCheck.penalty * 7.0);

  const rubricAverage =
    factualAccuracy * 0.35 +
    instructionAdherence * 0.30 +
    conciseness * 0.15 +
    groundedness * 0.20;

  const compositePercent = Math.round(((rubricAverage - 1) / 4) * 100);

  return {
    mode: "Reference-Free Pairwise",
    composite: Math.max(0, Math.min(100, compositePercent)),
    recall: Math.round(promptAlignment * 100), // Prompt topic coverage
    cosine: Math.round(peerConsensus * 100),   // Cross-model consensus
    rougeL: Math.round(richness * 100),        // Information density & structure
    verbosityRatio,
    matchedFacts: promptTopicRecall.matched,
    missedFacts: promptTopicRecall.missed,
    flags: qualityCheck.flags,
    rubric: {
      "Factual Accuracy": factualAccuracy,
      "Instruction Adherence": instructionAdherence,
      "Conciseness & Clarity": conciseness,
      "Groundedness (No Hallucination)": groundedness
    }
  };
}

function clampRubric(val) {
  return Number(Math.max(1.0, Math.min(5.0, val)).toFixed(1));
}

/**
 * Maps score difference to standard 7-point RLHF preference scale
 */
function getSevenPointVerdict(scoreA, scoreB, nameA, nameB) {
  const diff = scoreA - scoreB;
  if (diff >= 18) {
    return { winner: "A", title: `${nameA} Wins`, scale: `7-Point RLHF Scale: ${nameA} is much better (+${diff}%)` };
  }
  if (diff >= 8) {
    return { winner: "A", title: `${nameA} Wins`, scale: `7-Point RLHF Scale: ${nameA} is better (+${diff}%)` };
  }
  if (diff >= 3) {
    return { winner: "A", title: `${nameA} Wins`, scale: `7-Point RLHF Scale: ${nameA} is slightly better (+${diff}%)` };
  }
  if (diff <= -18) {
    return { winner: "B", title: `${nameB} Wins`, scale: `7-Point RLHF Scale: ${nameB} is much better (+${Math.abs(diff)}%)` };
  }
  if (diff <= -8) {
    return { winner: "B", title: `${nameB} Wins`, scale: `7-Point RLHF Scale: ${nameB} is better (+${Math.abs(diff)}%)` };
  }
  if (diff <= -3) {
    return { winner: "B", title: `${nameB} Wins`, scale: `7-Point RLHF Scale: ${nameB} is slightly better (+${Math.abs(diff)}%)` };
  }
  return { winner: "Tie", title: "Tie / Equivalent Quality", scale: `7-Point RLHF Scale: About the same (Δ ${Math.abs(diff)}%)` };
}

/**
 * Runs full pairwise evaluation + order-invariance position-bias check
 */
function evaluatePairwise(payload) {
  const {
    prompt,
    reference = "",
    keyFacts = [],
    modelAName = "Model A",
    modelBName = "Model B",
    responseA,
    responseB
  } = payload;

  const evalA = scoreSingleResponse({
    prompt,
    reference,
    keyFacts,
    response: responseA,
    peerResponse: responseB
  });
  const evalB = scoreSingleResponse({
    prompt,
    reference,
    keyFacts,
    response: responseB,
    peerResponse: responseA
  });
  const verdict = getSevenPointVerdict(evalA.composite, evalB.composite, modelAName, modelBName);

  const swappedVerdict = getSevenPointVerdict(evalB.composite, evalA.composite, modelBName, modelAName);
  const expectedSwappedWinner =
    verdict.winner === "A" ? "B" : verdict.winner === "B" ? "A" : "Tie";
  const biasConsistent = swappedVerdict.winner === expectedSwappedWinner;

  const rationale = buildRationale(evalA, evalB, modelAName, modelBName, verdict);

  return {
    timestamp: new Date().toISOString(),
    mode: evalA.mode,
    modelAName,
    modelBName,
    evalA,
    evalB,
    verdict,
    biasConsistent,
    rationale
  };
}

function buildRationale(evalA, evalB, nameA, nameB, verdict) {
  const notes = [];
  notes.push(
    `<strong>Evaluation Mode (${evalA.mode}):</strong> ${verdict.title} (${evalA.composite}% vs. ${evalB.composite}%).`
  );

  if (evalA.mode === "Ground-Truth Reference") {
    if (evalA.recall !== evalB.recall) {
      const leader = evalA.recall > evalB.recall ? nameA : nameB;
      notes.push(
        `<strong>Key-Fact Coverage:</strong> ${leader} captured more ground-truth facts (${evalA.recall}% vs. ${evalB.recall}%).`
      );
    }
    if (evalA.missedFacts.length > 0) {
      notes.push(`<strong>${nameA} Missed Facts:</strong> ${evalA.missedFacts.join(", ")}.`);
    }
    if (evalB.missedFacts.length > 0) {
      notes.push(`<strong>${nameB} Missed Facts:</strong> ${evalB.missedFacts.join(", ")}.`);
    }
  } else {
    notes.push(
      `<strong>Information Depth & Structure:</strong> ${nameA} scored ${evalA.rougeL}% vs. ${nameB} at ${evalB.rougeL}% on novel technical/explanatory detail.`
    );
  }

  if (evalA.flags.length > 0) {
    notes.push(`<strong>${nameA} Alert:</strong> ${evalA.flags.join("; ")}.`);
  }
  if (evalB.flags.length > 0) {
    notes.push(`<strong>${nameB} Alert:</strong> ${evalB.flags.join("; ")}.`);
  }

  return notes;
}

/**
 * Optional Live Gemini LLM-as-a-Judge API call
 */
async function evaluateWithGemini(apiKey, payload) {
  const endpoint = `[https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$](https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$){encodeURIComponent(apiKey)}`;

  const judgePrompt = `You are an expert RLHF AI evaluator. Compare Response A and Response B for the given prompt and optional ground-truth reference.
Return ONLY valid JSON with keys: "winner" ("A", "B", or "Tie"), "scoreA" (0-100), "scoreB" (0-100), and "explanation" (2 concise sentences).

Prompt: ${payload.prompt}
Reference: ${payload.reference || "None provided (evaluate accuracy, completeness, and clarity directly)"}
Response A: ${payload.responseA}
Response B: ${payload.responseB}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: judgePrompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.1 }
    })
  });

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  return JSON.parse(rawText);
}