import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

/** Models are written as "provider/model" or "provider/model#effort". */
export type Config = { judge: string; advisors: string[]; timeout: number }

export const MAX_ADVISORS = 8
const TIMEOUT = 1200

const MODEL = /^[^\s#/]+\/[^\s#]+(#[^\s#]+)?$/

/** Says what is wrong with a lineup, or nothing when it is fine. */
export function problem(judge: unknown, advisors: unknown): string | undefined {
  if (!Array.isArray(advisors) || advisors.length < 2 || advisors.length > MAX_ADVISORS)
    return `Pick 2 to ${MAX_ADVISORS} advisors`
  const wrong = [judge, ...advisors].find((model) => typeof model !== "string" || !MODEL.test(model))
  return wrong === undefined ? undefined : `Not a model: ${JSON.stringify(wrong)}. Write it as provider/model or provider/model#effort`
}

/** Seconds. 0 means no limit. */
function readTimeout(value: string) {
  const seconds = Number(value)
  // Timers break above about 24 days
  return seconds >= 0 && seconds <= 2_000_000 ? seconds : TIMEOUT
}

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
    if (key === "timeout") config.timeout = readTimeout(value)
  }
  config.advisors = config.advisors.slice(0, MAX_ADVISORS)
  return problem(config.judge, config.advisors) ? undefined : config
}

export function save(judge: string, advisors: readonly string[]) {
  const wrong = problem(judge, advisors)
  if (wrong) throw new Error(wrong)
  const timeout = load()?.timeout ?? TIMEOUT
  mkdirSync(dirname(file()), { recursive: true })
  const lines = [`judge ${judge}`, ...advisors.map((advisor) => `advisor ${advisor}`), `timeout ${timeout}`]
  writeFileSync(file(), lines.join("\n") + "\n")
}
