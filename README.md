# opencode-conclave

Version: v0.1.0

Ask a few different AI models the same question from inside [OpenCode](https://opencode.ai), and get one answer back.

```
/conclave should we move our job queue from Redis to Postgres?
```

Every model on your conclave digs into the question alone. Then a judge reads what they all said, checks the claims that matter, and writes you the short version: what to do, why, what else was considered and what to do next.

I use it for decisions that would be annoying to get wrong, and for code review. For "what's the flag to untar this again" it's a waste of everyone's time.

## Install

```sh
opencode plugin add github:andreasgpetersen/opencode-conclave
```

Then open OpenCode and pick your models:

```
/conclave-setup
```

You'll see every model you have access to: your own logins, OpenCode's free ones and the pay-per-use ones. Space adds an advisor, `j` makes a model the judge, `Tab` changes its effort, Enter saves. Each model gets a tiny test message first, so you find out about an expired key now and not halfway through your first question.

You need OpenCode 2.6.7 or newer on macOS or Linux, with `bash` and `perl`, which nearly every system already has. On Windows, use WSL.

## Using it

Ask anything. It doesn't have to be about code.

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

If you're nosy, run `/conclave-watch` (or click the bar). It puts all of them side by side so you can read along as they work. It's oddly fun to watch them disagree.

Changed your mind? Esc in the chat stops the lot. In `/conclave-watch`, Esc only closes the view.

## How it works

1. Your chat writes a brief with your question, the background and the files that matter. The advisors can't see your conversation, so this is all they get.
2. All advisors start at the same time. They can read files and look things up online, but they can't edit anything, run commands or see each other's answers.
3. The judge gets the answers labelled A, B, C, so it can't go easy on its favourite. It opens the files to check anything that's disputed or that decides the outcome.
4. The judge writes the final answer and your chat passes it on as it is, between a `Conclave` line and an `End of conclave` line. If you said something earlier that changes the picture, your chat adds a note below.

If a model fails or runs out of credit, the rest carry on and the last line of the answer tells you who was missing.

There isn't much code. The part that runs the models is [one shell script](skill/scripts/conclave.sh), and the prompts are in it too.

## Picking models

- Three advisors is plenty to start with. They run at the same time, so a fourth mostly costs tokens. You do wait for the slowest one, though.
- Mix companies. Models from the same company tend to miss the same things.
- Pick a judge you trust. It has the last word, and it can be one of your advisors too.
- Effort is set per model and starts at medium. Turn it up for the ones you want to think harder.

Your choices end up in `~/.config/opencode/conclave.conf` (or under `$XDG_CONFIG_HOME` if you set that), which is a plain text file you can edit.

## What it can read

Worth knowing before you point it at something sensitive:

- Your question and any files the advisors open go to **every company whose model you picked**. Some free models may train on what you send them.
- Advisors can read the project you're in, plus the folder your chat makes for the brief. Opening `.env` files is blocked. Searching inside them isn't, they're only told not to.
- Advisors can also open web pages. A malicious pull request could contain text that tricks one into putting what it read into a web address. So **don't review code from strangers in a folder with secrets in it**.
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

This is far from the only one. If mine doesn't fit, have a look at these:

- [@roderickoxen/opencode-council](https://github.com/RoderickOxen/opencode-council) gives the models roles, like researcher and critic, and has them debate and vote over several rounds.
- [@hxnnxs/opencode-council](https://github.com/ihxnnxs/opencode-council) works with a single model playing several roles. Good if you only have one subscription.
- [@skwid138/opencode-council](https://github.com/skwid138/opencode-council) is built for code review, with lots of settings.
- [Consilium](https://github.com/LevapVeeskela/lv24-opencode-consilium) is a command line tool that finds free models for you and also runs in CI.
- [Amicus](https://github.com/BourbonDog/amicus) is the big one, made for Claude. The models review each other's answers before a chair decides.

Mine is the plain version: no roles and no debate rounds. You pick the models from a menu, watch them work, and get an answer you can read in half a minute.

## If something's off

- **A model fails every time:** run `/conclave-setup` again. It tests every model and shows you the error. The free models have a small usage limit that every advisor and the judge draw from, so they can run out after a few questions.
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
