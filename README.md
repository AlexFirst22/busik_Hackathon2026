<div align="center">

<img src="byrokrat_logo_horizontal_dark-text.png" alt="Byrokrat logo" width="400">


 
**The bureaucrat in your browser.**
Tell it what you need — register on a website, renew a passport, pay a fine abroad — and it does the paperwork in any language. You keep the final say.
 
![Challenge](https://img.shields.io/badge/Challenge-Make%20It%20Disappear-0B5FFF)
![Event](https://img.shields.io/badge/Hackathon%20TelIT-2026%20%C2%B7%20Ko%C5%A1ice-E20074)
![Models](https://img.shields.io/badge/Runs%20on-PERUN%20supercomputer-1F2937)
![Platform](https://img.shields.io/badge/Chrome%20%2F%20Edge-extension-4285F4)
![License](https://img.shields.io/badge/License-Apache--2.0-green)
 
Built in 24 hours at Hackathon TelIT 2026 (Deutsche Telekom IT Solutions Slovakia × TU Košice).
 
[In 30 seconds](#in-30-seconds) · [The problem](#the-problem) · [What it does](#what-byrokrat-does) · [Safety](#safety-by-design) · [Challenge fit](#how-it-meets-the-challenge) · [Try it](#try-it-for-judges) · [Built on](#built-on) · [What we built](#what-we-built-during-the-hackathon) · [Run it](#run-it-locally)
 
</div>
> **Demo data only.** All documents, people and accounts shown in the demo are synthetic. Never use real passports or personal data with this prototype.
 
---
 
## In 30 seconds
 
- **Who it's for:** anyone who has to deal with official websites and forms — especially people living in another European country.
- **What you do:** write a task in plain words in the side panel, e.g. *"Register me on profesia.sk"*.
- **What Byrokrat does:** plans the task in 3–8 steps, opens the right pages, understands forms in any language, fills them in, and fetches the email verification code for you.
- **What it never does:** pay or sign for you, or show your passwords and codes to the AI model.
- **Where it runs:** on open models on **PERUN**, the TU Košice supercomputer, through PerunGate.
---
 
## The problem
 
**Europe removed its borders. It never removed the paperwork.**
 
One of the mentors at this hackathon spent an evening last week renewing his passport: find the right ministry page, type the same personal data again, upload documents, repeat. A friend's mother had to pay a fine on a Czech website in a language she doesn't speak.
 
Different people, different countries, the same problem:
 
| Pain | What it looks like |
|---|---|
| **Same data, again and again** | Name, date of birth, address, passport number — typed by hand into every form. |
| **Foreign language** | Official sites and forms in a language you may not read. |
| **Many small steps** | Find the page, create an account, confirm the email, fill the form, upload a document. |
| **Fear of mistakes** | One wrong digit and the application comes back, or you miss a deadline. |
 
---
 
## What Byrokrat does
 
| | Feature | What it means for you |
|---|---|---|
| 🧭 | **Knows your situation** | A short welcome asks your home country, the country you live in now and a few words about you, so the agent picks the right offices and services. |
| 🪜 | **Plans before it acts** | Every task is split into 3–8 steps shown in the panel with their live status. |
| 📝 | **Asks in forms, not in chat** | When a step needs your details, a small form appears under that step. |
| 🌍 | **Works on real websites, in any language** | Navigates, fills in forms and registers accounts on Slovak, Czech, German or English sites. |
| ✉️ | **Gets the email code for you** | Finds the verification code in your Gmail (SK / CZ / DE / EN / RU keywords) without showing your mailbox to the model. |
| 💾 | **Remembers only what you allow** | Answers are saved to a local profile only with your consent and reused in later forms. Delete them any time in *Settings → Data*. |
| 🧾 | **Paper forms** *(in progress)* | Upload a photo or scan of a blank form; Byrokrat finds the fields and fills them from your profile for printing. |
 
---
 
## Safety by design
 
**The AI helps. You decide.**
 
- **Your secrets never reach the model.** Passwords and SMS / email codes live only in memory. The model sees a placeholder like `{{secret:…}}`; the real value is typed only into password or code fields on the same site — **never into card fields**.
- **Never pays, never signs.** Byrokrat stops at the payment or signature step. You confirm it yourself.
- **Asks before changing things** on a website, unless you allow it.
- **Your profile stays on your device** and is stored only with your consent.
```mermaid
flowchart LR
    U[You] -->|task in plain words| P[Side panel]
    P --> A[Agent on PERUN]
    A -->|plan, page actions| B[Browser control layer]
    B --> W[Website]
    V[(Secret vault<br/>memory only)] -.->|real value only into<br/>password/code fields| B
    A -.->|sees only<br/>secret placeholders| V
    W -->|payment / signature step| STOP{{Stops and hands<br/>control back to you}}
```
 
---
 
## How it meets the challenge
 
**Challenge: Make It Disappear** — remove a meaningful everyday or workplace hassle for one person and one concrete task.
 
| What the challenge asks | How Byrokrat answers it |
|---|---|
| One person, one concrete task | A person new in a country registering and filling in forms on real websites, e.g. creating an account on a Slovak job portal. |
| Collect the information that's available | Uses your onboarding answers and your local profile instead of asking again. |
| Check for missing data | Asks only for what a step still needs, in a form under that step. |
| A usable, reviewable result | Every step and every action is shown in the panel; nothing irreversible happens without you. |
| No repeated manual work | Data you agreed to keep is reused in the next form; codes are fetched from your email automatically. |
| Public or synthetic data | Demo accounts and documents are synthetic. |
 
---
 
## Try it (for judges)
 
1. Build and load the extension ([Run it locally](#run-it-locally)).
2. Open the side panel with the toolbar icon or `Alt+Shift+N`.
3. Answer the three welcome questions.
4. Type a task, for example:
   - *"Register me on profesia.sk"* — use the test account from the demo instructions;
   - *"What do I need to register my residence in Košice?"*
5. Watch the plan appear, fill in the small forms when asked, and approve each step.
---
 
## Built on
 
Byrokrat is built on **[Nanobrowser](https://github.com/nanobrowser/nanobrowser)** (commit `f24c0cb`, 23 Nov 2026) by alexchenzl and contributors, licensed under the **Apache License 2.0** (see [LICENSE](LICENSE)).
 
The browser control layer, the agent loop, the model providers, the side panel and settings UI, and the test fixtures come from Nanobrowser. Nanobrowser itself builds on Puppeteer, the Vercel AI SDK, WXT and Browser Use. The internal package name of this repository is *Migra Perun*.
 
## What we built during the hackathon
 
- **PERUN integration** — the extension starts with the PERUN (Hackathon TelIT) provider configured from `.env`, with `deepseek-v4.1-flash`, `glm-5.3-flash` and `gpt-oss-120b` (`src/extension/perun.ts`).
- **Step-by-step plans** — the agent splits a goal into 3–8 steps shown with their state (`plan_steps`, `PlanCard`, `ComposerToggle`).
- **Forms instead of chat for personal data** (`request_fields`, `src/agent/migrant.ts`).
- **Secret vault** — passwords and codes stay in memory; the model only sees placeholders (`src/extension/secrets.ts`, gate layer).
- **Email codes from Gmail** without showing the mailbox to the model (`src/extension/email-code.ts`).
- **Consent-based local profile**, deletable in *Settings → Data* (`src/store/profile.ts`, `ProfileCard`).
- **Onboarding** — home country, current country and a short self-description, used by the agent (`Welcome.tsx`, `countries.ts`).
- **Bureaucracy-focused prompt** — documents, residence and work permits, health insurance, job search (`src/agent/prompt.ts`).
- **Stall recovery** — a reply that only announces work no longer ends the run (`loop.ts`).
- **Single-tab flow** — tabs opened by a site are moved into the chat's tab (`run-manager.ts`).
- **Redesign** in the Simple Design System style and new UI texts.
- **Removed** Nanobrowser's analytics, legacy-data migration, rating and what's-new cards, and the developer test panel.
- **Tests** for the new parts: migrant, stall, about-user, secrets, email-code, countries.
## What we have not proven yet
 
- Not tested with real users outside the team.
- Official websites change often and some use anti-bot protection; the agent can fail there.
- Open models make mistakes — that's why every step is visible and nothing irreversible runs without you.
- Paper form filling is in progress.
- This is research with sources, not legal advice.
---
 
## Run it locally
 
**Requirements:** [Node.js](https://nodejs.org/) 24 LTS and [pnpm](https://pnpm.io/installation) 10.
 
### 1. PerunGate key
 
Copy `.env.example` to `.env` and add your key:
 
```env
WXT_PERUN_API_KEY=sk-...
WXT_PERUN_BASE_URL=https://api.telit-hackathon2026.com/v1
WXT_PERUN_MODEL=deepseek-v4.1-flash
```
 
`.env` is ignored by git, so the key never goes into the repository. The live model list is at <https://start.telit-hackathon2026.com/api/models>; to use a newer model, add its name to the PERUN card in *Settings → Providers*.
 
### 2. Build
 
```bash
corepack enable   # skip if pnpm 10 is already installed
pnpm install
pnpm build        # builds the extension into dist/
```
 
### 3. Load in Chrome or Edge
 
Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `dist` folder. Open the side panel with the toolbar icon or `Alt+Shift+N`.
 
On its first start the extension adds the PERUN provider with the key from `.env`. After changing `.env`, run `pnpm build` again and reload the extension; on an existing install, change the key in *Settings → Providers*.
 
Other providers (OpenAI, Anthropic, Gemini, Bedrock, OpenRouter, Ollama, LM Studio or any OpenAI-compatible server) can be added in *Settings → Providers*.
 
### Development
 
```bash
pnpm dev          # development mode with reload; load dist/ in Chrome
pnpm zip          # release build as a zip in dist-zip/
pnpm type-check   # type checks
pnpm lint         # code style and import rules
pnpm test         # unit tests
```
 
---
 
## How it works
 
```mermaid
sequenceDiagram
    participant You
    participant Panel as Side panel
    participant Agent as Agent (PERUN)
    participant Browser as Browser control
    participant Site as Website
    You->>Panel: "Register me on profesia.sk"
    Panel->>Agent: task + your situation
    Agent-->>Panel: plan (3–8 steps)
    loop each step
        Agent->>Browser: look at the page / act
        Browser->>Site: real clicks and typing
        Site-->>Browser: new page state
        alt data needed
            Agent-->>Panel: small form under the step
            You->>Panel: fill in (save to profile?)
        end
    end
    Agent-->>You: done — or stops before payment / signature
```
 
The browser control layer looks at the page, acts on it with real browser input and reports what happened. It contains no AI model, so the same input always gives the same result.
 
---
 
## Privacy
 
- Your profile is stored locally in the browser, only with your consent, and can be deleted in *Settings → Data*.
- Passwords and codes are kept in memory only and never sent to the model.
- Gmail is opened only to read a verification code for the current task; the mailbox content is not sent to the model.
- Page content and your task are sent to the selected model provider (PERUN by default) to plan and act.
---
 
## Team
 
Busik Team — Hackathon TelIT 2026, Košice.
 
| Name | Role |
|---|---|
| <!-- name --> | <!-- role --> |
 
## License
 
Apache License 2.0 — see [LICENSE](LICENSE). Based on Nanobrowser; see [NOTICE](NOTICE) for attribution and modifications.
