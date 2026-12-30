---
name: Conclave
description: Get independent advice from the strongest models the user is logged into, merged by a judge model. Works for any question: decisions, plans, writing, research or code review. Always use it when a message starts with /conclave or /conclave-review, and when the user says "conclave", "council", "counsel", "ask the council", "second opinion" or "what do the other models think", or wants to set up or change the conclave models. It is slow and uses several top models, so do not run it unasked; suggest it for hard-to-reverse decisions.
---

# Conclave

Each advisor model studies the problem on its own with read-only tools. A judge model checks and merges their answers into the final answer, and you pass it on.

## Setup

Do this when the `conclave` tool says it is not set up yet, and whenever the user wants to change the lineup. Never pick models for the user.

In the terminal, tell the user to run `/conclave-setup`, which opens a menu to pick, test and save the models, and to say when they are done. Then end your turn. When they are back, continue with what they originally asked.

If the user is not in the terminal, the command is missing, or they ask you to do it in chat, follow `setup.md` in this skill's directory.

## Run

Match the complete command first:
- **`/conclave-review` alone** is a complete request. Start the default branch review below immediately, even in an empty chat. Do not ask for a question, PR or branch name.
- **`/conclave-review <scope>`** or a request for a code review: follow Code review below with the requested scope.
- **A question** (`/conclave <anything>`): that question, on any topic.
- **No question** (`/conclave` alone): the open decision in this conversation. If there is no obvious one, ask what to send in one line. Never start a conclave on a guess.

### Code review

By default, review the current branch as if it were a pull request. Include committed, staged and unstaged changes and relevant untracked files. A clean working tree can still have commits to review. Do not look for an open PR.

Fetch remote refs first. For the default base, try `origin/main`, `origin/master`, then the remote's default branch (`origin/HEAD`, or check `git ls-remote --symref origin HEAD` if missing). Only then fall back to local `main` or `master`.

Anything the user writes after the command wins over that default. Read it as plain language, for example:
- `against develop`: another base
- `feature-x against release-2`: two named branches, without the working tree
- `only the last commit`, `only staged changes`, `only src/api`: a smaller scope
- `focus on security`: same changes, with that emphasis in the brief
- a PR number or link: that PR

Compare branches from their common ancestor so new work on the base stays out of the review:
- Current branch including staged and unstaged changes: `git diff --merge-base <base>`.
- Two named branches or a PR: `git diff <base>...<head>` or the PR's own diff.
- Staged only: `git diff --cached`. Last commit only: `git show HEAD`.

Save the diff in a unique `conclave-` folder inside OpenCode's temp folder (`opencode` in the system temp folder). List relevant untracked files only when reviewing the working tree. If nothing is in scope, say so and stop. Ask only if you cannot tell what the user means.

If files on disk differ from the reviewed version, flag this in the brief. Provide matching copies of relevant files alongside the diff, using `git show <head>:<path>` for a commit or `git show :<path>` for staged content. Tell the reviewers to rely on the saved diff and those copies, and identify any gaps. Exclude `.env` files, keys and other credentials from all review material.

Start the brief with "Code review" and the exact comparison, including any focus, path filters and whether uncommitted work is in scope. Include diff stats if available. Describe what the branch is meant to do, based on the commit messages, the diff and this conversation. Say which parts are your guess. Unless the user set a focus, ask whether the branch does that fully, whether it is ready to merge, and for bugs, security problems, breaking changes, missing tests for risky code, and needless complexity. Never post the result anywhere unless the user asks.

### Steps

1. Write the brief. Advisors cannot see this conversation, so include:
   - the question or the decision to make
   - the goal, constraints and what has been tried or ruled out
   - absolute paths to the files that matter
   - for a code review, the path to the saved diff, since advisors have no shell

   Advisors can only read the project directory and `conclave-` folders like the one for diffs. Copy anything else they need into one.

   Keep your own opinion out unless the user wants a specific plan reviewed, so you do not steer the advisors. Never include secrets or personal data, because the brief goes to several companies.
2. Say in one short sentence what you are asking the conclave, such as "Asking the conclave which repo to port first." Do not list the models.
3. Call the `conclave` tool with the brief. It returns when the judge is done, which can take several minutes. The terminal shows progress, and `/conclave-watch` shows every model working side by side.

## Report back

The judge has already checked the claims and written the final answer. Your job is to pass it on right away.

- When the tool result starts with a ` ```conclave ` block, copy the entire result verbatim as your reply. Include both blocks and all the Markdown between them. Write nothing before it.
- Do not open files, run commands, check findings or rewrite anything first. That repeats the judge's work and keeps the user waiting.
- If something said earlier in this conversation changes the outcome, add at most two sentences below the "End of conclave" block. Otherwise add nothing.

If the tool reports a failure instead, say what failed and suggest `/conclave-setup`. If only the judge failed, the tool returns the advisors' answers and says how to reply.

Do not change code based on the conclave until the user agrees, unless they already asked you to apply the result. Check each finding in the code at that point, just before you fix it.
