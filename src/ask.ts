import type { OpenCodeClient } from "@opencode/client"

/** The part of OpenCode's session API we use. The server and the terminal both have it. */
export type Sessions = Pick<
  OpenCodeClient["session"],
  "create" | "update" | "prompt" | "context" | "interrupt"
> &
  Pick<OpenCodeClient["experimental"]["session"], "wait"> & {
    form: Pick<OpenCodeClient["session"]["form"], "list" | "cancel">
  }

export type Question = {
  /** The new session's ID. */
  id: string
  title: string
  model: string
  directory: string
  prompt: string
  /** Seconds, or 0 for no limit. */
  timeout: number
  signal?: AbortSignal
}

export function parseModel(model: string) {
  const [path, variant] = model.split("#")
  const slash = path.indexOf("/")
  return { providerID: path.slice(0, slash), id: path.slice(slash + 1), ...(variant ? { variant } : {}) }
}

/** Gives a promise a few seconds to settle, and ignores how. */
const settle = (promise: Promise<unknown>) =>
  Promise.race([promise.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000).unref())])

/** Asks one model in a session of its own and returns its final message. Throws when there is none. */
export async function ask(sessions: Sessions, question: Question): Promise<string> {
  const sessionID = question.id
  const signals = [
    ...(question.signal ? [question.signal] : []),
    ...(question.timeout > 0 ? [AbortSignal.timeout(question.timeout * 1000)] : []),
  ]
  const stop = AbortSignal.any(signals)
  let sent: Promise<unknown> | undefined
  let idle = false

  async function answer() {
    stop.throwIfAborted()
    await sessions.create({
      id: sessionID,
      title: question.title,
      agent: "conclave-member",
      model: parseModel(question.model),
      location: { directory: question.directory },
    })
    // Archived sessions stay out of the session list
    await sessions.update({ sessionID, archived: true })
    stop.throwIfAborted()
    sent = sessions.prompt({ sessionID, text: question.prompt })
    await sent
    await sessions.wait({ sessionID })
    idle = true
    return sessions.context({ sessionID })
  }

  // The first web search asks which provider to use. Nobody can answer here, so decline and let the model go on.
  const decline = setInterval(async () => {
    const forms = await sessions.form.list({ sessionID }).catch(() => [])
    for (const form of forms) await sessions.form.cancel({ sessionID, formID: form.id }).catch(() => {})
  }, 1000)

  const stopped = Promise.withResolvers<never>()
  const onStop = () => stopped.reject(stop.reason)
  stop.addEventListener("abort", onStop)
  let messages: Awaited<ReturnType<typeof answer>>
  try {
    messages = await Promise.race([answer(), stopped.promise])
  } catch (error) {
    // Without this the model keeps running on the server. The prompt has to arrive first, or there is nothing to stop.
    // When that takes long we stop waiting for it, but the interrupt still follows.
    const interrupt = () => sessions.interrupt({ sessionID })
    if (sent && !idle) await settle(sent.then(interrupt, interrupt))
    if (question.signal?.aborted) throw new Error("stopped")
    throw stop.aborted ? new Error(`timed out after ${question.timeout}s`) : error
  } finally {
    clearInterval(decline)
    stop.removeEventListener("abort", onStop)
  }

  const last = messages.filter((message) => message.type === "assistant").at(-1)
  if (last?.error) throw new Error(last.error.message, { cause: last.error.type })
  // A model that never got started, such as one that no longer exists, leaves its error only here
  const end = messages.filter((message) => message.type === "idle").at(-1)
  if (end && end.outcome !== "succeeded") throw new Error(end.error?.message ?? end.outcome, { cause: end.error?.type })
  const text = last?.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim()
  if (!text) throw new Error("no answer")
  return text
}

/** Sends every model a tiny question. Returns the ones that failed, with the reason. */
export async function test(sessions: Sessions, models: readonly string[], directory: string, signal?: AbortSignal) {
  const run = newRunID()
  const results = await Promise.all(
    [...new Set(models)].map((model, index) =>
      ask(sessions, {
        id: `${run}-test${index}`,
        title: "conclave: setup test",
        model,
        directory,
        prompt: "Reply with exactly: OK",
        timeout: 90,
        signal,
      }).then(
        () => undefined,
        (error) => ({ model, reason: reason(error), freeLimit: error?.cause === "provider.free-limit" }),
      ),
    ),
  )
  return results.filter((result) => result !== undefined)
}

export const newRunID = () => `ses_conclave-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

export const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))
