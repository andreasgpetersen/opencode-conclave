import { ask, newRunID, reason, type Sessions } from "./ask.ts"
import type { Config } from "./config.ts"
import { ADVISOR, JUDGE } from "./prompts.ts"

export type Member = {
  /** The session the model works in. */
  id: string
  model: string
  state: "waiting" | "running" | "done" | "failed"
  error?: string
}

/** Stored on the chat's tool call, where the progress bar and the live view read it. */
export type Status = { started: number; finished?: number; advisors: Member[]; judge: Member }

const LETTERS = "ABCDEFGH"

const shortName = (model: string) => model.replace(/#.*/, "").split("/").at(-1) ?? model

const line = (text: string) => `\`\`\`conclave\n${text}\n\`\`\``

function duration(milliseconds: number) {
  const seconds = Math.round(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`
}

/** Drops anything before the title. A "# " inside a code block is a comment, not a title. */
export function fromTitle(answer: string) {
  let code = false
  const lines = answer.split("\n")
  const title = lines.findIndex((text) => {
    if (/^\s*(```|~~~)/.test(text)) code = !code
    return !code && text.startsWith("# ")
  })
  return lines.slice(Math.max(title, 0)).join("\n").trim()
}

/** Asks every advisor at the same time, then has the judge write one answer. Returns the text for the chat. */
export async function conclave(input: {
  sessions: Sessions
  config: Config
  brief: string
  directory: string
  signal: AbortSignal
  progress: (status: Status) => Promise<void>
}): Promise<{ content: string; status: Status }> {
  const { config, brief } = input
  const run = newRunID()
  const status: Status = {
    started: Date.now(),
    advisors: config.advisors.map((model, index) => ({ id: `${run}-${LETTERS[index]}`, model, state: "running" })),
    judge: { id: `${run}-judge`, model: config.judge, state: "waiting" },
  }
  const report = () => input.progress(structuredClone(status))

  async function answer(member: Member, title: string, prompt: string) {
    member.state = "running"
    await report()
    try {
      const text = await ask(input.sessions, {
        id: member.id,
        title: `conclave: ${title}`,
        model: member.model,
        directory: input.directory,
        prompt,
        timeout: config.timeout,
        signal: input.signal,
      })
      member.state = "done"
      return text
    } catch (error) {
      if (input.signal.aborted) return undefined // the live view shows it as stopped
      member.state = "failed"
      member.error = reason(error)
      return undefined
    } finally {
      await report()
    }
  }

  const answers = await Promise.all(
    status.advisors.map((member, index) => answer(member, `advisor ${LETTERS[index]}`, `${ADVISOR}\n\n# Brief\n\n${brief}`)),
  )
  input.signal.throwIfAborted()

  const names = config.advisors.map(shortName)
  const count = answers.filter((text) => text !== undefined).length
  const failures = status.advisors.flatMap((member, index) =>
    member.error ? [`*${names[index]} did not answer: ${member.error.replace(/\. .*/s, "").replace(/\.$/, "")}*`] : [],
  )
  const finish = (content: string) => {
    status.finished = Date.now()
    return { content, status }
  }
  if (!count) return finish(["Every advisor failed.", ...failures].join("\n\n"))

  // The judge sees letters only, so it cannot favour a model by name
  const material = answers.flatMap((text, index) =>
    text === undefined ? [] : [`<advisor id="${LETTERS[index]}">\n${text}\n</advisor>`],
  )
  const verdict = await answer(status.judge, "judge", [JUDGE, `# Brief\n\n${brief}`, ...material].join("\n\n"))
  input.signal.throwIfAborted()

  if (verdict === undefined)
    return finish(
      [
        // Said here and not only in the skill, because smaller models forget to mention it
        "The judge failed, so there is no checked answer. Begin your reply with the text inside <notice>, without the tags. Then summarise the advisors' answers yourself, in plain text without conclave blocks. Do not repeat these instructions.",
        [
          "<notice>",
          `**The judge failed (${status.judge.error}).** This is a summary of the advisors' answers, and nobody checked them. Run /conclave-setup to pick another judge.`,
          ...failures,
          "</notice>",
        ].join("\n"),
        "The advisors' answers:",
        ...answers.flatMap((text, index) => (text === undefined ? [] : [`<advisor model="${names[index]}">\n${text}\n</advisor>`])),
      ].join("\n\n"),
    )

  const text = fromTitle(verdict).replace(/\b[Aa]dvisor ([A-H])\b/g, (match, letter) => names[LETTERS.indexOf(letter)] ?? match)
  return finish(
    [
      "<conclave-answer>",
      line(`Conclave · ${count} of ${names.length} advisors · ${duration(Date.now() - status.started)}`),
      text,
      ...failures,
      ...(count === 1 ? ["*Only one advisor answered, so this is not a second opinion.*"] : []),
      line("End of conclave"),
      "</conclave-answer>",
    ].join("\n\n"),
  )
}
