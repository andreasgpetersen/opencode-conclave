import type { Context } from "@opencode/plugin/tui/context"
import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const conf =
  process.env.COUNCIL_CONF ||
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode/council.conf")
const script = fileURLToPath(new URL("../skill/scripts/council.sh", import.meta.url))

const MAX_ADVISORS = 8
const EFFORTS = ["low", "medium", "high"]

const HOW_IT_WORKS = `You ask a question with /council. Each advisor you choose answers it alone, without seeing the others. The judge then checks and combines their answers, and your chat gives you the result.

Advisors: all of them run on every question, so more advisors means slower and more usage. Three from different companies is a good start.

Judge: runs once at the end. Pick a fast, capable model.

Effort: how long each model thinks. Medium is the default. High is much slower.`

type Picks = { advisors: string[]; judge: string | undefined; effort: string }

function saved(): Picks {
  const picks: Picks = { advisors: [], judge: undefined, effort: "medium" }
  const efforts: string[] = []
  let text = ""
  try {
    text = readFileSync(conf, "utf8")
  } catch {}
  for (const line of text.split("\n")) {
    const [key, value = ""] = line.trim().split(/\s+/)
    const [model, effort = ""] = value.split("#")
    if (key === "judge") picks.judge = model
    if (key !== "advisor") continue
    picks.advisors.push(model)
    if (EFFORTS.includes(effort)) efforts.push(effort)
  }
  // Models without the chosen level fall back to high, so any other level is the chosen one
  if (efforts.length) picks.effort = efforts.find((effort) => effort !== "high") ?? "high"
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
    title: "How the council works",
    message: HOW_IT_WORKS,
    label: { confirm: "Choose models", cancel: "Cancel" },
  })
  if (!start) return

  const location = context.location ?? context.data.location.default()
  await Promise.all([context.data.location.model.sync(location), context.data.location.provider.sync(location)])
  const models = choices(context, location)
  const byID = new Map(models.map((model) => [model.id, model]))

  // A reactive store, so the open menu redraws when something is marked
  const before = saved()
  const [picks, update] = context.storage.memory<Picks>("picks", { initial: before })
  update((draft) => {
    draft.advisors = before.advisors.filter((id) => byID.has(id))
    draft.judge = before.judge && byID.has(before.judge) ? before.judge : undefined
    draft.effort = before.effort
  })

  const warn = (message: string) => toast.show({ message, variant: "warning" })
  const toggleAdvisor = (id: string) => {
    const marked = picks.advisors.includes(id)
    if (!marked && picks.advisors.length >= MAX_ADVISORS) return warn(`At most ${MAX_ADVISORS} advisors`)
    update((draft) => {
      draft.advisors = marked ? draft.advisors.filter((other) => other !== id) : [...draft.advisors, id]
    })
  }
  const nextEffort = () => {
    update((draft) => {
      draft.effort = EFFORTS[(EFFORTS.indexOf(draft.effort) + 1) % EFFORTS.length]
    })
    if (picks.effort === "high") warn("High effort can take several times longer. Medium is enough for most questions.")
  }

  while (true) {
    let current: string | undefined
    while (true) {
      let save = false
      const choice = await dialog.select<string>({
        get title() {
          const judge = picks.judge ? byID.get(picks.judge)?.title : undefined
          return `Council: ${picks.advisors.length} advisors, judge: ${judge ?? "none"}`
        },
        current,
        get options() {
          return models.map((model) => ({
            value: model.id,
            title: `${picks.advisors.includes(model.id) ? "[x]" : "[ ]"} ${model.title}${picks.judge === model.id ? " (judge)" : ""}`,
            description: model.price,
            category: model.category,
          }))
        },
        // A bound key can't be typed in the search field, so pick letters that model names rarely use
        get actions() {
          return [
            {
              bind: "space",
              title: "Advisor",
              onTrigger: (id: string) => {
                current = id
                toggleAdvisor(id)
              },
            },
            {
              bind: "j",
              title: "Judge",
              onTrigger: (id: string) => {
                current = id
                update((draft) => {
                  draft.judge = id
                })
              },
            },
            {
              bind: "enter",
              title: "Save",
              side: "right" as const,
              selection: "none" as const,
              onTrigger: () => {
                save = true
                dialog.clear()
              },
            },
            {
              bind: "ctrl+e",
              title: `Effort: ${picks.effort}${picks.effort === "high" ? " (slow)" : ""}`,
              selection: "none" as const,
              onTrigger: nextEffort,
            },
          ]
        },
      })
      if (choice === undefined && !save) return
      current = choice ?? current
      if (picks.advisors.length < 2) warn("Mark at least 2 advisors with space")
      else if (!picks.judge) warn("Pick a judge with j. It combines the answers, so a fast model works well")
      else break
    }

    // Not every model has every effort level
    const withEffort = (id: string) => {
      const effort = [picks.effort, "high"].find((level) => byID.get(id)?.efforts.includes(level))
      return effort ? `${id}#${effort}` : id
    }
    toast.show({ message: "Testing the council models...", variant: "info", duration: 10000 })
    const result = await testAndSave(withEffort(picks.judge!), picks.advisors.map(withEffort))
    if (result.ok) {
      toast.show({ title: "Council saved", message: "Try /council <question>", variant: "success", duration: 10000 })
      return
    }
    const retry = await dialog.confirm({
      title: "Council not saved",
      message: result.output,
      label: { confirm: "Change models", cancel: "Close" },
    })
    if (!retry) return
  }
}
