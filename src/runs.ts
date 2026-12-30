import type { Context } from "@opencode/plugin/tui/context"
import type { Member as Progress, Status } from "./conclave.ts"

export type Member = Omit<Progress, "state"> & { judge: boolean; state: Progress["state"] | "stopped" }

export type Run = { live: boolean; started: number; finished?: number; advisors: Member[]; judge: Member }

/** The newest conclave in a chat. The conclave tool keeps its status on its own tool call. */
export function latest(context: Context, sessionID: string): Run | undefined {
  for (const message of (context.data.session.message.list(sessionID) ?? []).toReversed()) {
    if (message.type !== "assistant") continue
    for (const part of message.content.toReversed()) {
      if (part.type !== "tool" || part.name !== "conclave" || part.state.status === "streaming") continue
      const status = part.state.metadata?.conclave as Status | undefined
      if (!status) continue
      const live = part.state.status === "running"
      const member = (value: Progress, judge: boolean): Member => ({
        ...value,
        model: value.model.split("/").at(-1) ?? value.model,
        judge,
        state: live || value.state === "done" || value.state === "failed" ? value.state : "stopped",
      })
      return {
        live,
        started: status.started,
        finished: status.finished ?? (live ? undefined : part.time.completed),
        advisors: status.advisors.map((advisor) => member(advisor, false)),
        judge: member(status.judge, true),
      }
    }
  }
  return undefined
}

export function clock(run: Run, now: number) {
  const seconds = Math.max(0, Math.floor(((run.finished ?? now) - run.started) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}
