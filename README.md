# opencode-conclave

Version: v0.1.0

Ask a few different AI models the same question from inside [OpenCode](https://opencode.ai), and get one answer back.

```
/conclave should we move our job queue from Redis to Postgres?
```

Each model answers on its own. A judge model then compares the answers, checks the important claims and writes one short answer.

## Install

```sh
opencode plugin add github:andreasgpetersen/opencode-conclave
```

Then open OpenCode and pick your models:

```
/conclave-setup
```

You'll see every model you have access to: your own logins, OpenCode's free ones and the pay-per-use ones. Space adds an advisor, `j` makes a model the judge, `Tab` changes its effort, Enter saves. Each model gets a tiny test message first.

You need OpenCode 2.6.7 or newer on macOS or Linux, with `bash` and `perl`, which nearly every system already has. On Windows, use WSL.

## Using it

The question can be about anything, not only code.

```
/conclave is a standing desk worth it?
/conclave poke holes in the migration plan in docs/plan.md
```

Type `/conclave` with nothing after it and it takes whatever you were just deciding in the chat.

There's a separate command for reviewing a branch:

```
/conclave-pr-review
```

That compares your branch with `origin/main`, uncommitted changes included. If you want something else, just say so:

```
/conclave-pr-review against develop
/conclave-pr-review only the last commit
/conclave-pr-review feature-x against release-2, focus on security
```

This is part of a real one, from a small test branch with bugs planted in it:

> **Fix 3 things before merging**
>
> 1. **SQL injection in `find_user`:** `stats.py:9`. `name` is pasted straight into the query, so crafted input can change it, and a name like `O'Brien` causes a syntax error.
> 2. **`average([])` now crashes:** `stats.py:5`. The branch removes the empty check, so it raises `ZeroDivisionError` instead of returning 0.
> 3. **Wrong page number in `last_page`:** `stats.py:13`. With pages starting at 1, 11 rows at size 10 gives page 1 instead of 2.

## While you wait

A progress bar sits above the prompt, with one piece per advisor and the last one for the judge:

```
Conclave 2 of 3 advisors done · 0:41 · /conclave-watch to follow along
━━━━━━━━━━━━━━ ━━━━━━━━━━━━━━ ────────────── ──────────────
```

Run `/conclave-watch` or click the bar to see all models side by side as they work.

Esc in the chat stops everything. In `/conclave-watch`, Esc only closes the view.

## How it works

1. Your chat writes a brief with your question, the background and the files that matter. The advisors can't see your conversation, so this is all they get.
2. All advisors start at the same time. They can read files and look things up online, but they can't edit anything, run commands or see each other's answers.
3. The judge gets the answers labelled A, B, C, without model names. It opens the files to check anything that's disputed or that decides the outcome.
4. The judge writes the final answer and your chat passes it on as it is, between a `Conclave` line and an `End of conclave` line. If you said something earlier that changes the picture, your chat adds a note below.

If a model fails or runs out of credit, the rest carry on and the last line of the answer tells you who was missing.

The models are run by [one shell script](skill/scripts/conclave.sh), which also contains the prompts.

## Picking models

- Three advisors is plenty to start with. They run at the same time, so a fourth mostly costs tokens. You do wait for the slowest one, though.
- Mix companies. Models from the same company tend to miss the same things.
- Pick a judge you trust. It has the last word, and it can be one of your advisors too.
- Effort is set per model and starts at medium. Turn it up for the ones you want to think harder.

Your choices end up in `~/.config/opencode/conclave.conf` (or under `$XDG_CONFIG_HOME` if you set that), which is a plain text file you can edit.

## What it can read

- Your question and any files the advisors open go to **every company whose model you picked**.
- Advisors can read the project you're in, plus the folder your chat makes for the brief. Opening `.env` files is blocked. Searching inside them isn't, they're only told not to.
- To let them read other folders too, find the conclave line under `plugins` in `~/.config/opencode/opencode.jsonc` and replace it with this:

```jsonc
{
  "plugins": [
    {
      "package": "github:andreasgpetersen/opencode-conclave",
      "options": { "folders": ["~/code"] }
    }
  ]
}
```

## Other councils

Similar tools:

- [@roderickoxen/opencode-council](https://github.com/RoderickOxen/opencode-council) gives the models roles, like researcher and critic, and has them debate and vote over several rounds.
- [@hxnnxs/opencode-council](https://github.com/ihxnnxs/opencode-council) works with a single model playing several roles. Good if you only have one subscription.
- [@skwid138/opencode-council](https://github.com/skwid138/opencode-council) is built for code review, with lots of settings.
- [Consilium](https://github.com/LevapVeeskela/lv24-opencode-consilium) is a command line tool that finds free models for you and also runs in CI.
- [Amicus](https://github.com/BourbonDog/amicus) is made for Claude and has the most features. The models review each other's answers before a chair decides.

## If something's off

- **A model fails every time:** run `/conclave-setup` again. It tests every model and shows you the error.
- **Advisors never search the web:** OpenCode asks which search provider to use the first time, and advisors can't answer that. Ask a normal chat to search for something once and pick a provider there.
- **No progress bar or menu:** those only exist in the terminal. In the desktop app you can still ask the conclave, and it'll help you choose models in the chat.
- **It takes longer than 10 minutes:** it moves to the background, and the answer shows up when it's done.

## Working on it

```sh
git clone https://github.com/andreasgpetersen/opencode-conclave
cd opencode-conclave
npm install
npm run check
npm test
```

The tests use a fake `opencode`, so they're free to run. To try your own copy, put its full path in `plugins` in `opencode.jsonc`.

Bug reports and pull requests are welcome.

## License

[MIT](LICENSE)
