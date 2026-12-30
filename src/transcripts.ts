import type { Context } from "@opencode/plugin/tui/context"

// OpenCode drops the messages of sessions that aren't open in a tab, so the live view keeps its own copy.
// The API only returns text once a block is finished. Text still being written comes from events.

export type Part = { kind: "text" | "reasoning" | "tool"; text: string }

export type Transcripts = ReturnType<typeof transcripts>

// One line per tool call, such as "read src/main.rs"
function toolLine(name: string, input: unknown) {
  const fields = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
  const value = fields.path ?? fields.pattern ?? fields.url ?? fields.query ?? ""
  return `${name} ${value}`.replace(/\s+/g, " ")
}

export function transcripts(context: Context) {
  const writing = new Map<string, string>()
  const stop = (["text", "reasoning"] as const).flatMap((kind) => {
    type Block = { sessionID: string; assistantMessageID: string; ordinal: number }
    const key = (block: Block) => `${block.assistantMessageID}:${kind}:${block.ordinal}`
    return [
      context.data.on(`session.${kind}.started`, ({ data }) => {
        if (!data.sessionID.startsWith("ses_conclave-")) return
        writing.set(key(data), "")
        // Finished blocks also come from the API, so old ones can go
        if (writing.size > 500) writing.delete(writing.keys().next().value!)
      }),
      context.data.on(`session.${kind}.delta`, ({ data }) => {
        const text = writing.get(key(data))
        if (text !== undefined) writing.set(key(data), text + data.delta)
      }),
    ]
  })

  /** Follows one session. Every call to `read` returns the whole transcript so far. */
  function follow(sessionID: string) {
    type Message = Awaited<ReturnType<typeof context.client.message.list>>["data"][number]
    const messages = new Map<string, Message>()
    return async function read(): Promise<Part[]> {
      // Everything the first time, then only the end, since earlier messages no longer change
      const limit = messages.size ? 5 : 200
      const page = await context.client.message.list({ sessionID, limit, order: "desc", type: "assistant" })
      for (const message of page.data.reverse()) messages.set(message.id, message)
      return [...messages.values()].flatMap((message) => {
        if (message.type !== "assistant") return []
        const count = { text: 0, reasoning: 0 }
        return message.content.map((part): Part => {
          if (part.type === "tool") return { kind: "tool", text: toolLine(part.name, part.state.input) }
          const live = writing.get(`${message.id}:${part.type}:${count[part.type]++}`) ?? ""
          const text = part.text.length >= live.length ? part.text : live
          return { kind: part.type, text: text.replace("[REDACTED]", "").trim() }
        })
      })
    }
  }

  return { follow, stop: () => stop.forEach((off) => off()) }
}
