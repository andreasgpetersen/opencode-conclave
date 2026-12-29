/** @jsxImportSource @opentui/solid */
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { SyntaxStyle } from "@opentui/core"
import { createMemo, For, onCleanup, Show } from "solid-js"
import type { Member, Run } from "./runs"

export const WATCH = "council.watch"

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
      <text fg={theme.text.base}>Council</text>
      <For each={props.run.advisors}>{block}</For>
      <text fg={theme.text.faint}>›</text>
      {block(props.run.judge)}
      <text fg={theme.text.base}>
        {done() < props.run.advisors.length ? `${done()} of ${props.run.advisors.length} advisors done` : "judge is combining the answers"}
        {` · ${props.run.time}`}
      </text>
      <text fg={theme.text.muted}>/council-watch to follow along</text>
    </box>
  )
}

// One line per tool call, such as "read src/main.rs"
function toolLine(part: { name: string; state: { input?: unknown } }) {
  const input = part.state.input
  const fields = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
  const value = fields.path ?? fields.pattern ?? fields.url ?? fields.query ?? ""
  return `${part.name} ${value}`.replace(/\s+/g, " ")
}

function Column(props: { context: Context; member: Member; syntax: SyntaxStyle }) {
  const theme = props.context.theme
  const messages = props.context.data.session.message
  const sync = () => messages.sync(props.member.id).catch(() => {}) // the session may not exist yet
  sync()
  const timer = setInterval(() => {
    if (!messages.list(props.member.id)?.length) {
      messages.invalidate(props.member.id)
      sync()
    }
  }, 1500)
  onCleanup(() => clearInterval(timer))
  const parts = createMemo(() =>
    (messages.list(props.member.id) ?? []).filter((m) => m.type === "assistant").flatMap((m) => m.content),
  )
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
      <Show when={props.member.state === "running" && !parts().length}>
        <text fg={theme.text.muted} flexShrink={0}>Thinking...</text>
      </Show>
      <scrollbox flexGrow={1} minHeight={0} stickyScroll stickyStart="bottom" verticalScrollbarOptions={{ visible: false }}>
        <For each={parts()}>
          {(part) => {
            if (part.type === "tool")
              return (
                <text fg={theme.text.muted} wrapMode="none">
                  {toolLine(part)}
                </text>
              )
            // A function, because the text keeps growing while the model writes
            const text = () => part.text.replace("[REDACTED]", "").trim()
            return (
              <Show when={text()}>
                <Show when={part.type === "text"} fallback={<text fg={theme.text.faint}>{text()}</text>}>
                  <box paddingTop={1} paddingBottom={1} flexShrink={0}>
                    <markdown
                      content={text()}
                      syntaxStyle={props.syntax}
                      fg={theme.text.base}
                      streaming={props.member.state === "running"}
                      conceal
                    />
                  </box>
                </Show>
              </Show>
            )
          }}
        </For>
      </scrollbox>
    </box>
  )
}

export function Watch(props: { context: Context; panel: PanelInput; run: Run | undefined }) {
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
          <b>Council</b> {props.run ? `${props.run.live ? "working" : "finished"} · ${props.run.time}` : ""}
        </text>
        <text fg={theme.text.muted}>esc to close</text>
      </box>
      <Show
        when={props.run}
        fallback={
          <text fg={theme.text.muted} paddingLeft={2}>
            No council in this chat yet. Start one with /council and a question.
          </text>
        }
      >
        <box flexGrow={1} minHeight={0} flexDirection="row">
          <For each={ids().split(" ").filter(Boolean)}>
            {(id) => (
              <Show when={members().find((member) => member.id === id)}>
                {(member) => <Column context={props.context} member={member()} syntax={syntax} />}
              </Show>
            )}
          </For>
        </box>
      </Show>
    </box>
  )
}
