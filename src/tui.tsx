/** @jsxImportSource @opentui/solid */
import type { Context } from "@opencode/plugin/tui/context"
import { createMemo, createSignal, Show } from "solid-js"
import { latest, type Run } from "./runs.ts"
import { setup } from "./setup.ts"
import { transcripts } from "./transcripts.ts"
import { Bar, registerRule, Watch, WATCH } from "./watch.tsx"

export default {
  id: "conclave.tui",
  setup(context: Context) {
    const live = transcripts(context)
    const unregisterRule = registerRule(context)
    const [now, setNow] = createSignal(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)

    context.ui.slot({
      append: "session.composer.top",
      render: (props) => {
        const run = createMemo(() => latest(context, props.sessionID))
        return (
          <Show when={run()?.live}>
            <Bar context={context} run={run() as Run} now={now()} />
          </Show>
        )
      },
    })
    context.ui.slot({
      append: "session.panel",
      render: (panel) => {
        const run = createMemo(() => latest(context, panel.sessionID))
        return (
          <Show when={panel.name === WATCH}>
            <Watch context={context} panel={panel} run={run()} now={now()} transcripts={live} />
          </Show>
        )
      },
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
