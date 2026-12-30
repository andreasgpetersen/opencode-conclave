import type { Context } from "@opencode/plugin/tui/context"
import { test } from "./ask.ts"
import { load, MAX_ADVISORS, save } from "./config.ts"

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
  const config = load()
  const picks: Picks = { advisors: [], judge: undefined, efforts: {}, note: "" }
  const read = (value: string) => {
    const [model, effort] = value.split("#")
    if (effort) picks.efforts[model] = effort
    return model
  }
  if (config) {
    picks.judge = read(config.judge)
    picks.advisors = config.advisors.map(read)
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
    let saving = false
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
            saving = true
            dialog.clear()
          },
        },
      ],
    })
    if (choice === undefined && !saving) return
    current = choice
    // Enter always closes the menu, so open it again when something is missing
    const missing =
      picks.advisors.length < 2 ? "Pick at least 2 advisors with space" : !picks.judge ? "Pick a judge with j" : ""
    if (missing) {
      note(missing)
      continue
    }

    const judge = withEffort(picks.judge!)
    const advisors = picks.advisors.map(withEffort)
    const sessions = { ...context.client.session, wait: context.client.experimental.session.wait }
    let pending = [judge, ...advisors]
    while (true) {
      toast.show({ message: "Testing the conclave models...", variant: "info", duration: 10000 })
      const failed = await test(sessions, pending, location.directory)
      if (!failed.length) {
        save(judge, advisors)
        toast.show({ title: "Conclave saved", message: "Try /conclave <question>", variant: "success", duration: 10000 })
        return
      }
      if (failed.every((f) => f.freeLimit)) {
        const category = "Free models work when quota is available"
        const action = await dialog.select({
          title: "Free usage limit reached",
          placeholder: `OpenCode declined ${failed.length} model ${failed.length === 1 ? "test" : "tests"}.`,
          options: [
            { category, value: "retry", title: "Retry", description: "Test failed models again" },
            { category, value: "change", title: "Change models", description: "Edit your picks" },
            { category, value: "close", title: "Close", description: "Try later or use /connect" },
          ],
        })
        if (action === "change") break
        if (action !== "retry") return
        pending = failed.map((f) => f.model)
        continue
      }
      const change = await dialog.confirm({
        title: "Conclave not saved",
        message: failed.map(({ model, reason }) => `${byID.get(model.split("#")[0])?.title ?? model}: ${reason}`).join("\n\n"),
        label: { confirm: "Change models", cancel: "Close" },
      })
      if (!change) return
      break
    }
  }
}
