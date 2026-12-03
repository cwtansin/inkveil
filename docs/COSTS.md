# Estimated operating costs

USD per month, planning ranges as of 3 December 2026. Geography, taxes, bandwidth and the chosen model can change the total. Estimates exclude editorial labour, content licensing, and domain registration. Translation is charged per newly generated chapter or regeneration. Reading stored editions uses hosting and database resources.

## Infrastructure

| Monthly volume | VM or Worker compute | Database and background processing | Covers and off-site backups | Estimated infrastructure |
| --- | ---: | --- | ---: | ---: |
| Development on an existing computer | $0 incremental platform fee | Included on that computer | $0 local | $0 plus electricity and any model API spend |
| Launch, 10,000 chapter reads | $6–12 | SQLite and worker included on the VM | $0–5 | $6–17 |
| Growing, 200,000 chapter reads | $12–48 | Single persistent VM, or managed DB and scheduled worker after measurement | $3–15 | $15–63 for the VM path |
| Larger, 2 million chapter reads | $30–150 | Managed storage and workers, budget $20–100 depending on I/O | $5–30 | $55–280 |

A DigitalOcean Basic 1 GiB VM was listed at $6/month. That size is appropriate for the web app and queue with a remote model. Do not budget an on-VM LLM at that size. An existing machine running software and open-weight models can avoid API fees but still incurs compute, power and maintenance costs. The model licence controls use. [DigitalOcean Droplet pricing](https://www.digitalocean.com/pricing/droplets)

Cloudflare's Workers Free plan and D1 offer limited free allowances. D1 lists 5 million rows read and 100,000 rows written per day on the free plan. Indexed operations can count as multiple rows, and reader progress and analytics generate writes. Paid Workers starts around $5/month plus metered usage. Product and plan limits vary. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

## Translation

Planning example assumes 6,000 input and 2,500 output tokens per chapter across all chunks. The input includes instructions, selected glossary terms and continuity. The rate bands below are examples for budgeting. Select a currently available model, confirm its price and evaluate its output before setting a budget.

| New chapters per month | $0.40 input and $1.60 output per million | $2 input and $8 output per million |
| ---: | ---: | ---: |
| 100 | $0.64 | $3.20 |
| 1,000 | $6.40 | $32 |
| 10,000 | $64 | $320 |

Calculation per chapter is `0.006 × input rate + 0.0025 × output rate`. Add 15–30% for retries, longer chapters, editorial regeneration and token variation. A 1,000-chapter launch on a $6–17 VM therefore budgets roughly $13–25 including a low-cost model, or $43–59 using the higher rate. Translation rate examples are comparable to published OpenAI pricing bands. Some previously offered models may be deprecated. [OpenAI API pricing](https://developers.openai.com/api/docs/pricing)

The application estimates each call before admitting it against daily and monthly caps, then reconciles reported tokens. Interrupted calls remain reserved as uncertain. Provider rounding and token estimation can differ from the bill. Use a provider-side spend control as well if available. A local model has no API token bill, though hardware, hosted inference and electricity can exceed the cost of a low-volume commercial API.
