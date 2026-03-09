// ai-review.js — DeepSeek-powered GitHub PR reviewer
// Runs inside GitHub Actions. Posts "APPROVE" or "REQUEST_CHANGES" via a bot account.

const https = require("https");

// ── Config from env ─────────────────────────────────────────────────────────
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
const BOT_GITHUB_TOKEN = process.env.BOT_GITHUB_TOKEN;
const PR_NUMBER        = process.env.PR_NUMBER;
const REPO_OWNER       = process.env.REPO_OWNER;
const REPO_NAME        = process.env.REPO_NAME;

if (!DEEPSEEK_API_KEY || !BOT_GITHUB_TOKEN || !PR_NUMBER || !REPO_OWNER || !REPO_NAME) {
  console.error("Missing required env vars.");
  process.exit(1);
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function request(options, body = null) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on("error", reject);
    if (body) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

async function githubGet(path) {
  const res = await request({
    hostname: "api.github.com",
    path,
    method: "GET",
    headers: {
      Authorization: `Bearer ${BOT_GITHUB_TOKEN}`,
      Accept: "application/vnd.github.v3.diff",
      "User-Agent": "ai-code-reviewer-bot",
    },
  });
  if (res.status !== 200) throw new Error(`GitHub GET ${path} → ${res.status}`);
  return res.body;
}

async function githubGetJson(path) {
  const res = await request({
    hostname: "api.github.com",
    path,
    method: "GET",
    headers: {
      Authorization: `Bearer ${BOT_GITHUB_TOKEN}`,
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "ai-code-reviewer-bot",
    },
  });
  if (res.status !== 200) throw new Error(`GitHub GET ${path} → ${res.status}`);
  return res.body;
}

async function postReview(event, body) {
  const payload = JSON.stringify({ body, event });
  const res = await request(
    {
      hostname: "api.github.com",
      path: `/repos/${REPO_OWNER}/${REPO_NAME}/pulls/${PR_NUMBER}/reviews`,
      method: "POST",
      headers: {
        Authorization: `Bearer ${BOT_GITHUB_TOKEN}`,
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "ai-code-reviewer-bot",
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
    },
    payload
  );
  return res;
}

async function callDeepSeek(diff, prTitle, prDescription) {
  const systemPrompt = `You are a senior software engineer performing a pull request code review.
Analyse the git diff provided and respond with a JSON object (no markdown fences) in this exact schema:

{
  "verdict": "APPROVE" | "REQUEST_CHANGES",
  "summary": "<2-3 sentence overall assessment>",
  "issues": [
    { "severity": "critical|major|minor", "file": "<filename>", "description": "<what is wrong and why>" }
  ],
  "positives": ["<strength 1>", "<strength 2>"],
  "suggestion": "<one concrete top improvement if REQUEST_CHANGES, else empty string>"
}

Rules:
- verdict is APPROVE only if the code is safe to merge as-is (no critical/major issues).
- issues array may be empty for APPROVE.
- Keep all strings concise (≤ 2 sentences).
- Never output anything outside the JSON object.`;

  const userMessage = `PR Title: ${prTitle}\nDescription: ${prDescription || "No description provided."}\n\nDiff:\n${diff}`;

  const payload = JSON.stringify({
    model: "deepseek-chat",
    max_tokens: 1024,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user",   content: userMessage },
    ],
  });

  const res = await request(
    {
      hostname: "api.deepseek.com",
      path: "/chat/completions",
      method: "POST",
      headers: {
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
    },
    payload
  );

  if (res.status !== 200) {
    throw new Error(`DeepSeek API error ${res.status}: ${JSON.stringify(res.body)}`);
  }

  let raw = res.body.choices?.[0]?.message?.content ?? "";
  // Strip accidental fences
  raw = raw.trim().replace(/^```[a-z]*\n?/, "").replace(/\n?```$/, "").trim();
  return JSON.parse(raw);
}

function buildReviewBody(review) {
  const icon = review.verdict === "APPROVE" ? "✅" : "🔄";
  const lines = [
    `## ${icon} AI Code Review`,
    "",
    `**Verdict:** \`${review.verdict}\``,
    "",
    `### Summary`,
    review.summary,
  ];

  if (review.issues?.length) {
    lines.push("", "### Issues Found");
    for (const issue of review.issues) {
      const emoji = issue.severity === "critical" ? "🔴" : issue.severity === "major" ? "🟠" : "🟡";
      lines.push(`- ${emoji} **[${issue.severity.toUpperCase()}]** \`${issue.file}\`: ${issue.description}`);
    }
  }

  if (review.positives?.length) {
    lines.push("", "### Positives");
    for (const p of review.positives) lines.push(`- ✅ ${p}`);
  }

  if (review.verdict === "REQUEST_CHANGES" && review.suggestion) {
    lines.push("", "### Top Suggestion");
    lines.push(`> ${review.suggestion}`);
  }

  lines.push("", "---", "*This review was generated by an AI agent using DeepSeek. A human reviewer should also check critical changes.*");
  return lines.join("\n");
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log(`Reviewing PR #${PR_NUMBER} in ${REPO_OWNER}/${REPO_NAME}…`);

  // 1. Fetch PR metadata
  const pr = await githubGetJson(
    `/repos/${REPO_OWNER}/${REPO_NAME}/pulls/${PR_NUMBER}`
  );
  const prTitle = pr.title ?? "";
  const prDescription = pr.body ?? "";

  // 2. Fetch the diff (limit to 8000 chars to stay within token limits)
  const diff = await githubGet(
    `/repos/${REPO_OWNER}/${REPO_NAME}/pulls/${PR_NUMBER}`
  );
  const truncatedDiff =
    typeof diff === "string" && diff.length > 8000
      ? diff.slice(0, 8000) + "\n\n[...diff truncated for length...]"
      : String(diff);

  console.log(`Diff size: ${truncatedDiff.length} chars`);

  // 3. Call DeepSeek
  console.log("Calling DeepSeek…");
  const review = await callDeepSeek(truncatedDiff, prTitle, prDescription);
  console.log("Verdict:", review.verdict);

  // 4. Post review (APPROVE or REQUEST_CHANGES — never DISMISS or merge)
  const reviewBody = buildReviewBody(review);
  const event = review.verdict === "APPROVE" ? "APPROVE" : "REQUEST_CHANGES";

  const result = await postReview(event, reviewBody);
  if (result.status === 200 || result.status === 201) {
    console.log(`Review posted successfully: ${event}`);
  } else {
    console.error("Failed to post review:", result.status, JSON.stringify(result.body));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal error:", err.message);
  process.exit(1);
});
