# Bill Second Opinion

An agentic website for the [Open Agentic Web challenge](https://github.com/cognizant-ai-labs/agentic-web).
It reads an AWS bill export in the browser, shows what each month cost and what changed,
matches the bill against a playbook of common savings, and builds a savings plan you can
download. An assistant built on the Agent Network Spec does the same through the page's
own actions.

The bill never leaves the browser tab. The assistant sees only the totals the page shows:
months, the largest services, the changes between two months and the matched savings
ideas. It never sees the raw cost lines.

## What it reads

- Cost and Usage Report 2.0 CSV (`line_item_*` columns)
- Legacy Cost and Usage Report CSV (`lineItem/*` columns)
- Cost Explorer CSV download (one column per service)
- A simple table with `Month`, `Service`, `UsageType` and `Cost` columns

`sample-bill.csv` is a made-up three-month bill for trying the site. The page opens on it, so everything can be tried at once; choosing your own CSV replaces it.

## The assistant

The network is `bill_second_opinion.hocon`, built into `bill_second_opinion.network.json`.
Its site actions are in `site-actions.js`:

| Action | Effect | What it does |
| --- | --- | --- |
| `get_bill_state` | read | Months, totals, largest services, plan, version |
| `compare_months` | read | Total change and the services and usage types that moved most |
| `find_savings` | read | Playbook ideas that match a month, with rough saving ranges |
| `load_sample_bill` | write | Loads the sample, never over the visitor's own file |
| `select_month` | write | Chooses the month the page summarises |
| `add_to_plan` / `clear_plan_idea` | write | Changes the savings plan |
| `export_plan` | irreversible | Downloads the plan as Markdown, after the visitor confirms |

Savings are rough ranges from a general playbook (`js/playbook.js`), not quotes.

Visitors bring their own key for the model router named in `agent-manifest.json`. The key
stays in their browser.

## Run it

```shell
node SKILL_DIR/scripts/build_network.mjs bill_second_opinion.hocon --manifest agent-manifest.json --check
node --test "tests/*.test.mjs"
node SKILL_DIR/scripts/serve_site.mjs . --port 8080
```

`SKILL_DIR` is `skills/agentify-website` in a clone of
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web).
`runtime/` is that repository's reference runtime, copied unchanged.

## Files

- `index.html`, `styles.css`, `js/`: the site
- `site.js`, `assistant.css`: the assistant mount and its confirmation dialog
- `site-actions.js`: the actions the agents can call
- `agent-manifest.json`, `links.json`, `bill_second_opinion.network.json`, `.well-known/`, `agent-mcp.json`, `bridge/`: the published agent files
- `tests/`: Node tests with a scripted model; no model calls

## License

Apache 2.0. `runtime/` comes from cognizant-ai-labs/agentic-web under its own Apache 2.0 license.
