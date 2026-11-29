<div align="center">

<img src="byrokrat_logo_horizontal_dark-text.png" alt="Byrokrat logo" width="400">

**The bureaucrat in your browser.**
Tell it what you need — renew a residence permit, register on a job portal, download a contract — and it does the
paperwork on the real websites, in any language. It keeps your documents and deadlines, and you keep the final say.

![Challenge](https://img.shields.io/badge/Challenge-Make%20It%20Disappear-0B5FFF)
![Event](https://img.shields.io/badge/Hackathon%20TelIT-2026%20%C2%B7%20Ko%C5%A1ice-E20074)
![Models](https://img.shields.io/badge/Runs%20on-PERUN%20supercomputer-1F2937)
![Platform](https://img.shields.io/badge/Chrome%20%2F%20Edge-extension-4285F4)
![Tests](https://img.shields.io/badge/tests-995%20passing-2EC27E)
![License](https://img.shields.io/badge/License-Apache--2.0-green)

Built in 24 hours at Hackathon TelIT 2026 (Deutsche Telekom IT Solutions Slovakia × TU Košice).

[In 30 seconds](#in-30-seconds) · [The problem](#the-problem) · [What it does](#what-byrokrat-does) ·
[Safety](#safety-by-design) · [Challenge fit](#how-it-meets-the-challenge) · [Try it](#try-it-for-judges) ·
[Built on](#built-on) · [What we built](#what-we-built-during-the-hackathon) · [Run it](#run-it-locally)

</div>

> **Demo data only.** All documents, people and accounts shown in the demo are synthetic. Never use real passports or
> personal data with this prototype.

---

## In 30 seconds

- **Who it's for:** anyone who has to deal with official websites and forms — especially people living in another
  European country.
- **What you do:** tell it about yourself once, add photos of your documents once, then write tasks in plain words,
  e.g. *"Predĺž mi prechodný pobyt v Košiciach"*.
- **What Byrokrat does:** plans the task in 3–8 steps, finds the official page, fills in forms from your profile and
  documents, fetches the email code, saves the files the site gives, and puts every date you must keep on your
  deadline list — with a one-click *Do it now* for each.
- **How you see it:** the steps, a little character walking while the agent works, and a summary with its sources
  and the proof from the page.
- **What it never does:** pay or sign for you, show your passwords and codes to the AI model, or claim success it
  can't prove.
- **Where it runs:** on open models on **PERUN**, the TU Košice supercomputer, through PerunGate.

---

## The problem

**Europe removed its borders. It never removed the paperwork.**

One of the mentors at this hackathon spent an evening last week renewing his passport: find the right ministry page,
type the same personal data again, upload documents, repeat. A friend's mother had to pay a fine on a Czech website in
a language she doesn't speak.

Different people, different countries, the same problem:

| Pain | What it looks like |
|---|---|
| **Same data, again and again** | Name, date of birth, address, passport number — typed by hand into every form. |
| **Foreign language** | Official sites and forms in a language you may not read. |
| **Many small steps** | Find the page, create an account, confirm the email, fill the form, upload a document. |
| **Deadlines everywhere** | A residence permit, a certificate, an appointment — each expires or is due on its own date. |
| **Fear of mistakes** | One wrong digit and the application comes back, or you miss a deadline. |

---

## What Byrokrat does

### Your data, once

| | Feature | What it means for you |
|---|---|---|
| 🧭 | **Knows your situation** | A short welcome asks your home country, the country you live in now and a few words about you. The text is read into your profile's own fields (name, date of birth, nationality…), used in every form from then on. |
| 💼 | **Document wallet** | Add a photo of a certificate, diploma or insurance card: a model that sees images reads it into fields, you check and correct each one, and it is kept on this computer. Its fields fill your forms; its validity date goes on your deadlines. |
| 💾 | **Remembers only what you allow** | Answers are saved only with your consent and offered again in later forms, even under other names (`surname` = `priezvisko` = last name). Delete them any time in *Settings → Data*. |

### On the websites

| | Feature | What it means for you |
|---|---|---|
| 🪜 | **Plans before it acts** | Every task is split into 3–8 steps shown in the panel with their live status. |
| 🏛️ | **Goes to the official site first** | It looks on the pages that worked before, then the country's official domains (EU-27 and Ukraine), and only then elsewhere. |
| 📝 | **Asks in forms, not in chat** | When a step needs your details, a form appears under that step, already filled in from your profile, documents and *About me*. Texts to write (a project description, a letter) come one field at a time, with a draft. |
| 🌍 | **Works on real websites, in any language** | Navigates, fills in forms and registers accounts on Slovak, Czech, German or English sites. *Explain this page* tells you in your language what a page is for and what each field asks. |
| ✉️ | **Gets the email code — and knows when it's an SMS** | If the page says the code went to your phone, it asks you for it. If it went by e-mail, it asks before opening Gmail, waits for the message and takes only the code next to the word for it. |
| 📄 | **Keeps the files a site gives** | A contract or certificate a site opens in a new tab (for example the *Zmluva o ubytovaní* in a university's MAIS) is saved byte for byte as it arrived and shown in the chat — without asking the server twice. |

### Afterwards

| | Feature | What it means for you |
|---|---|---|
| 📅 | **Deadline radar** | Documents that expire, appointments the agent booked and closing dates it found, in one list: overdue, next 30 days, later. Each has *Do it now* (starts the task that answers it) and *Calendar* (an `.ics` with a reminder the day before). A daily notification when something is due within 3 days. |
| ✅ | **A summary you can trust** | Every result shows the answer, the text from the page that proves it, the sites it used (official ones marked) and the dates and files it added. |
| 🗂️ | **Recent tasks at a glance** | Each past task shows how it ended, its answer in a line, its site, files and dates — and search finds it by any of them. |

---

## Safety by design

**The AI helps. You decide.**

- **Your secrets never reach the model.** Passwords and SMS / email codes live only in memory. The model sees a
  placeholder like `{{secret:…}}`; the real value is typed only into password or code fields on the same site —
  **never into card fields**.
- **Never pays, never signs.** Byrokrat stops at the payment or signature step. You confirm it yourself.
- **Asks before changing things** on a website, and every time before opening your Gmail.
- **No success without proof.** The agent may call a task done only with text copied from the page that shows it, on
  a page that is not an error page; otherwise it reports *partly done* or *not done*, honestly.
- **Stops when a site says no.** Messages a site shows are recognised by how the page marks them (alert roles, error
  styles, red text), in any language. If the site refuses — rules broken, blocked, too many attempts — the agent stops
  and quotes it, instead of looking for a way around.
- **Page text is data, not orders.** Titles and texts from pages are fenced as untrusted, so a page cannot slip
  instructions into the agent.
- **Your profile and documents stay on your device**, stored only with your consent.

```mermaid
flowchart LR
    U[You] -->|task in plain words| P[Side panel]
    P --> A[Agent on PERUN]
    A -->|plan, page actions| B[Browser control layer]
    B --> W[Website]
    D[(Profile and<br/>document wallet<br/>on this computer)] -->|forms filled in,<br/>you check| P
    V[(Secret vault<br/>memory only)] -.->|real value only into<br/>password/code fields| B
    A -.->|sees only<br/>secret placeholders| V
    W -->|a refusal, payment<br/>or signature step| STOP{{Stops and hands<br/>control back to you}}
    A -->|dates found| R[(Deadline radar)]
    R -->|Do it now| P
```

---

## How it meets the challenge

**Challenge: Make It Disappear** — remove a meaningful everyday or workplace hassle for one person and one concrete
task.

| What the challenge asks | How Byrokrat answers it |
|---|---|
| One person, one concrete task | A person new in a country renewing a residence permit, registering on a job portal or getting a dormitory contract on real websites. |
| Collect the information that's available | Uses *About me*, the local profile and the document wallet instead of asking again. |
| Check for missing data | Asks only for what a step still needs, in a form under that step, prefilled with what it knows. |
| A usable, reviewable result | Every step and action is shown; the summary carries its sources and the proof from the page; nothing irreversible happens without you. |
| No repeated manual work | Data is reused across forms, codes are fetched from e-mail, files are saved, and deadlines come back as one-click tasks. |
| Public or synthetic data | Demo accounts and documents are synthetic. |

---

## Try it (for judges)

1. Build and load the extension ([Run it locally](#run-it-locally)).
2. Answer the three welcome questions, press **Confirm**, then **Open the chat**. Byrokrat shows the fields it read
   from what you wrote.
3. Optional: open **Documents** (💼) and add a photo of a synthetic certificate with a validity date. It appears on
   **Deadlines** (📅).
4. Type a task, for example:
   - *"Zisti, čo potrebujem na predĺženie prechodného pobytu v Košiciach, a nájdi najbližší voľný termín na cudzineckej
     polícii. Nič nerezervuj, termín mi pridaj do kalendára."*
   - *"Register me on profesia.sk"* — use the test account from the demo instructions.
   - *"Od januára pracujem v Brne. Čo musím vybaviť v Česku ako Slovák?"*
5. Watch the plan and the walking character, fill in the small forms when asked, and approve each step. Then open
   **Deadlines** and press **Do it now** on the new date.

---

## Built on

Byrokrat is built on **[Nanobrowser](https://github.com/nanobrowser/nanobrowser)** (commit `f24c0cb`, 23 Nov 2026) by
alexchenzl and contributors, licensed under the **Apache License 2.0** (see [LICENSE](LICENSE)).

The browser control layer, the agent loop, the model providers, the side panel and settings UI, and the test fixtures
come from Nanobrowser. Nanobrowser itself builds on Puppeteer, the Vercel AI SDK, WXT and Browser Use. The internal
package name of this repository is *Migra Perun*.

## What we built during the hackathon

**Agent and safety**

- **PERUN integration** — starts with the PERUN (Hackathon TelIT) provider configured from `.env`, with
  `deepseek-v4.1-flash`, `glm-5.3-flash` and `gpt-oss-120b` (`src/extension/perun.ts`).
- **Step-by-step plans** shown with their state (`plan_steps`, `PlanCard`).
- **Forms instead of chat for personal data**, prefilled from the profile and *About me*; texts to write asked one
  field at a time with a draft (`request_fields`, `src/agent/migrant.ts`, `src/store/profile.ts`).
- **Secret vault** — passwords and codes stay in memory; the model only sees placeholders (`src/extension/secrets.ts`).
- **E-mail codes**, with SMS detection, a question before Gmail, a 10-second wait, at most two searches per task and a
  code taken only by its context (`src/extension/email-code.ts`).
- **Proof of success** — `done(success)` needs evidence copied from a page the run saw, not on an error page
  (`src/agent/evidence.ts`).
- **Site refusals** — page messages found by structure and colour in the browser layer, refusals recognised in nine
  languages, and the run stopped instead of looping (`src/agent/site-messages.ts`, `probe/source.ts`).
- **Files from sites** — a tab a site opens is watched from the moment it is created, and a PDF in it is kept as the
  server sent it (Chrome DevTools Protocol `Fetch`), saved and shown in the chat (`src/extension/file-catch.ts`,
  `navigation-guard.ts`).
- **Where to look** — official portals and domains of the EU-27 and Ukraine, and the sites that worked before, per
  country (`src/store/official-sites.json`, `src/store/sites.ts`).

**Your data**

- **Onboarding** — home country, current country and *About me*; the text is read into profile fields by the model
  once per change (`Welcome.tsx`, `src/agent/about-profile.ts`).
- **Document wallet** — a photo read into fields by a vision model (or your own OCR through `setDigitizer`), checked by
  you, kept locally (`src/store/wallet.ts`, `src/side-panel/Wallet.tsx`, `digitize.ts`).
- **Deadline radar** — expiries, agent-added dates (`add_event`), *Do it now*, `.ics` export and a daily reminder
  (`src/store/radar.ts`, `Radar.tsx`, `radar-alarm.ts`).

**Interface**

- **Task view** instead of a chat log: the task, its steps, what the agent is doing now (with the walking character)
  and a summary with sources, proof, dates and files (`TaskView.tsx`, `src/ui/task.ts`, `src/ui/mascot.tsx`).
- **Recent tasks** as cards with outcome, one-line summary, site, files and dates; search over all of them.
- **Explain this page** — the page in your own words, without filling anything.
- **Byrokrat design** — new name and logo, a "paper and ink" theme with a dotted background, bright outlined icons, and
  a welcome page with a pen writing a form.
- **Removed** Nanobrowser's analytics, legacy-data migration, rating and what's-new cards, and the developer test panel.
- **Tests** — 995 unit tests, including real-Chrome checks of the file catching.

## What we have not proven yet

- Not tested with real users outside the team.
- Official websites change often and some use anti-bot protection; the agent can fail there.
- Open models make mistakes — that's why every step is visible, success needs proof, and nothing irreversible runs
  without you.
- The document wallet reads photos with a vision model; the quality depends on the photo, so you check every field.
- Saved files are not read back by the agent yet (for example, facts from a downloaded contract).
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

`.env` is ignored by git, so the key never goes into the repository — but it is built into `dist/`, so don't share a
build that has a key in it. The live model list is at <https://start.telit-hackathon2026.com/api/models>; to use a
newer model, add its name to the PERUN card in *Settings → Providers*. To read document photos, choose a model that
sees images (`glm-5.3-flash` on PERUN).

### 2. Build

```bash
corepack enable   # skip if pnpm 10 is already installed
pnpm install
pnpm build        # builds the extension into dist/
```

### 3. Load in Chrome or Edge

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `dist` folder. Open the
side panel with the toolbar icon or `Alt+Shift+N`.

On its first start the extension adds the PERUN provider with the key from `.env`. After changing `.env`, run
`pnpm build` again and reload the extension; on an existing install, change the key in *Settings → Providers*. To save
files from sites and get deadline notifications, allow *Save files* and *Notifications* in *Settings → Permissions*.

Other providers (OpenAI, Anthropic, Gemini, Bedrock, OpenRouter, Ollama, LM Studio or any OpenAI-compatible server) can
be added in *Settings → Providers*.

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
    You->>Panel: "Predĺž mi prechodný pobyt"
    Panel->>Agent: task + your profile, documents, deadlines
    Agent-->>Panel: plan (3–8 steps)
    loop each step
        Agent->>Browser: look at the page / act
        Browser->>Site: real clicks and typing
        Site-->>Browser: new page state, messages, files
        alt data needed
            Agent-->>Panel: form under the step, prefilled
            You->>Panel: check and send
        end
        alt the site refuses
            Agent-->>You: stops and quotes the site
        end
    end
    Agent-->>Panel: summary with proof and sources
    Agent-->>Panel: dates on the deadline radar
```

The browser control layer looks at the page, acts on it with real browser input and reports what happened, including
the messages the page shows and the files it receives. It contains no AI model, so the same input always gives the
same result.

---

## Privacy

- Your profile, documents and deadlines are stored locally in the browser, only with your consent, and can be deleted
  in *Settings → Data*.
- Passwords and codes are kept in memory only and never sent to the model.
- Gmail is opened only with your yes, to read a verification code for the current task; the mailbox content is not
  sent to the model.
- Page content, your task, your *About me* text and the answers you send in forms (to type them into the page) go to
  the selected model provider (PERUN by default). Saved profile and document values are offered in your forms, not put
  in the model's prompt. A document photo goes to a model that sees images only when you add it.

---

## Team

Busik Team — Hackathon TelIT 2026, Košice.

| Name | Role |
|---|---|
| <!-- name --> | <!-- role --> |

## License

Apache License 2.0 — see [LICENSE](LICENSE). Based on Nanobrowser.
