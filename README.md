# opencode-conclave

Version: v0.1.0

Ask several models the same question in [OpenCode](https://opencode.ai). Each answers independently. A judge model checks their claims and writes a single answer.

```
/conclave should we move our job queue from Redis to Postgres?
```

## Install

Requires OpenCode 2.6.7 or newer. Tested on macOS and Linux.

```sh
opencode plugin add github:andreasgpetersen/opencode-conclave
```

Open OpenCode and run:

```
/conclave-setup
```

The menu lists models available through your logins, plus OpenCode's free and pay-per-use models. Setup sends each model a small test message.

| Key | Action |
| --- | --- |
| `Space` | Add an advisor |
| `j` | Set the judge |
| `Tab` | Change effort for this model (default: medium) |
| `Enter` | Save |

The judge can also be an advisor. Settings are saved as plain text in `~/.config/opencode/conclave.conf` (under `$XDG_CONFIG_HOME` if set).

## Usage

Ask any question, or run `/conclave` without arguments to use the current discussion.

```
/conclave is a standing desk worth it?
/conclave poke holes in the migration plan in docs/plan.md
```

### Branch reviews

```
/conclave-review
```

Run it without arguments for a PR-style review of the current branch, including uncommitted work. No pull request required.

The review starts at the common ancestor with the first available base: `origin/main`, `origin/master`, the remote's default branch, local `main` or local `master`.

If the autocomplete menu is open, press `Enter` to select the command, then `Enter` again to run it.

You can also say what to compare or focus on:

```
/conclave-review against develop
/conclave-review only the last commit
/conclave-review feature-x against release-2, focus on security
/conclave-review PR 123
```

The review starts with a verdict and groups findings into blockers (`B1`), decisions (`D1`) and optional improvements (`I1`). You can refer to them in chat: `Fix B1 and B2. Let's discuss D1.`

### Progress and cancellation

The terminal shows one segment per advisor above the prompt, with the judge last.

```
Conclave 2 of 3 advisors done · 0:41 · /conclave-watch to follow along
━━━━━━━━━━━━━━ ━━━━━━━━━━━━━━ ────────────── ──────────────
```

Run `/conclave-watch` or click the bar to watch the models side by side. `Esc` closes the watch view. Press `Esc` in the chat to stop the run.

## How it works

Your chat writes a brief with the question, relevant context and files. Advisors receive the brief and can't see your conversation.

Advisors run in parallel. They can read files and search the web. They can't edit files, run commands or see each other's answers.

The judge receives anonymous answers labelled A, B, C and checks the files for disputed claims or anything that affects the outcome. Your chat passes the answer through unchanged between `Conclave` and `End of conclave`. If earlier chat context changes the answer, your chat adds a note below.

If a model fails or runs out of credit, the others continue. The last line of the answer lists missing models.

The prompts are in [src/prompts.ts](src/prompts.ts).

## File access and privacy

Your question and any files the advisors open go to **every company whose model you picked**.

Advisors can read the current project and the folder your chat creates for the brief. Opening `.env` files is blocked. Advisors are instructed to skip `.env` files when searching, but searches inside them are still possible.

To allow access to other folders, replace the conclave entry under `plugins` in `~/.config/opencode/opencode.jsonc`:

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

## Troubleshooting

- **A model always fails:** Run `/conclave-setup` again to test each model and see the error.
- **Advisors never search the web:** OpenCode asks you to choose a search provider on first use. Advisors can't answer that prompt. Run a web search in a regular chat and pick a provider there.
- **No progress bar or menu:** Both are terminal-only. In the desktop app you can still run the conclave and choose models in chat.

## Development

```sh
git clone https://github.com/andreasgpetersen/opencode-conclave
cd opencode-conclave
npm install
npm run check
npm test
```

Tests need Node 24 or newer. They use fake models and cost nothing to run. To try a local checkout, put its full path in `plugins` in `opencode.jsonc`.

## Related projects

- [@roderickoxen/opencode-council](https://github.com/RoderickOxen/opencode-council) assigns roles to models and runs several rounds of debate and voting.
- [@hxnnxs/opencode-council](https://github.com/ihxnnxs/opencode-council) uses one model in several roles.
- [@skwid138/opencode-council](https://github.com/skwid138/opencode-council) focuses on code review.
- [Consilium](https://github.com/LevapVeeskela/lv24-opencode-consilium) finds free models from the command line and runs in CI.
- [Amicus](https://github.com/BourbonDog/amicus) runs in Claude. Models review each other's answers before a chair decides.

## License

[MIT](LICENSE)
