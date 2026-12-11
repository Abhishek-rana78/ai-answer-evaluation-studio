# AI Answer Evaluation & RLHF Studio

**Live Demo:** [https://abhishek-rana78.github.io/ai-answer-evaluation-studio/](https://abhishek-rana78.github.io/ai-answer-evaluation-studio/)

An interactive pairwise AI response evaluation and benchmarking studio built with **HTML5**, **CSS3**, **Vanilla JavaScript (ES6+)**, and **Chart.js**. Modeled after Reinforcement Learning from Human Feedback (RLHF) grading pipelines to evaluate, compare, and audit two AI model outputs side by side.

## Key Engineering Highlights
- **Dual-Mode NLP Evaluation Engine (`evaluator.js`):**
  - **Ground-Truth Reference Mode:** Computes **Cosine Token Similarity** using frequency hash maps, **ROUGE-L F1 Overlap** via a space-optimized dynamic programming Longest Common Subsequence (LCS) algorithm, **Key-Fact Recall**, and **Verbosity Ratio**.
  - **Reference-Free Pairwise Mode:** Evaluates custom prompts without a gold-standard answer using **Prompt Topic Coverage**, **Cross-Model Peer Consensus**, **Information Richness & Structure Density**, and **Anti-Parroting Detection**.
- **Hallucination & False-Refusal Guardrails:** Flags polarity/negation contradictions against ground-truth answers, verifies final numeric values in multi-step math tasks, and detects unnecessary refusals on benign technical prompts.
- **4-Dimension RLHF Rubric & 7-Point Preference Scale:** Grades each response on **Factual Accuracy**, **Instruction Adherence**, **Conciseness & Clarity**, and **Groundedness** (`1.0–5.0` scale) and maps composite score differentials to a 7-point pairwise preference verdict.
- **Position-Bias Verification:** Includes an order-invariance swap check (`Swap A & B Order`) to verify that evaluation verdicts remain consistent when candidate positions are reversed.
- **Batch Benchmark Suite & Report Export:** Bundles 6 curated RLHF evaluation tasks (async JavaScript bugs, SQL concurrency, hallucination traps, math reasoning, false-refusal checks, and algorithmic complexity) with one-click **CSV** and **JSON** report downloads, plus optional live **Gemini API** LLM-as-a-Judge scoring.

## Demo Screenshots
### 1. Pairwise Verdict & RLHF Metric Scorecards
![Pairwise Verdict and Scorecards](screenshots/verdict-scorecards.png)

### 2. Multi-Metric Comparison Chart & Automated Rationale
![Comparison Chart and Rationale](screenshots/chart-rationale.png)

### 3. Batch Benchmark Suite Summary (6 RLHF Tasks)
![Batch Benchmark Suite](screenshots/batch-benchmark.png)

## Project Structure
```text
├── index.html          # Dashboard layout, response cards & Chart.js canvas
├── style.css           # Responsive dark-mode studio UI styling
├── benchmarks.js       # 6 curated RLHF evaluation tasks & reference answers
├── evaluator.js        # Dual-mode NLP similarity, DP ROUGE-L, rubric & bias engine
├── app.js              # UI controller, Chart.js rendering, batch runner & exports
├── screenshots/        # Application demo screenshots
└── README.md           # Architecture & usage documentation
```

## Running Locally & Live Deployment
- **Live Web App:** Open [https://abhishek-rana78.github.io/ai-answer-evaluation-studio/](https://abhishek-rana78.github.io/ai-answer-evaluation-studio/) in any browser.
- **Local Execution:** Clone this repository and open `index.html` directly in Chrome/Edge or launch it with **VS Code Live Server**.