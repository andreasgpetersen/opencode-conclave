import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

// conclave.sh writes one status file per conclave, named after the chat that started it

const folder = join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "opencode/conclave")

export type Member = {
  id: string
  model: string
  judge: boolean
  state: "waiting" | "running" | "done" | "failed" | "stopped"
  error: string
}

export type Run = {
  sessionID: string
  started: number
  live: boolean
  time: string
  advisors: Member[]
  judge: Member
}

function read(file: string) {
  try {
    return readFileSync(file, "utf8").trim()
  } catch {
    return undefined
  }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const clock = (seconds: number) =>
  `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`

function failure(log: string, code: string) {
  if (code === "142") return "Timed out"
  return log.replace(/\x1b\[[0-9;]*m/g, "").match(/Error: .*/g)?.at(-1) ?? "No answer"
}

function load(name: string): Run {
  const run = JSON.parse(readFileSync(join(folder, name), "utf8")) as {
    pid: number
    started: number
    out: string
    id: string
    advisors: string[]
    judge: string
  }
  if (!existsSync(run.out)) throw new Error("output is gone")
  const live = !name.endsWith(".last") && alive(run.pid)
  const member = (key: string, model: string, judge: boolean): Member => {
    const code = read(join(run.out, `${key}.done`))
    const state = code === undefined ? (live ? "running" : "stopped") : code === "0" ? "done" : "failed"
    return {
      id: `${run.id}-${key}`,
      model: model.split("/").pop() ?? model,
      judge,
      state,
      error: state === "failed" ? failure(read(join(run.out, `${key}.log`)) ?? "", code ?? "") : "",
    }
  }
  const advisors = run.advisors.map((model, index) => member("ABCDEFGH"[index], model, false))
  const judge = member("judge", run.judge, true)
  if (judge.state === "running" && advisors.some((advisor) => advisor.state === "running")) judge.state = "waiting"
  // The system clears old temp folders. Without its output there is nothing left to show.
  const end = Number(read(join(run.out, "finished"))) || (live ? Math.floor(Date.now() / 1000) : run.started)
  return { sessionID: name.split(".")[0], started: run.started, live, time: clock(end - run.started), advisors, judge }
}

/** The running conclaves and the latest finished one of every chat. */
export function conclaves(): Run[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder).flatMap((name) => {
    try {
      return [load(name)]
    } catch {
      return [] // it finished between listing and reading, or its output is gone
    }
  })
}
