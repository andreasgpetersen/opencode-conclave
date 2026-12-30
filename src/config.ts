import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

/** Models are written as "provider/model" or "provider/model#effort". */
export type Config = { judge: string; advisors: string[]; timeout: number }

export const MAX_ADVISORS = 8
const TIMEOUT = 1200

export const file = () =>
  process.env.CONCLAVE_CONF ||
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode", "conclave.conf")

/** The saved lineup, or undefined when there is no usable one. */
export function load(): Config | undefined {
  let text: string
  try {
    text = readFileSync(file(), "utf8")
  } catch {
    return undefined
  }
  const config: Config = { judge: "", advisors: [], timeout: TIMEOUT }
  for (const line of text.split("\n")) {
    const [key, value] = line.trim().split(/\s+/)
    if (!value) continue
    if (key === "judge") config.judge = value
    if (key === "advisor") config.advisors.push(value)
    if (key === "timeout") config.timeout = Number(value) || TIMEOUT
  }
  config.advisors = config.advisors.slice(0, MAX_ADVISORS)
  return config.judge && config.advisors.length >= 2 ? config : undefined
}

export function save(judge: string, advisors: readonly string[]) {
  const timeout = load()?.timeout ?? TIMEOUT
  mkdirSync(dirname(file()), { recursive: true })
  const lines = [`judge ${judge}`, ...advisors.map((advisor) => `advisor ${advisor}`), `timeout ${timeout}`]
  writeFileSync(file(), lines.join("\n") + "\n")
}
