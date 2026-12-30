// Runs the conclave against fake sessions, so it needs no models and costs nothing.
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeEach, test } from "node:test"
import type { Sessions } from "../src/ask.ts"
import { ask, parseModel, test as testModels } from "../src/ask.ts"
import { conclave, fromTitle, type Status } from "../src/conclave.ts"
import * as config from "../src/config.ts"

type Reply = string | Error | "never" | "asks"

/** Every model answers with its reply, or "answer from <model>". */
function fake(replies: Record<string, Reply> = {}) {
  const models = new Map<string, string>()
  const prompts = new Map<string, string>()
  const forms = new Map<string, () => void>()
  const interrupted: string[] = []
  const sessions = {
    create: async (input: { id: string; model: { id: string } }) => void models.set(input.id, input.model.id),
    update: async () => {},
    prompt: async (input: { sessionID: string; text: string }) => void prompts.set(input.sessionID, input.text),
    wait: ({ sessionID }: { sessionID: string }) => {
      const reply = replies[models.get(sessionID)!]
      if (reply === "never") return new Promise<void>(() => {})
      if (reply === "asks") return new Promise<void>((resolve) => forms.set(sessionID, resolve))
      return Promise.resolve()
    },
    context: async ({ sessionID }: { sessionID: string }) => {
      const model = models.get(sessionID)!
      const reply = replies[model] ?? `answer from ${model}`
      return [
        { type: "assistant", content: [{ type: "text", text: "Let me look." }] },
        reply instanceof Error
          ? { type: "assistant", content: [], error: { type: "provider", message: reply.message } }
          : { type: "assistant", content: [{ type: "text", text: reply }] },
      ]
    },
    interrupt: async ({ sessionID }: { sessionID: string }) => void interrupted.push(models.get(sessionID)!),
    form: {
      list: async ({ sessionID }: { sessionID: string }) => (forms.has(sessionID) ? [{ id: "form" }] : []),
      cancel: async ({ sessionID }: { sessionID: string }) => forms.get(sessionID)!(),
    },
  } as unknown as Sessions
  return { sessions, models, prompts, interrupted }
}

async function run(replies: Record<string, Reply>, options: { advisors?: string[]; timeout?: number; signal?: AbortSignal } = {}) {
  const server = fake({ judge: "# Judged\n\nAdvisor B was right", ...replies })
  const seen: Status[] = []
  const result = await conclave({
    sessions: server.sessions,
    config: { judge: "x/judge", advisors: options.advisors ?? ["x/one", "x/two#medium"], timeout: options.timeout ?? 60 },
    brief: "Tabs or spaces?",
    directory: "/project",
    signal: options.signal ?? new AbortController().signal,
    progress: async (status) => void seen.push(status),
  })
  const judged = [...server.prompts].find(([id]) => id.endsWith("-judge"))?.[1] ?? ""
  return { ...server, ...result, seen, judged }
}

test("returns the judge's answer between the two lines", async () => {
  const { content } = await run({})
  assert.match(content, /^<conclave-answer>\n\n```conclave\nConclave · 2 of 2 advisors · 0m 00s\n```\n\n# Judged/)
  assert.match(content, /```conclave\nEnd of conclave\n```\n\n<\/conclave-answer>$/)
})

test("the judge gets the brief and every answer, with letters for names", async () => {
  const { judged } = await run({})
  assert.match(judged, /Tabs or spaces\?/)
  assert.match(judged, /<advisor id="B">\nanswer from two\n/)
  assert.doesNotMatch(judged, /x\/one|medium|Let me look/)
})

test("the user gets model names for letters", async () => {
  assert.match((await run({})).content, /two was right/)
  assert.match((await run({ judge: "# T\nan advisor a day" })).content, /an advisor a day/)
})

test("reports progress from start to end", async () => {
  const { seen, status } = await run({})
  assert.deepEqual([seen[0].advisors[0].state, seen[0].judge.state], ["running", "waiting"])
  assert.ok(seen.some((s) => s.judge.state === "running" && s.advisors.every((a) => a.state === "done")))
  assert.equal(status.judge.state, "done")
  assert.ok(status.finished)
})

test("carries on when an advisor fails, and says who", async () => {
  const { content, judged } = await run({ two: new Error("No credits left. Go to example.com.") })
  assert.match(content, /1 of 2 advisors/)
  assert.match(content, /\*two did not answer: No credits left\*/)
  assert.match(content, /not a second opinion/)
  assert.doesNotMatch(judged, /advisor id="B"/)
})

test("stops when nobody answers", async () => {
  const { content, judged } = await run({ one: new Error("a"), two: new Error("b") })
  assert.match(content, /^Every advisor failed/)
  assert.equal(judged, "")
})

test("hands over the answers when the judge fails", async () => {
  const { content } = await run({ judge: new Error("overloaded") })
  assert.match(content, /The judge \(judge\) failed: overloaded/)
  assert.match(content, /<advisor model="one">\nanswer from one/)
  assert.doesNotMatch(content, /<conclave-answer>/)
})

test("stops an advisor that takes too long", async () => {
  const { content, interrupted } = await run({ two: "never" }, { timeout: 0.05 })
  assert.match(content, /two did not answer: timed out/)
  assert.deepEqual(interrupted, ["two"])
})

test("cancelling stops every model and never asks the judge", async () => {
  const controller = new AbortController()
  const server = fake({ one: "never", two: "never" })
  const running = conclave({
    sessions: server.sessions,
    config: { judge: "x/judge", advisors: ["x/one", "x/two"], timeout: 60 },
    brief: "b",
    directory: "/",
    signal: controller.signal,
    progress: async () => {},
  })
  setTimeout(() => controller.abort(), 20)
  await assert.rejects(running)
  assert.deepEqual(server.interrupted.sort(), ["one", "two"])
  assert.ok(![...server.models.values()].includes("judge"))
})

test("declines questions, so the first web search does not hang", async () => {
  const { sessions } = fake({ one: "asks" })
  const question = { id: "s", title: "t", model: "x/one", directory: "/", prompt: "p", timeout: 10 }
  assert.equal(await ask(sessions, question), "asks")
})

test("setup tests each model once and reports failures", async () => {
  const { sessions, models } = fake({ two: new Error("no key") })
  assert.deepEqual(await testModels(sessions, ["x/one", "x/one", "x/two"], "/"), [{ model: "x/two", reason: "no key" }])
  assert.equal(models.size, 2)
})

test("drops chatter before the title, but not for a comment in code", () => {
  assert.equal(fromTitle("Let me check.\n# Title\ntext"), "# Title\ntext")
  assert.equal(fromTitle("Run this:\n```sh\n# comment\n```"), "Run this:\n```sh\n# comment\n```")
})

test("reads model names with slashes and effort", () => {
  assert.deepEqual(parseModel("openrouter/meta/llama#high"), { providerID: "openrouter", id: "meta/llama", variant: "high" })
  assert.deepEqual(parseModel("x/one"), { providerID: "x", id: "one" })
})

beforeEach(() => {
  process.env.CONCLAVE_CONF = join(mkdtempSync(join(tmpdir(), "conclave-test-")), "new", "conclave.conf")
})

test("saves and loads the lineup, and keeps a changed timeout", () => {
  assert.equal(config.load(), undefined)
  config.save("x/judge", ["x/one", "x/two#medium"])
  assert.deepEqual(config.load(), { judge: "x/judge", advisors: ["x/one", "x/two#medium"], timeout: 1200 })
  writeFileSync(config.file(), "timeout 60\r\n\r\njudge x/a\r\nadvisor x/b\r\nadvisor x/c")
  config.save("x/judge", ["x/one", "x/two"])
  assert.equal(config.load()?.timeout, 60)
})

test("a lineup without a judge or with one advisor does not count", () => {
  config.save("x/judge", ["x/one"])
  assert.equal(config.load(), undefined)
})
