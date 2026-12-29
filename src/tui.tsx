/** @jsxImportSource @opentui/solid */
import type { Context } from "@opencode/plugin/tui/context"
import { createSignal, Index, Show } from "solid-js"
import { conclaves, type Run } from "./runs"
import { setup } from "./setup"
import { transcripts } from "./transcripts"
import { Bar, registerRule, Watch, WATCH } from "./watch"

export default {
  id: "conclave.tui",
  setup(context: Context) {
    const [runs, setRuns] = createSignal<Run[]>(conclaves())
    const live = transcripts(context)
    const unregisterRule = registerRule(context)
    let last = ""
    const timer = setInterval(() => {
      const next = conclaves()
      const text = JSON.stringify(next)
      if (text !== last) setRuns(next)
      last = text
      if (!next.some((run) => run.live)) live.clear()
    }, 1000)
    const latest = (sessionID: string) =>
      runs()
        .filter((run) => run.sessionID === sessionID)
        .sort((a, b) => b.started - a.started)[0]

    context.ui.slot({
      append: "session.composer.top",
      // Index keeps the bar in place when the clock changes, so its fade is not restarted
      render: (props) => (
        <Index each={runs().filter((run) => run.live && run.sessionID === props.sessionID)}>
          {(run) => <Bar context={context} run={run()} />}
        </Index>
      ),
    })
    context.ui.slot({
      append: "session.panel",
      render: (panel) => (
        <Show when={panel.name === WATCH}>
          <Watch context={context} panel={panel} run={latest(panel.sessionID)} transcripts={live} />
        </Show>
      ),
    })

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "conclave.setup",
          title: "Set up conclave models",
          group: "Conclave",
          palette: true,
          slash: { name: "conclave-setup" },
          run: () =>
            setup(context).catch((error) =>
              context.ui.toast.show({ title: "Conclave setup failed", message: String(error), variant: "error" }),
            ),
        },
        {
          id: "conclave.watch",
          title: "Watch the conclave work",
          group: "Conclave",
          palette: true,
          slash: { name: "conclave-watch" },
          run: () => {
            if (!context.ui.panel.open(WATCH, { presentation: "fullscreen" }))
              context.ui.toast.show({ message: "Open the chat where you asked the conclave first", variant: "info" })
          },
        },
      ],
    }))
    return () => {
      clearInterval(timer)
      live.stop()
      unregisterRule()
    }
  },
}
