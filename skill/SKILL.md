---
name: Conclave
description: Get independent advice from the strongest models the user is logged into, merged by a judge model. Works for any question: decisions, plans, writing, research or code review. Always use it when a message starts with /conclave or /conclave-pr-review, and when the user says "conclave", "council", "counsel", "ask the council", "second opinion" or "what do the other models think", or wants to set up or change the conclave models. It is slow and uses several top models, so do not run it unasked; suggest it for hard-to-reverse decisions.
---

# Conclave

Each advisor model studies the problem on its own with read-only tools. A judge model checks and merges their answers into the final answer, and you pass it on.

## Setup

Do this when the script says the conclave is not set up yet, and whenever the user wants to change the lineup. Never pick models for the user.

In the terminal, tell the user to run `/conclave-setup`, which opens a menu to pick, test and save the models, and to say when they are done. Then end your turn. When they are back, continue with what they originally asked.

If the user is not in the terminal, the command is missing, or they ask you to do it in chat, follow `setup.md` in this skill's directory.

## Run

What to send:
- **A question** (`/conclave <anything>`): that question, on any topic.
- **No question** (`/conclave` alone): the open decision in this conversation. If there is no obvious one, ask what to send in one line. Never start a conclave on a guess.
- **A code review** (`/conclave-pr-review`, or asked in their own words): see below.

### Code review

With nothing else given, review what the current directory's branch changes compared with `origin/main`, or the repo's default branch if there is no `main`. Include uncommitted work. Do not look for an open PR.

Anything the user writes after the command wins over that default. Read it as plain language, for example:
- `against develop`: another base
- `feature-x against release-2`: two named branches, without the working tree
- `only the last commit`, `only staged changes`, `only src/api`: a smaller scope
- `focus on security`: same changes, with that emphasis in the brief
- a PR number or link: that PR

Fetch first if the base is a remote branch. Save the diff next to the brief, leaving out `.env` files, keys and other credentials, and list untracked files in the brief if they belong to the change. If a branch other than the checked-out one is reviewed, say so in the brief, because the files on disk will not match the diff. If there is nothing to review, say so and stop. Ask only if you cannot tell what they mean.

Give the advisors the commit messages as the intent. Unless the user set a focus, ask for bugs, security problems, breaking changes, missing tests for risky code, and needless complexity. Never post the result anywhere unless the user asks.

### Steps

1. Make a folder for the brief. This also checks that the conclave is set up:

   ```sh
   bash <this skill's directory>/scripts/conclave.sh --new
   ```
2. Write `brief.md` in that folder. Advisors cannot see this conversation, so include:
   - the question or the decision to make
   - the goal, constraints and what has been tried or ruled out
   - absolute paths to the files that matter
   - for a code review, the path to the saved diff, since advisors have no shell

   Advisors can only read the project directory and this folder. Copy anything else they need into it.

   Keep your own opinion out unless the user wants a specific plan reviewed, so you do not steer the advisors. Never include secrets or personal data, because the brief goes to several companies.
3. Say in one short sentence what you are asking the conclave, such as "Asking the conclave which repo to port first." Do not list the models.
4. Run it from the project directory with the shell tool in the foreground, with `timeout: 600000`. That keeps the chat marked as working. Do not combine it with other commands:

   ```sh
   bash <this skill's directory>/scripts/conclave.sh <brief.md>
   ```

   The terminal shows progress, and `/conclave-watch` shows every model working side by side. After 10 minutes the command moves to the background. If that happens, end your turn, and you are notified when it finishes.

## Report back

The judge has already checked the claims and written the final answer. Your job is to pass it on right away.

- Reply with everything between `<conclave-answer>` and `</conclave-answer>` exactly as it is, including the two ` ```conclave ` blocks, which the terminal draws as lines, and without the tags. Write nothing before it.
- Do not open files, run commands, check findings or rewrite anything first. That repeats the judge's work and keeps the user waiting.
- If something said earlier in this conversation changes the outcome, add at most two sentences below the "End of conclave" block. Otherwise add nothing.

If the script reports a failure instead, say what failed and suggest `/conclave-setup`. If the advisors answered but the judge failed, read their answers from the "Full answers" folder and summarise them yourself.

Do not change code based on the conclave until the user agrees, unless they already asked you to apply the result. Check each finding in the code at that point, just before you fix it.
