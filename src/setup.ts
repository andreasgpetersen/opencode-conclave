import type { Context } from "@opencode/plugin/tui/context"
import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const conf =
  process.env.CONCLAVE_CONF ||
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode/conclave.conf")
const script = fileURLToPath(new URL("../skill/scripts/conclave.sh", import.meta.url))

const MAX_ADVISORS = 8
const DEFAULT_EFFORT = "medium"

const HOW_IT_WORKS = `Advisors: each one answers your question alone, all at the same time. Pick at least two, ideally from different companies. More advisors use more tokens, and the judge starts when the last one is done.

Judge: checks the advisors' answers and writes the final one. Pick a model whose judgement you trust. It can be an advisor too.

Effort: set for each model. Medium is the default.`

type Picks = {
  advisors: string[]
  judge: string | undefined
  efforts: Record<string, string>
  /** Shown as the menu's title until the next key, because toasts end up behind the menu. */
  note: string
}

function saved(): Picks {
  const picks: Picks = { advisors: [], judge: undefined, efforts: {}, note: "" }
  let text = ""
  try {
    text = readFileSync(conf, "utf8")
  } catch {}
  for (const line of text.split("\n")) {
    const [key, value = ""] = line.trim().split(/\s+/)
    if (key !== "judge" && key !== "advisor") continue
    const [model, effort] = value.split("#")
    if (key === "judge") picks.judge = model
    else picks.advisors.push(model)
    if (effort) picks.efforts[model] = effort
  }
  return picks
}

type Model = NonNullable<ReturnType<Context["data"]["location"]["model"]["list"]>>[number]

function price(model: Model) {
  const cost = model.cost[0]
  if (!cost) return ""
  if (model.cost.every((tier) => !tier.input && !tier.output)) return "free"
  return `$${cost.input} in / $${cost.output} out`
}

/** Chat models the user can use: their own logins first, then free models, then pay per use. */
function choices(context: Context, location: ReturnType<Context["data"]["location"]["default"]>) {
  const providers = new Map((context.data.location.provider.list(location) ?? []).map((p) => [String(p.id), p.name]))
  return (context.data.location.model.list(location) ?? [])
    .filter(
      (model) =>
        (model.type ?? "chat") === "chat" &&
        model.enabled &&
        model.status === "active" &&
        model.capabilities.tools &&
        model.capabilities.output.every((kind) => kind === "text") &&
        !model.id.endsWith("fast"),
    )
    .map((model) => {
      const group = price(model) === "free" ? 1 : model.providerID === "opencode" ? 2 : 0
      const provider = providers.get(model.providerID) ?? model.providerID
      return {
        id: `${model.providerID}/${model.id}`,
        title: model.name,
        price: price(model),
        category: [provider, "Free (some may use your data for training)", "Pay per use (OpenCode)"][group],
        efforts: model.variants.map((variant) => String(variant.id)),
        group,
        provider,
        released: model.time.released,
      }
    })
    .sort(
      (a, b) =>
        a.group - b.group || (a.group ? 0 : a.provider.localeCompare(b.provider)) || b.released - a.released,
    )
}

function testAndSave(judge: string, advisors: string[]) {
  return new Promise<{ ok: boolean; output: string }>((resolve) => {
    execFile("bash", [script, "--setup", judge, ...advisors], (error, stdout, stderr) =>
      resolve({ ok: !error, output: (stdout + stderr).trim() || String(error) }),
    )
  })
}

export async function setup(context: Context) {
  const { dialog, toast } = context.ui
  const start = await dialog.confirm({
    title: "How the conclave works",
    message: HOW_IT_WORKS,
    label: { confirm: "Choose models", cancel: "Cancel" },
  })
  if (!start) return

  const location = context.location ?? context.data.location.default()
  await Promise.all([context.data.location.model.sync(location), context.data.location.provider.sync(location)])
  const models = choices(context, location)
  const byID = new Map(models.map((model) => [model.id, model]))

  // A reactive store, so the open menu redraws when something changes
  const before = saved()
  const [picks, update] = context.storage.memory<Picks>("picks", { initial: before })
  update((draft) => {
    draft.advisors = before.advisors.filter((id) => byID.has(id))
    draft.judge = before.judge && byID.has(before.judge) ? before.judge : undefined
    draft.efforts = before.efforts
    draft.note = ""
  })

  /** The chosen effort, or undefined when the model has no such level and uses its own default. */
  const effort = (id: string) => {
    const levels = byID.get(id)?.efforts ?? []
    return [picks.efforts[id], DEFAULT_EFFORT].find((level) => levels.includes(level))
  }
  const withEffort = (id: string) => (effort(id) ? `${id}#${effort(id)}` : id)
  const role = (id: string) =>
    [picks.advisors.includes(id) && "advisor", picks.judge === id && "judge"].filter(Boolean).join(" + ")

  const note = (message: string) =>
    update((draft) => {
      draft.note = message
    })
  const toggleAdvisor = (id: string) => {
    const marked = picks.advisors.includes(id)
    if (!marked && picks.advisors.length >= MAX_ADVISORS) return note(`At most ${MAX_ADVISORS} advisors`)
    update((draft) => {
      draft.advisors = marked ? draft.advisors.filter((other) => other !== id) : [...draft.advisors, id]
      draft.note = ""
    })
  }
  const toggleJudge = (id: string) =>
    update((draft) => {
      draft.judge = draft.judge === id ? undefined : id
      draft.note = ""
    })
  const nextEffort = (id: string) => {
    const levels = byID.get(id)?.efforts ?? []
    if (!role(id)) return note("Pick this model first, then set its effort")
    if (!levels.length) return note("This model has no effort setting")
    const next = levels[(levels.indexOf(effort(id) ?? "") + 1) % levels.length]
    update((draft) => {
      draft.efforts[id] = next
      draft.note = ""
    })
  }

  let current: string | undefined
  while (true) {
    let save = false
    const choice = await dialog.select<string>({
      get title() {
        const count = picks.advisors.length
        const judge = picks.judge ? byID.get(picks.judge)?.title : "none"
        return picks.note || `${count} ${count === 1 ? "advisor" : "advisors"}, judge: ${judge}`
      },
      current,
      get options() {
        return models.map((model) => {
          const picked = role(model.id)
          const label = [picked, effort(model.id)].filter(Boolean).join(", ")
          return {
            value: model.id,
            title: picked ? `[x] ${model.title}  (${label})` : `[ ] ${model.title}`,
            description: picked ? undefined : model.price,
            category: model.category,
          }
        })
      },
      // A bound key can't be typed in the search field, so pick letters that model names rarely use
      actions: [
        { bind: "space", title: "Advisor", onTrigger: toggleAdvisor },
        { bind: "j", title: "Judge", onTrigger: toggleJudge },
        { bind: "tab", title: "Effort", onTrigger: nextEffort },
        {
          bind: "enter",
          title: "Save",
          selection: "none",
          onTrigger: () => {
            save = true
            dialog.clear()
          },
        },
      ],
    })
    if (choice === undefined && !save) return
    current = choice
    // Enter always closes the menu, so open it again when something is missing
    const missing =
      picks.advisors.length < 2 ? "Pick at least 2 advisors with space" : !picks.judge ? "Pick a judge with j" : ""
    if (missing) {
      note(missing)
      continue
    }

    toast.show({ message: "Testing the conclave models...", variant: "info", duration: 10000 })
    const result = await testAndSave(withEffort(picks.judge!), picks.advisors.map(withEffort))
    if (result.ok) {
      toast.show({ title: "Conclave saved", message: "Try /conclave <question>", variant: "success", duration: 10000 })
      return
    }
    const retry = await dialog.confirm({
      title: "Conclave not saved",
      message: result.output,
      label: { confirm: "Change models", cancel: "Close" },
    })
    if (!retry) return
  }
}
