## Link to code : https://github.com/mehmoodulhaq/Ai-code-review-agent/blob/main/README.md

# AI Code Reviewer Agent

> **Challenge submission — Smart Code Reviewer (Challenge 1)**
> See the [Submission section](#submission) at the bottom for the required summary, public link, and dataset info.

A GitHub Actions CI bot that uses **DeepSeek-V3** to review pull requests automatically — appearing as a named human approver — and either **approves** or **requests changes**. It never merges.

## How it works

```
PR opened / updated
       ↓
GitHub Actions triggers
       ↓
Fetch PR diff via GitHub API
       ↓
Send diff → DeepSeek-V3
       ↓
Parse verdict (APPROVE / REQUEST_CHANGES)
       ↓
Post review as bot account (appears as human reviewer)
```

---

## Setup (one-time, ~10 minutes)

### 1. Create a bot GitHub account
- Sign up at github.com with a dedicated email (e.g. `ai-reviewer@yourcompany.com`)
- This account will be the "human approver"

### 2. Generate a Personal Access Token for the bot
- Log into the bot account
- Settings → Developer settings → Personal access tokens → Fine-grained tokens
- Required permissions on your target repo:
  - **Pull requests**: Read and Write  ← needed to post reviews
  - **Contents**: Read                 ← needed to fetch diff
- Copy the token

### 3. Add secrets to your target repo
Go to: **Repo → Settings → Secrets and variables → Actions → New repository secret**

| Secret name         | Value                          |
|---------------------|--------------------------------|
| `BOT_GITHUB_TOKEN`  | PAT from the bot account above |
| `DEEPSEEK_API_KEY`  | Your DeepSeek API key          |

### 4. Add the bot as a collaborator
Repo → Settings → Collaborators → Add `your-bot-github-username`
(The bot needs collaborator access to post reviews)

### 5. Copy files to your repo
```
your-repo/
├── .github/
│   └── workflows/
│       └── ai-code-review.yml   ← copy this
└── scripts/
    └── ai-review.js             ← copy this
```

### 6. Update the workflow
In `ai-code-review.yml`, replace:
```yaml
if: github.event.pull_request.user.login != 'your-bot-github-username'
```
with the actual bot account username.

### 7. (Optional) Enable branch protection
Repo → Settings → Branches → Add rule for `main`:
- ✅ Require a pull request before merging
- ✅ Require approvals: 1
- Add the bot account as a required reviewer

This means the bot's `APPROVE` actually gates the merge — but the bot itself can never push the merge button.

---

## What the bot posts

**On APPROVE:**
```
✅ AI Code Review
Verdict: APPROVE
Summary: The changes are clean and well-structured...
Positives:
  ✅ Good use of early returns
  ✅ Consistent naming
```

**On REQUEST_CHANGES:**
```
🔄 AI Code Review
Verdict: REQUEST_CHANGES
Issues Found:
  🔴 [CRITICAL] auth.js: Raw SQL query is vulnerable to injection
  🟠 [MAJOR] utils.js: No error handling on async call
Top Suggestion: Parameterise the SQL query using prepared statements.
```

---

## Notes
- The bot uses `deepseek-chat` (DeepSeek-V3) — fast and cheap
- Diffs > 8000 chars are truncated to stay within token limits
- The bot will never call the merge API — it only calls `POST /pulls/{n}/reviews`

---

## Submission

### Challenge attempted
**Challenge 1 — Smart Code Reviewer**
> Create an AI assistant that reviews code for readability, structure, and maintainability before human review.

---

### Public link
This prototype lives in the `ai-reviewer-agent/` folder of the project repository.
To deploy it to your own repo, copy two files:
- `.github/workflows/ai-code-review.yml`
- `scripts/ai-review.js`

No additional dependencies or build step required — runs on plain Node.js inside GitHub Actions.

---

### Public dataset
No external dataset is required. The input data is the **live git diff** of each pull request, fetched in real-time from the GitHub API. This is self-generated, repo-specific data — no third-party dataset is needed.

---

### 100-word summary

> This prototype is a GitHub Actions CI bot that acts as an AI code reviewer using the DeepSeek-V3 API. When a pull request is opened or updated, the workflow fetches the PR diff via the GitHub REST API, sends it to DeepSeek with a structured system prompt, and receives a JSON verdict — either `APPROVE` or `REQUEST_CHANGES` — along with categorised issues (critical, major, minor), positive highlights, and a top suggestion. The bot posts this review through a dedicated GitHub bot account, making it appear as a human approver. It enforces review quality before merge without ever triggering the merge itself. Built with zero npm dependencies using Node.js built-ins.

---

### Tools used
| Tool | Purpose |
|---|---|
| DeepSeek API (`deepseek-chat`) | AI model for code analysis |
| GitHub Actions | CI trigger and runtime |
| GitHub REST API | Fetch PR diff, post review |
| Node.js (built-ins only) | Script runtime — no dependencies |

---

### Three improvements it recommends + one positive note
The bot's output always includes:
1. **Critical/major issues** — bugs, security flaws, missing error handling
2. **Minor issues** — style, naming, code smells
3. **A top concrete suggestion** — one actionable fix for the most important problem
4. **Positives** — at least one genuine strength of the submitted code

This maps directly to the challenge requirement: *three improvements plus one positive note*.
