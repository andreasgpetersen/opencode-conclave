import type { OpenCodeClient } from "@opencode/client"

/** The part of OpenCode's session API we use. The server and the terminal both have it. */
export type Sessions = Pick<
  OpenCodeClient["session"],
  "create" | "update" | "prompt" | "wait" | "context" | "interrupt"
> & { form: Pick<OpenCodeClient["session"]["form"], "list" | "cancel"> }

export type Question = {
  /** The new session's ID. */
  id: string
  title: string
  model: string
  directory: string
  prompt: string
  /** Seconds. */
  timeout: number
  signal?: AbortSignal
}

export function parseModel(model: string) {
  const [path, variant] = model.split("#")
  const slash = path.indexOf("/")
  return { providerID: path.slice(0, slash), id: path.slice(slash + 1), ...(variant ? { variant } : {}) }
}

/** Asks one model in a session of its own and returns its final message. Throws when there is none. */
export async function ask(sessions: Sessions, question: Question): Promise<string> {
  const sessionID = question.id
  const limit = AbortSignal.timeout(question.timeout * 1000)
  const stop = question.signal ? AbortSignal.any([question.signal, limit]) : limit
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

  // The first web search asks which provider to use. Nobody can answer here, so decline and let the model go on.
  const decline = setInterval(async () => {
    const forms = await sessions.form.list({ sessionID }).catch(() => [])
    for (const form of forms) await sessions.form.cancel({ sessionID, formID: form.id }).catch(() => {})
  }, 1000)

  const stopped = Promise.withResolvers<never>()
  const onStop = () => stopped.reject(new Error("stopped"))
  stop.addEventListener("abort", onStop)
  try {
    if (stop.aborted) onStop()
    const answered = sessions.prompt({ sessionID, text: question.prompt }).then(() => sessions.wait({ sessionID }))
    await Promise.race([answered, stopped.promise])
  } catch (error) {
    if (!stop.aborted) throw error
    // Without this the model keeps running on the server
    await sessions.interrupt({ sessionID }).catch(() => {})
    throw new Error(question.signal?.aborted ? "stopped" : `timed out after ${question.timeout}s`)
  } finally {
    clearInterval(decline)
    stop.removeEventListener("abort", onStop)
  }

  const last = (await sessions.context({ sessionID })).filter((message) => message.type === "assistant").at(-1)
  if (last?.error) throw new Error(last.error.message)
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
        (error) => ({ model, reason: reason(error) }),
      ),
    ),
  )
  return results.filter((result) => result !== undefined)
}

export const newRunID = () => `ses_conclave-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

export const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))
