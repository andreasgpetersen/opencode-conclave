/** @jsxImportSource @opentui/solid */
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { SyntaxStyle } from "@opentui/core"
import { createMemo, createSignal, For, Index, Match, onCleanup, Show, Switch } from "solid-js"
import type { Member, Run } from "./runs"
import type { Part, Transcripts } from "./transcripts"

export const WATCH = "conclave.watch"

// Advisors turn green, the judge has its own color, failures are red
function color(theme: Context["theme"], member: Member) {
  if (member.state === "failed") return theme.text.feedback.error.base
  if (member.state === "waiting" || member.state === "stopped") return theme.text.faint
  if (member.judge) return theme.hue.accent[500]
  return member.state === "done" ? theme.text.feedback.success.base : theme.text.feedback.warning.base
}

const label = { waiting: "waiting", running: "working", done: "done", failed: "failed", stopped: "stopped" }

export function Bar(props: { context: Context; run: Run }) {
  const theme = props.context.theme
  const block = (member: Member) => (
    <text fg={color(theme, member)}>{member.state === "waiting" || member.state === "running" ? "□□□" : "■■■"}</text>
  )
  const done = () => props.run.advisors.filter((m) => m.state !== "running").length
  return (
    <box
      flexDirection="row"
      gap={1}
      paddingBottom={1}
      onMouseUp={() => props.context.ui.panel.open(WATCH, { presentation: "fullscreen" })}
    >
      <text fg={theme.text.base}>Conclave</text>
      <For each={props.run.advisors}>{block}</For>
      <text fg={theme.text.faint}>›</text>
      {block(props.run.judge)}
      <text fg={theme.text.base}>
        {done() < props.run.advisors.length ? `${done()} of ${props.run.advisors.length} advisors done` : "judge is combining the answers"}
        {` · ${props.run.time}`}
      </text>
      <text fg={theme.text.muted}>/conclave-watch to follow along</text>
    </box>
  )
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
    if (!closed && !(loaded && state !== "running" && state !== "waiting") && state !== "failed")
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

export function Watch(props: { context: Context; panel: PanelInput; run: Run | undefined; transcripts: Transcripts }) {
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
  return (
    <box flexGrow={1} minHeight={0} paddingTop={1}>
      <box flexShrink={0} flexDirection="row" justifyContent="space-between" paddingLeft={2} paddingRight={2} paddingBottom={1}>
        <text fg={theme.text.base}>
          <b>Conclave</b> {props.run ? `${props.run.live ? "working" : "finished"} · ${props.run.time}` : ""}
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
        <box flexGrow={1} minHeight={0} flexDirection="row">
          <For each={ids().split(" ").filter(Boolean)}>
            {(id) => (
              <Show when={members().find((member) => member.id === id)}>
                {(member) => <Column context={props.context} member={member()} syntax={syntax} transcripts={props.transcripts} />}
              </Show>
            )}
          </For>
        </box>
      </Show>
    </box>
  )
}
