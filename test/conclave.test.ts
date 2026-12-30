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
import { setup } from "../src/setup.ts"
import plugin from "../src/server.ts"

type Reply = string | Error | "never" | "asks" | "breaks" | "missing"

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

test("Conclave commands keep their chat text and attach the skill exactly once", async () => {
  type Prompt = { text: string; skills?: { id: string }[] }
  type Command = { name: string; execute(input: { prompt: Prompt; sessionID: string; delivery: string }): Promise<void> }
  const commands = new Map<string, Command>()
  const submitted: Prompt[] = []
  let admit!: (event: { prompt: Prompt }) => void
  const unused = { transform() {} }
  await plugin.setup({
    options: {},
    agent: unused,
    tool: unused,
    skill: unused,
    command: {
      transform(register: (editor: { add(command: Command): void }) => void) {
        register({ add: (command) => commands.set(command.name, command) })
      },
    },
    session: {
      prompt(prompt: Prompt) {
        admit({ prompt })
        submitted.push(prompt)
      },
      hook(name: string, handler: typeof admit) {
        assert.equal(name, "prompt")
        admit = handler
      },
    },
  } as unknown as Parameters<typeof plugin.setup>[0])
  for (const [name, text] of [
    ["conclave-review", ""],
    ["conclave-review", "only staged changes"],
    ["conclave", ""],
    ["conclave", "Which plan?"],
  ]) {
    const input = { sessionID: "test", delivery: "steer" }
    await commands.get(name)!.execute({ ...input, prompt: { text } })
    assert.deepEqual(submitted.shift(), {
      ...input,
      text: text ? `/${name} ${text}` : `/${name}`,
      skills: [{ id: "conclave" }],
    })
  }

  const prompt = { text: "/conclave-review ", skills: [{ id: "other" }] }
  admit({ prompt })
  admit({ prompt })
  assert.deepEqual(prompt, { text: "/conclave-review ", skills: [{ id: "other" }, { id: "conclave" }] })
  for (const text of ["/conclave-setup", "/conclave-watch", "/conclave-reviewer", "Explain /conclave-review"]) {
    const other = { text }
    admit({ prompt: other })
    assert.deepEqual(other, { text })
  }
})

/** Every model answers with its reply, or "answer from <model>". */
function fake(replies: Record<string, Reply> = {}, delays: { create?: number; prompt?: number } = {}) {
  const calls: string[] = []
  const models = new Map<string, string>()
  const prompts = new Map<string, string>()
  const forms = new Map<string, () => void>()
  const interrupted: string[] = []
  const sessions = {
    create: async (input: { id: string; model: { id: string } }) => {
      await sleep(delays.create)
      models.set(input.id, input.model.id)
      calls.push("create")
    },
    update: async () => {},
    prompt: async (input: { sessionID: string; text: string }) => {
      await sleep(delays.prompt)
      prompts.set(input.sessionID, input.text)
      calls.push("prompt")
    },
    wait: ({ sessionID }: { sessionID: string }) => {
      const reply = replies[models.get(sessionID)!]
      if (reply === "breaks") return Promise.reject(new Error("connection lost"))
      if (reply === "never") return new Promise<void>(() => {})
      if (reply === "asks") return new Promise<void>((resolve) => forms.set(sessionID, resolve))
      return Promise.resolve()
    },
    context: async ({ sessionID }: { sessionID: string }) => {
      const model = models.get(sessionID)!
      const reply = replies[model] ?? `answer from ${model}`
      if (reply === "missing")
        return [{ type: "user" }, { type: "idle", outcome: "failed", error: { type: "x", message: `Model unavailable: ${model}` } }]
      return [
        { type: "assistant", content: [{ type: "text", text: "Let me look." }] },
        reply instanceof Error
          ? { type: "assistant", content: [], error: { type: reply.cause ?? "provider", message: reply.message } }
          : { type: "assistant", content: [{ type: "text", text: reply }] },
        { type: "idle", outcome: reply instanceof Error ? "failed" : "succeeded" },
      ]
    },
    interrupt: async ({ sessionID }: { sessionID: string }) => {
      interrupted.push(models.get(sessionID)!)
      calls.push("interrupt")
    },
    form: {
      list: async ({ sessionID }: { sessionID: string }) => (forms.has(sessionID) ? [{ id: "form" }] : []),
      cancel: async ({ sessionID }: { sessionID: string }) => forms.get(sessionID)!(),
    },
  } as unknown as Sessions
  return { sessions, models, prompts, interrupted, calls }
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
  assert.match(content, /^```conclave\nConclave · 2 of 2 advisors · 0m 00s\n```\n\n# Judged/)
  assert.match(content, /```conclave\nEnd of conclave\n```$/)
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
  assert.match(content, /<notice>\n\*\*The judge failed \(overloaded\)/)
  assert.match(content, /<advisor model="one">\nanswer from one/)
  assert.doesNotMatch(content, /```conclave/)
})

test("says why when a model does not exist", async () => {
  assert.match((await run({ judge: "missing" })).content, /The judge failed \(Model unavailable: judge\)/)
  assert.match((await run({ two: "missing" })).content, /\*two did not answer: Model unavailable: two\*/)
})

test("stops an advisor that takes too long", async () => {
  const { content, interrupted } = await run({ two: "never" }, { timeout: 0.05 })
  assert.match(content, /two did not answer: timed out/)
  assert.deepEqual(interrupted, ["two"])
})

test("cancelling stops every model and never asks the judge", async () => {
  const controller = new AbortController()
  let last: Status | undefined
  const server = fake({ one: "never", two: "never" })
  const running = conclave({
    sessions: server.sessions,
    config: { judge: "x/judge", advisors: ["x/one", "x/two"], timeout: 60 },
    brief: "b",
    directory: "/",
    signal: controller.signal,
    progress: async (status) => void (last = status),
  })
  setTimeout(() => controller.abort(), 20)
  await assert.rejects(running)
  assert.deepEqual(server.interrupted.sort(), ["one", "two"])
  assert.ok(![...server.models.values()].includes("judge"))
  assert.ok(last?.advisors.every((advisor) => advisor.state === "running" && !advisor.error))
})

const question = { id: "s", title: "t", model: "x/one", directory: "/", prompt: "p", timeout: 10 }

test("cancelling while the session is being made never sends the question", async () => {
  const { sessions, calls } = fake({}, { create: 40 })
  await assert.rejects(ask(sessions, { ...question, signal: AbortSignal.timeout(10) }), /stopped/)
  await sleep(80)
  assert.deepEqual(calls, ["create"])
})

test("cancelling while the question is being sent stops the model after it arrives", async () => {
  const { sessions, calls } = fake({ one: "never" }, { prompt: 40 })
  await assert.rejects(ask(sessions, { ...question, signal: AbortSignal.timeout(10) }), /stopped/)
  assert.deepEqual(calls, ["create", "prompt", "interrupt"])
})

test("a question that arrives long after cancelling is still stopped", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { sessions, calls } = fake({ one: "never" }, { prompt: 10_000 })
  const controller = new AbortController()
  const asking = assert.rejects(ask(sessions, { ...question, signal: controller.signal }), /stopped/)
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  await flush()
  t.mock.timers.tick(1)
  await flush()
  controller.abort()
  await flush()
  t.mock.timers.tick(3000)
  await asking
  assert.deepEqual(calls, ["create"])
  t.mock.timers.tick(10_000)
  await flush()
  assert.deepEqual(calls, ["create", "prompt", "interrupt"])
})

test("the time limit covers a slow start", async () => {
  const { sessions } = fake({}, { create: 200 })
  await assert.rejects(ask(sessions, { ...question, timeout: 0.02 }), /timed out after 0.02s/)
})

test("stops the model when the connection breaks", async () => {
  const { sessions, interrupted } = fake({ one: "breaks" })
  await assert.rejects(ask(sessions, question), /connection lost/)
  assert.deepEqual(interrupted, ["one"])
})

test("a finished model is not interrupted, and 0 means no time limit", async () => {
  const { sessions, interrupted } = fake({ one: new Error("no key") })
  await assert.rejects(ask(sessions, { ...question, timeout: 0 }), /no key/)
  assert.deepEqual(interrupted, [])
})

test("declines questions, so the first web search does not hang", async () => {
  const { sessions } = fake({ one: "asks" })
  assert.equal(await ask(sessions, question), "asks")
})

test("setup tests each model once and reports failures", async () => {
  const { sessions, models } = fake({ two: new Error("no key") })
  assert.deepEqual(await testModels(sessions, ["x/one", "x/one", "x/two"], "/"), [{ model: "x/two", reason: "no key", freeLimit: false }])
  assert.equal(models.size, 2)
})

test("setup groups free limits, preserves picks and retries only failed models", async () => {
  const limit = new Error("Quota exhausted", { cause: "provider.free-limit" })
  const replies: Record<string, Reply> = { one: limit, two: limit }
  const { sessions, models } = fake(replies)
  const catalog = ["one", "two", "judge"].map((id) => ({
    id, name: id, providerID: "x", enabled: true, status: "active", capabilities: { tools: true, output: ["text"] },
    variants: [], cost: [], time: { released: 1 },
  }))
  const source = { list: () => catalog, sync: async () => {} }
  const actions = ["close", "change", "retry"]
  let visits = 0
  const context = {
    location: { directory: "/" },
    data: { location: { model: source, provider: source } },
    client: { session: sessions, experimental: { session: sessions } },
    storage: {
      memory: (_: string, { initial }: { initial: object }) => [initial, (edit: (draft: object) => void) => edit(initial)],
    },
    ui: { toast: { show() {} }, dialog: {
      confirm: async () => true,
      clear() {},
      select: async (menu: { title: string; options: { value: string }[]; actions?: { onTrigger(id?: string): void }[] }) => {
        if (menu.actions) {
          if (visits++ < 2) {
            menu.actions[0].onTrigger("x/one")
            menu.actions[0].onTrigger("x/two")
            menu.actions[1].onTrigger("x/judge")
          }
          assert.equal(menu.title, "2 advisors, judge: judge")
          menu.actions[3].onTrigger()
          return
        }
        assert.equal(menu.title, "Free usage limit reached")
        assert.deepEqual(menu.options.map((o) => o.value), ["retry", "change", "close"])
        const action = actions.shift()
        if (action === "retry") Object.assign(replies, { one: "OK", two: "OK" })
        return action
      },
    } },
  } as unknown as Parameters<typeof setup>[0]
  await setup(context)
  assert.equal(config.load(), undefined)
  models.clear()
  await setup(context)
  assert.deepEqual([...models.values()], ["judge", "one", "two", "judge", "one", "two", "one", "two"])
  assert.deepEqual(config.load()?.advisors, ["x/one", "x/two"])
  assert.deepEqual(actions, [])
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
  writeFileSync(config.file(), "judge typo\ntimeout 60\n")
  config.save("x/judge", ["x/one", "x/two"])
  assert.equal(config.load()?.timeout, 60)
})

test("a lineup without a judge or with one advisor does not count", () => {
  config.save("x/judge", ["x/one", "x/two"])
  writeFileSync(config.file(), "judge x/judge\nadvisor x/one\n")
  assert.equal(config.load(), undefined)
  writeFileSync(config.file(), "advisor x/one\nadvisor x/two\n")
  assert.equal(config.load(), undefined)
})

test("refuses to save anything that is not a model", () => {
  for (const bad of ["gpt", "x/one#high#\nadvisor y/other", "x/one two", "/one", "x/one#", ""]) {
    assert.throws(() => config.save("x/judge", ["x/one", bad]), /Not a model/)
    assert.throws(() => config.save(bad, ["x/one", "x/two"]), /Not a model/)
  }
  assert.match(config.problem(undefined, ["x/one", "x/two"]) ?? "", /Not a model/)
  assert.throws(() => config.save("x/judge", ["x/one"]), /2 to 8/)
  assert.throws(() => config.save("x/judge", Array(9).fill("x/one")), /2 to 8/)
  assert.equal(config.load(), undefined)
})

test("reads odd timeouts safely", () => {
  config.save("x/judge", ["x/one", "x/two"])
  const read = (timeout: string) => {
    writeFileSync(config.file(), `judge x/j\nadvisor x/a\nadvisor x/b\ntimeout ${timeout}\n`)
    return config.load()?.timeout
  }
  assert.deepEqual(["0", "90", "-5", "soon", "Infinity", "9e9"].map(read), [0, 90, 1200, 1200, 1200, 1200])
})
