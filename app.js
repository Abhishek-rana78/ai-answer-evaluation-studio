/**
 * UI Controller, Chart.js Visualization, Batch Benchmark Runner & Export Handler
 */

let currentEvaluation = null;
let batchResults = [];
let comparisonChart = null;
let loadedSamplePrompt = "";

document.addEventListener("DOMContentLoaded", () => {
  const benchmarkSelect = document.getElementById("benchmarkSelect");
  const loadBenchmarkBtn = document.getElementById("loadBenchmarkBtn");
  const clearBtn = document.getElementById("clearBtn");
  const promptInput = document.getElementById("promptInput");
  const evaluateBtn = document.getElementById("evaluateBtn");
  const swapOrderBtn = document.getElementById("swapOrderBtn");
  const batchRunBtn = document.getElementById("batchRunBtn");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const exportJsonBtn = document.getElementById("exportJsonBtn");
  const useGeminiToggle = document.getElementById("useGeminiToggle");
  const geminiApiKey = document.getElementById("geminiApiKey");

  // Populate sample benchmark dropdown
  BENCHMARK_TASKS.forEach((task, index) => {
    const option = document.createElement("option");
    option.value = index;
    option.textContent = `${task.id} — ${task.category}: ${task.title}`;
    benchmarkSelect.appendChild(option);
  });

  // Load first sample task on startup
  loadTaskIntoForm(0);

  // Auto-clear leftover sample reference/key-facts if user types a custom prompt
  promptInput.addEventListener("input", () => {
    const currentPrompt = promptInput.value.trim();
    if (loadedSamplePrompt && currentPrompt !== loadedSamplePrompt) {
      document.getElementById("referenceInput").value = "";
      document.getElementById("keyFactsInput").value = "";
      loadedSamplePrompt = "";
    }
  });

  loadBenchmarkBtn.addEventListener("click", () => {
    loadTaskIntoForm(Number(benchmarkSelect.value));
  });

  benchmarkSelect.addEventListener("change", () => {
    loadTaskIntoForm(Number(benchmarkSelect.value));
  });

  clearBtn.addEventListener("click", () => {
    loadedSamplePrompt = "";
    document.getElementById("promptInput").value = "";
    document.getElementById("referenceInput").value = "";
    document.getElementById("keyFactsInput").value = "";
    document.getElementById("modelAName").value = "Model A (Candidate)";
    document.getElementById("modelBName").value = "Model B (Baseline)";
    document.getElementById("responseAInput").value = "";
    document.getElementById("responseBInput").value = "";
    document.getElementById("resultsSection").classList.add("hidden");
    document.getElementById("batchSection").classList.add("hidden");
    currentEvaluation = null;
    batchResults = [];
    exportCsvBtn.disabled = true;
    exportJsonBtn.disabled = true;
    promptInput.focus();
  });

  useGeminiToggle.addEventListener("change", () => {
    geminiApiKey.disabled = !useGeminiToggle.checked;
    if (useGeminiToggle.checked) {
      geminiApiKey.focus();
    }
  });

  evaluateBtn.addEventListener("click", () => {
    runSingleEvaluation(false);
  });

  swapOrderBtn.addEventListener("click", () => {
    const nameAEl = document.getElementById("modelAName");
    const nameBEl = document.getElementById("modelBName");
    const respAEl = document.getElementById("responseAInput");
    const respBEl = document.getElementById("responseBInput");

    [nameAEl.value, nameBEl.value] = [nameBEl.value, nameAEl.value];
    [respAEl.value, respBEl.value] = [respBEl.value, respAEl.value];

    runSingleEvaluation(true);
  });

  batchRunBtn.addEventListener("click", runAllBenchmarks);
  exportCsvBtn.addEventListener("click", exportResultsAsCsv);
  exportJsonBtn.addEventListener("click", exportResultsAsJson);
});

function loadTaskIntoForm(index) {
  const task = BENCHMARK_TASKS[index];
  if (!task) return;

  loadedSamplePrompt = task.prompt.trim();
  document.getElementById("promptInput").value = task.prompt;
  document.getElementById("referenceInput").value = task.reference;
  document.getElementById("keyFactsInput").value = task.keyFacts.join(", ");
  document.getElementById("modelAName").value = task.modelAName;
  document.getElementById("modelBName").value = task.modelBName;
  document.getElementById("responseAInput").value = task.responseA;
  document.getElementById("responseBInput").value = task.responseB;
}

function getFormPayload() {
  const prompt = document.getElementById("promptInput").value.trim();
  const reference = document.getElementById("referenceInput").value.trim();
  const rawFacts = document.getElementById("keyFactsInput").value.trim();
  const keyFacts = rawFacts ? rawFacts.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const modelAName = document.getElementById("modelAName").value.trim() || "Model A";
  const modelBName = document.getElementById("modelBName").value.trim() || "Model B";
  const responseA = document.getElementById("responseAInput").value.trim();
  const responseB = document.getElementById("responseBInput").value.trim();

  return { prompt, reference, keyFacts, modelAName, modelBName, responseA, responseB };
}

async function runSingleEvaluation(wasSwapped) {
  const payload = getFormPayload();
  if (!payload.prompt || !payload.responseA || !payload.responseB) {
    alert("Please fill in the User Prompt, Response A, and Response B before evaluating.");
    return;
  }

  const evaluateBtn = document.getElementById("evaluateBtn");
  evaluateBtn.disabled = true;
  evaluateBtn.textContent = "Evaluating...";

  try {
    const result = evaluatePairwise(payload);
    result.wasSwapped = wasSwapped;
    result.prompt = payload.prompt;

    const useGemini = document.getElementById("useGeminiToggle").checked;
    const apiKey = document.getElementById("geminiApiKey").value.trim();

    if (useGemini && apiKey) {
      try {
        const geminiJudge = await evaluateWithGemini(apiKey, payload);
        result.geminiJudge = geminiJudge;
        result.rationale.push(
          `<strong>Live Gemini Judge (${geminiJudge.winner} — ${geminiJudge.scoreA}% vs ${geminiJudge.scoreB}%):</strong> ${geminiJudge.explanation}`
        );
      } catch (err) {
        result.rationale.push(
          `<strong>Live Gemini Judge Notice:</strong> Could not reach Gemini API (${err.message}). Showing offline NLP accuracy scores.`
        );
      }
    }

    currentEvaluation = result;
    renderEvaluationResults(result);

    document.getElementById("exportCsvBtn").disabled = false;
    document.getElementById("exportJsonBtn").disabled = false;
  } finally {
    evaluateBtn.disabled = false;
    evaluateBtn.textContent = "Evaluate Responses";
  }
}

function renderEvaluationResults(result) {
  const resultsSection = document.getElementById("resultsSection");
  resultsSection.classList.remove("hidden");

  document.getElementById("verdictBadge").textContent = `MODE: ${result.mode.toUpperCase()}`;
  document.getElementById("verdictTitle").textContent = result.verdict.title;
  document.getElementById("verdictScale").textContent = result.verdict.scale;

  const biasAlert = document.getElementById("biasAlert");
  if (result.biasConsistent) {
    biasAlert.className = "bias-box bias-pass";
    biasAlert.textContent = result.wasSwapped
      ? "Position-Bias Check: Passed (Order swapped & winner remained consistent)"
      : "Position-Bias Check: Order-Invariant (Verified across A/B swap)";
  } else {
    biasAlert.className = "bias-box bias-warn";
    biasAlert.textContent = "Position-Bias Warning: Outcome sensitive to response order";
  }

  renderSingleScorecard("A", result.modelAName, result.evalA, "#38bdf8");
  renderSingleScorecard("B", result.modelBName, result.evalB, "#a78bfa");

  const rationaleBox = document.getElementById("rationaleText");
  rationaleBox.innerHTML = result.rationale.map((item) => `<p>${item}</p>`).join("");

  renderComparisonChart(result);

  resultsSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderSingleScorecard(suffix, title, evalData, barColor) {
  const isRefMode = evalData.mode === "Ground-Truth Reference";
  document.getElementById(`scorecard${suffix}Title`).textContent = title;
  document.getElementById(`composite${suffix}`).textContent = `${evalData.composite}%`;

  const recallEl = document.getElementById(`recall${suffix}`);
  recallEl.previousElementSibling.textContent = isRefMode ? "Key-Fact Recall" : "Topic Coverage";
  recallEl.textContent = `${evalData.recall}%`;

  const cosineEl = document.getElementById(`cosine${suffix}`);
  cosineEl.previousElementSibling.textContent = isRefMode ? "Cosine Similarity" : "Peer Consensus";
  cosineEl.textContent = `${evalData.cosine}%`;

  const rougeEl = document.getElementById(`rouge${suffix}`);
  rougeEl.previousElementSibling.textContent = isRefMode ? "ROUGE-L Overlap" : "Info Density";
  rougeEl.textContent = `${evalData.rougeL}%`;

  document.getElementById(`verbosity${suffix}`).textContent = `${evalData.verbosityRatio.toFixed(2)}x`;

  const flagEl = document.getElementById(`flag${suffix}`);
  if (evalData.flags.length === 0) {
    flagEl.className = "status-flag flag-ok";
    flagEl.textContent = "No Hallucination or Refusal Flags Detected";
  } else {
    flagEl.className = "status-flag flag-warn";
    flagEl.textContent = evalData.flags.join(" | ");
  }

  const rubricContainer = document.getElementById(`rubricBars${suffix}`);
  rubricContainer.innerHTML = Object.entries(evalData.rubric)
    .map(([dimension, score]) => {
      const pct = ((score / 5) * 100).toFixed(0);
      return `
        <div class="rubric-row">
          <div class="rubric-header">
            <span>${dimension}</span>
            <strong>${score.toFixed(1)} / 5.0</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width: ${pct}%; background-color: ${barColor};"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderComparisonChart(result) {
  const ctx = document.getElementById("comparisonChart").getContext("2d");
  if (comparisonChart) {
    comparisonChart.destroy();
  }

  const isRefMode = result.mode === "Ground-Truth Reference";
  const labels = isRefMode
    ? ["Composite Score", "Key-Fact Recall", "Cosine Similarity", "ROUGE-L Overlap", "Factual Accuracy", "Groundedness"]
    : ["Composite Score", "Topic Coverage", "Peer Consensus", "Info Density", "Factual Accuracy", "Groundedness"];

  const dataA = [
    result.evalA.composite,
    result.evalA.recall,
    result.evalA.cosine,
    result.evalA.rougeL,
    Math.round((result.evalA.rubric["Factual Accuracy"] / 5) * 100),
    Math.round((result.evalA.rubric["Groundedness (No Hallucination)"] / 5) * 100)
  ];

  const dataB = [
    result.evalB.composite,
    result.evalB.recall,
    result.evalB.cosine,
    result.evalB.rougeL,
    Math.round((result.evalB.rubric["Factual Accuracy"] / 5) * 100),
    Math.round((result.evalB.rubric["Groundedness (No Hallucination)"] / 5) * 100)
  ];

  comparisonChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: result.modelAName,
          data: dataA,
          backgroundColor: "rgba(56, 189, 248, 0.75)",
          borderColor: "#38bdf8",
          borderWidth: 1,
          borderRadius: 4
        },
        {
          label: result.modelBName,
          data: dataB,
          backgroundColor: "rgba(167, 139, 250, 0.75)",
          borderColor: "#a78bfa",
          borderWidth: 1,
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          ticks: { color: "#94a3b8" },
          grid: { color: "#1e293b" }
        },
        x: {
          ticks: { color: "#cbd5e1", font: { size: 11 } },
          grid: { display: false }
        }
      },
      plugins: {
        legend: {
          labels: { color: "#f1f5f9" }
        }
      }
    }
  });
}

function runAllBenchmarks() {
  const tbody = document.getElementById("batchTableBody");
  tbody.innerHTML = "";
  batchResults = [];

  BENCHMARK_TASKS.forEach((task) => {
    const res = evaluatePairwise({
      prompt: task.prompt,
      reference: task.reference,
      keyFacts: task.keyFacts,
      modelAName: task.modelAName,
      modelBName: task.modelBName,
      responseA: task.responseA,
      responseB: task.responseB
    });

    batchResults.push({
      taskId: task.id,
      category: task.category,
      title: task.title,
      ...res
    });

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${task.id}</strong></td>
      <td>${task.category}</td>
      <td style="color: #38bdf8; font-weight: 700;">${res.evalA.composite}%</td>
      <td style="color: #a78bfa; font-weight: 700;">${res.evalB.composite}%</td>
      <td><strong>${res.verdict.title}</strong></td>
      <td>${res.biasConsistent ? "Consistent" : "Order-Sensitive"}</td>
    `;
    tbody.appendChild(tr);
  });

  document.getElementById("batchSummary").textContent = `${batchResults.length} / ${BENCHMARK_TASKS.length} Completed`;
  const batchSection = document.getElementById("batchSection");
  batchSection.classList.remove("hidden");
  batchSection.scrollIntoView({ behavior: "smooth", block: "nearest" });

  document.getElementById("exportCsvBtn").disabled = false;
  document.getElementById("exportJsonBtn").disabled = false;
}

function exportResultsAsJson() {
  const exportPayload = batchResults.length > 0 ? batchResults : currentEvaluation;
  if (!exportPayload) return;

  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
  triggerDownload(blob, "ai-evaluation-report.json");
}

function exportResultsAsCsv() {
  const rows = [
    [
      "Task_ID",
      "Category",
      "Mode",
      "Model_A",
      "Composite_A(%)",
      "Recall_or_Topic_A(%)",
      "Cosine_or_Consensus_A(%)",
      "ROUGE_or_Density_A(%)",
      "Model_B",
      "Composite_B(%)",
      "Recall_or_Topic_B(%)",
      "Cosine_or_Consensus_B(%)",
      "ROUGE_or_Density_B(%)",
      "Verdict",
      "Order_Invariant"
    ]
  ];

  const items =
    batchResults.length > 0
      ? batchResults
      : currentEvaluation
        ? [{ taskId: "CUSTOM-01", category: "Interactive Evaluation", ...currentEvaluation }]
        : [];

  if (items.length === 0) return;

  items.forEach((item) => {
    rows.push([
      item.taskId,
      `"${item.category.replace(/"/g, '""')}"`,
      `"${item.mode}"`,
      `"${item.modelAName.replace(/"/g, '""')}"`,
      item.evalA.composite,
      item.evalA.recall,
      item.evalA.cosine,
      item.evalA.rougeL,
      `"${item.modelBName.replace(/"/g, '""')}"`,
      item.evalB.composite,
      item.evalB.recall,
      item.evalB.cosine,
      item.evalB.rougeL,
      `"${item.verdict.title.replace(/"/g, '""')}"`,
      item.biasConsistent ? "Yes" : "No"
    ]);
  });

  const csvContent = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, "ai-evaluation-report.csv");
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}