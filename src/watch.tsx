/** @jsxImportSource @opentui/solid */
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { BoxRenderable, RGBA, SyntaxStyle } from "@opentui/core"
import { createMemo, createSignal, For, Index, Match, onCleanup, Show, Switch } from "solid-js"
import { clock, type Member, type Run } from "./runs.ts"
import type { Part, Transcripts } from "./transcripts.ts"

export const WATCH = "conclave.watch"

// Advisors turn green, the judge has its own color, failures are red
function color(theme: Context["theme"], member: Member) {
  if (member.state === "failed") return theme.text.feedback.error.base
  if (member.state === "waiting" || member.state === "stopped") return theme.text.faint
  if (member.judge) return theme.hue.accent[500]
  return member.state === "done" ? theme.text.feedback.success.base : theme.text.feedback.warning.base
}

const label = { waiting: "waiting", running: "working", done: "done", failed: "failed", stopped: "stopped" }

const finished = (member: Member) => member.state !== "running" && member.state !== "waiting"

function mix(from: RGBA, to: RGBA, amount: number) {
  const channel = (a: number, b: number) => a + (b - a) * amount
  return RGBA.fromValues(channel(from.r, to.r), channel(from.g, to.g), channel(from.b, to.b), 1)
}

// A line across the segment. It fades in and out while the model works, because
// anything that moves has to jump a whole character at a time.
function Segment(props: { context: Context; member: Member; glow: number }) {
  const theme = props.context.theme
  const line = () => {
    if (props.member.state === "waiting") return theme.border.base
    if (props.member.state === "running") return mix(theme.border.base, color(theme, props.member), props.glow)
    return color(theme, props.member)
  }
  return (
    <box
      flexGrow={1}
      flexBasis={0}
      minWidth={1}
      height={1}
      border={["top"]}
      borderStyle="heavy"
      borderColor={line()}
    />
  )
}

export function Bar(props: { context: Context; run: Run; now: number }) {
  const theme = props.context.theme
  const [width, setWidth] = createSignal(0)
  const [glow, setGlow] = createSignal(0)
  // One fade in and out every 2.4 seconds, never fully dark
  const timer = setInterval(() => setGlow(0.6 - 0.4 * Math.cos((Date.now() / 2400) * 2 * Math.PI)), 50)
  onCleanup(() => clearInterval(timer))
  // Finished advisors first, so the bar fills from the left
  const segments = () => [
    ...props.run.advisors.filter(finished),
    ...props.run.advisors.filter((member) => !finished(member)),
    props.run.judge,
  ]
  const done = () => props.run.advisors.filter(finished).length
  const status = () =>
    done() < props.run.advisors.length
      ? `${done()} of ${props.run.advisors.length} advisors done`
      : "judge is writing the answer"
  return (
    <box
      paddingBottom={1}
      onSizeChange={function () {
        setWidth(this.width)
      }}
      onMouseUp={() => props.context.ui.panel.open(WATCH, { presentation: "fullscreen" })}
    >
      <box flexDirection="row" gap={1}>
        <text fg={theme.text.base} wrapMode="none">
          <b>Conclave</b> {status()} · {clock(props.run, props.now)}
        </text>
        <Show when={width() >= 80}>
          <text fg={theme.text.muted} wrapMode="none">
            · /conclave-watch to follow along
          </text>
        </Show>
      </box>
      <box flexDirection="row" gap={1}>
        <Index each={segments()}>
          {(member) => <Segment context={props.context} member={member()} glow={glow()} />}
        </Index>
      </box>
    </box>
  )
}

/** Draws the ```conclave blocks around an answer as a line across the window. */
export function registerRule(context: Context) {
  return context.markdown.registerCodeBlockRenderer("conclave", (block) => {
    return new BoxRenderable(context.renderer, {
      width: "100%",
      height: 1,
      border: ["top"],
      borderColor: context.theme.text.muted,
      title: ` ${block.text.trim()} `,
      titleColor: context.theme.text.base,
      titleAlignment: "center",
    })
  })
}

function Column(props: { context: Context; member: Member; syntax: SyntaxStyle; transcripts: Transcripts }) {
  const theme = props.context.theme
  const [parts, setParts] = createSignal<Part[]>([])
  const read = props.transcripts.follow(props.member.id)
  let timer: ReturnType<typeof setTimeout>
  let closed = false
  async function refresh() {
    const { state } = props.member
    let loaded = false
    if (state !== "waiting")
      await read().then(
        (next) => {
          loaded = true
          if (!closed) setParts(next)
        },
        () => {}, // the session may not exist yet
      )
    // Keep going until the finished transcript has been read
    const working = state === "running" || state === "waiting"
    if (!closed && (working || (state === "done" && !loaded)))
      timer = setTimeout(refresh, 700)
  }
  void refresh()
  onCleanup(() => {
    closed = true
    clearTimeout(timer)
  })
  return (
    <box flexGrow={1} flexBasis={0} minWidth={0} border={["left"]} borderColor={theme.border.base} paddingLeft={1} paddingRight={1}>
      <box flexShrink={0} paddingBottom={1}>
        <text fg={color(theme, props.member)} wrapMode="none">
          <b>{props.member.judge ? "Judge" : "Advisor"}</b> {label[props.member.state]}
        </text>
        <text fg={theme.text.muted} wrapMode="none">{props.member.model}</text>
      </box>
      <Show when={props.member.error}>
        <text fg={theme.text.feedback.error.base} flexShrink={0}>{props.member.error}</text>
      </Show>
      <Show when={props.member.state === "running" && !parts().some((part) => part.text)}>
        <text fg={theme.text.muted} flexShrink={0}>Thinking...</text>
      </Show>
      <scrollbox flexGrow={1} minHeight={0} stickyScroll stickyStart="bottom" verticalScrollbarOptions={{ visible: false }}>
        {/* Index, not For: a part keeps its place while its text grows, so nothing is redrawn */}
        <Index each={parts()}>
          {(part) => (
            <Show when={part().text}>
              <Switch>
                <Match when={part().kind === "tool"}>
                  <text fg={theme.text.muted} wrapMode="none">
                    {part().text}
                  </text>
                </Match>
                <Match when={part().kind === "reasoning"}>
                  <text fg={theme.text.faint}>{part().text}</text>
                </Match>
                <Match when={part().kind === "text"}>
                  <box paddingTop={1} paddingBottom={1} flexShrink={0}>
                    <markdown
                      content={part().text}
                      syntaxStyle={props.syntax}
                      fg={theme.text.base}
                      streaming={props.member.state === "running"}
                      conceal
                    />
                  </box>
                </Match>
              </Switch>
            </Show>
          )}
        </Index>
      </scrollbox>
    </box>
  )
}

export function Watch(props: { context: Context; panel: PanelInput; run: Run | undefined; now: number; transcripts: Transcripts }) {
  const theme = props.context.theme
  const syntax = SyntaxStyle.fromStyles(
    {
      default: { fg: theme.text.base },
      "markup.heading": { fg: theme.markdown.heading, bold: true },
      "markup.strong": { fg: theme.markdown.strong, bold: true },
      "markup.italic": { fg: theme.markdown.emphasis, italic: true },
      "markup.raw": { fg: theme.markdown.code },
      "markup.list": { fg: theme.markdown.listItem },
      "markup.link": { fg: theme.markdown.link },
    },
    props.context.renderer.nativeScene,
  )
  onCleanup(() => void props.context.renderer.idle().then(() => syntax.destroy()))
  props.context.keymap.layer(() => ({
    commands: [{ bind: "escape", title: "Close", run: () => props.panel.close() }],
  }))
  // Keyed by session ID, so the columns survive the once-a-second refresh
  const members = () => (props.run ? [...props.run.advisors, props.run.judge] : [])
  const ids = createMemo(() => members().map((member) => member.id).join(" "))
  // Columns need room to be readable, so narrow windows get more than one row
  const [width, setWidth] = createSignal(props.context.renderer.width)
  const perRow = createMemo(() => Math.max(1, Math.floor(width() / 32)))
  const rows = createMemo(() => {
    const all = ids().split(" ").filter(Boolean)
    return Array.from({ length: Math.ceil(all.length / perRow()) }, (_, row) =>
      all.slice(row * perRow(), (row + 1) * perRow()),
    )
  })
  return (
    <box
      flexGrow={1}
      minHeight={0}
      paddingTop={1}
      onSizeChange={function () {
        setWidth(this.width)
      }}
    >
      <box flexShrink={0} flexDirection="row" justifyContent="space-between" paddingLeft={2} paddingRight={2} paddingBottom={1}>
        <text fg={theme.text.base}>
          <b>Conclave</b> {props.run ? `${props.run.live ? "working" : "finished"} · ${clock(props.run, props.now)}` : ""}
        </text>
        <text fg={theme.text.muted}>esc to close</text>
      </box>
      <Show
        when={props.run}
        fallback={
          <text fg={theme.text.muted} paddingLeft={2}>
            No conclave in this chat yet. Start one with /conclave and a question.
          </text>
        }
      >
        <For each={rows()}>
          {(row) => (
            <box flexGrow={1} flexBasis={0} minHeight={0} flexDirection="row" paddingBottom={1}>
              <For each={row}>
                {(id) => (
                  <Show when={members().find((member) => member.id === id)}>
                    {(member) => (
                      <Column
                        context={props.context}
                        member={member()}
                        syntax={syntax}
                        transcripts={props.transcripts}
                      />
                    )}
                  </Show>
                )}
              </For>
            </box>
          )}
        </For>
      </Show>
    </box>
  )
}
