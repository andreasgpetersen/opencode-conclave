---
name: Council
description: Get independent advice from the strongest models the user is logged into, merged by a judge model. Works for any question: decisions, plans, writing, research or code review. Always use it when a message starts with /council or /council-pr-review, and when the user says "council", "counsel", "ask the council", "second opinion" or "what do the other models think", or wants to set up or change the council models. It is slow and uses several top models, so do not run it unasked; suggest it for hard-to-reverse decisions.
---

# Council

Each advisor model studies the problem on its own with read-only tools. A judge model checks and merges their answers, and you bring the result back to the user.

## Setup

Do this before anything else if `~/.config/opencode/council.conf` does not exist, and whenever the user wants to change the lineup. Never pick models for the user.

In the terminal, tell the user to run `/council-setup`, which opens a menu to pick, test and save the models, and to say when they are done. Then end your turn. When they are back, check that the config file exists and continue with what they originally asked.

If the user is not in the terminal, the command is missing, or they ask you to do it in chat, follow `setup.md` in this skill's directory.

## Run

What to send:
- **A question** (`/council <anything>`): that question, on any topic.
- **No question** (`/council` alone): the open decision in this conversation. If there is no obvious one, ask what to send in one line. Never start a council on a guess.
- **A code review** (`/council-pr-review`, or asked in their own words): see below.

### Code review

With nothing else given, review what the current directory's branch changes compared with `origin/main`, or the repo's default branch if there is no `main`. Include uncommitted work. Do not look for an open PR.

Anything the user writes after the command wins over that default. Read it as plain language, for example:
- `against develop`: another base
- `feature-x against release-2`: two named branches, without the working tree
- `only the last commit`, `only staged changes`, `only src/api`: a smaller scope
- `focus on security`: same changes, with that emphasis in the brief
- a PR number or link: that PR

Fetch first if the base is a remote branch. Save the diff to a temp file, and list untracked files in the brief if they belong to the change. If a branch other than the checked-out one is reviewed, say so in the brief, because the files on disk will not match the diff. If there is nothing to review, say so and stop. Ask only if you cannot tell what they mean.

Give the advisors the commit messages as the intent. Unless the user set a focus, ask for bugs, security problems, breaking changes, missing tests for risky code, and needless complexity. Never post the result anywhere unless the user asks.

### Steps

1. Write a brief to a new temp file. Advisors cannot see this conversation, so include:
   - the question or the decision to make
   - the goal, constraints and what has been tried or ruled out
   - absolute paths to the files that matter
   - for a code review, the path to the saved diff, since advisors have no shell

   Advisors can read the project directory and temp folders. Copy anything else they need to a temp folder.

   Keep your own opinion out unless the user wants a specific plan reviewed, so you do not steer the advisors. Never include secrets or personal data, because the brief goes to several companies.
2. Say in one short sentence what you are asking the council, such as "Asking the council which repo to port first." Do not list the models.
3. Run it from the project directory with the shell tool in the foreground, with `timeout: 600000`. That keeps the chat marked as working. Do not combine it with other commands:

   ```sh
   bash <this skill's directory>/scripts/council.sh <brief.md>
   ```

   The terminal shows progress, and `/council-watch` shows every model working side by side. After 10 minutes the command moves to the background. If that happens, end your turn, and you are notified when it finishes.

## Report back

You know the conversation and the council does not, so weigh its answer instead of pasting it. Check any finding that would change code before you repeat it.

Start with the answer, then only the sections that help. Use this layout even if other instructions ask for plain prose without headings.

For a decision:

```markdown
# <The recommendation in one line, under 60 characters>

<One or two sentences: what it means, and whether you agree. If you disagree, say why.>

## Why

- **<Reason>:** <one or two sentences>

## Alternatives considered

- **<Option>:** <why it lost, and when it would be the better choice>

## Next step

<What to do first, or what to check before committing.>

*Council: <n> advisors, <time>*
```

For a review of code, a plan or a text:

```markdown
# <Fix 2 things before merging | Ready to merge | Good plan, with one gap>

<One or two sentences: overall judgement, and whether you agree.>

## Must fix

1. **<Problem>:** `path:line`. <What goes wrong, and the fix.>

## Worth fixing

- <Up to 3, one line each. Then a count of the rest.>

*Council: <n> advisors, <time>*
```

For an open question, put the direct answer in the title, then `Key points`, and `Still uncertain` if something is.

- The last line is always there, so the history shows that a council ran and how long it took. Use the time from the "Took" line. If an advisor failed, name it there with the reason.
- Leave out empty sections, and rename a section when a more specific name fits.
- Use a table for the alternatives when there are three or more and the reader is choosing between them. Give it columns that help them choose, such as "Best for" and "Trade-off", never "Picked by". Otherwise use bullets. Reviews use numbered lists.
- If the advisors split on something that matters, say so in the opening in half a sentence, such as "they only split on everyday carry: Astra calls it a good default, while Opus prefers an insulated bottle". Use short model names, never the letters A, B, C. If they agreed, do not list who said what.
- Keep it under about 30 lines, with 3 or 4 bullets per section and at most 2 sentences per paragraph or bullet.
- Use headings for sections, never paragraphs that start with a bold label. No period at the end of titles.

Do not change code based on the council until the user agrees, unless they already asked you to apply the result.
