# Set up the conclave in chat

Show the list and wait for an answer.

1. Get every model the user has access to, with `execute`:

   ```js
   let out = [], offset = 0
   do {
     const r = await tools.opencode.models({ all: true, limit: 100, offset })
     for (const p of r.providers) for (const m of p.models) {
       if (m.status === "deprecated") continue
       const c = m.cost[0]
       const price = !c ? "no listed price" : m.cost.every((x) => !x.input && !x.output) ? "free" : `$${c.input}/$${c.output}`
       out.push([m.id, price, m.variants.join(",")].join(" | "))
     }
     offset = r.next
   } while (offset !== null)
   return out.join("\n")
   ```

   No listed price usually means a subscription login. It does not mean free.
2. Show a numbered shortlist of about 12 in three groups, with prices:
   - **Your own logins:** the top models from each direct provider
   - **Free:** every free model from `opencode/`
   - **Pay per use through OpenCode:** top models from labs not covered above

   Leave out `-fast` versions, aliases without a version, and models that are not for general chat. For the free ones, check the privacy section of https://opencode.ai/docs/zen and mark those that may use the data to improve the model.
3. Suggest a lineup: three strong advisors from different labs, since models from one lab share blind spots, and a judge with good judgement, which may also be an advisor. Advisors run at the same time, so more of them mainly means more tokens. Ask in plain text, so the user can answer "ok" or something like "1, 4, 7, judge 2". Two to eight advisors work.
4. Test and save the choice. Add `#medium` where the model has that variant, unless the user asks for another level for that model:

   Call the `conclave` tool with `setup`, for example `{ "setup": { "judge": "openai/gpt-x#medium", "advisors": ["openai/gpt-x#medium", "google/gemini-x"] } }`.

   It saves only if every model answers. If one fails, tell the user why and ask for a replacement.

For a small change such as "swap Neon for Grok", read the current lineup from `~/.config/opencode/conclave.conf` (or under `$XDG_CONFIG_HOME` if set), keep the rest of it and go straight to step 4 yourself.
