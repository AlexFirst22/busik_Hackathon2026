<img src="public/logo.png" alt="" width="96" align="right">

# Byrokrat

An AI agent that works in your browser, in a side panel beside the page. It answers questions about pages and carries
out tasks on them: clicking, typing, navigating and reading across the tabs of a conversation.

It runs on the open models of the **PERUN** supercomputer (Hackathon TelIT, TU Košice) through **PerunGate**, an
OpenAI-compatible API. Other providers (OpenAI, Anthropic, Gemini, Bedrock, OpenRouter, Ollama, LM Studio, any
OpenAI-compatible server) can still be added in Settings → Providers.

## PerunGate setup

1. Copy `.env.example` to `.env` and put your PerunGate key in it:

   ```
   WXT_PERUN_API_KEY=sk-...
   WXT_PERUN_BASE_URL=https://api.telit-hackathon2026.com/v1
   WXT_PERUN_MODEL=deepseek-v4.1-flash
   ```

   `.env` is ignored by git, so the key never goes into the repository.

2. Build (below). On its first start the extension adds the provider **PERUN (Hackathon TelIT)** with the models
   `deepseek-v4.1-flash` (default), `glm-5.3-flash` and `gpt-oss-120b`, and the key from `.env`.

The live model list is at https://start.telit-hackathon2026.com/api/models. To use a model that appears later, add its
name to the PERUN card in Settings → Providers.

## Build from source

Prerequisites: [Node.js](https://nodejs.org/) 24 LTS and [pnpm](https://pnpm.io/installation) 10.

```bash
corepack enable # skip if pnpm 10 is already installed
pnpm install
pnpm build      # builds the extension into dist/
```

Load it in Chrome or Edge: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose
the `dist` folder. Open the side panel with the toolbar icon or `Alt+Shift+N`.

After changing `.env`, run `pnpm build` again and reload the extension. The key is only added on the first start of a
fresh install; afterwards change it in Settings → Providers.

## Development

```bash
pnpm dev               # development mode, reloads on changes; load dist/ in Chrome
pnpm zip               # release build as a zip in dist-zip/
pnpm type-check        # check types
pnpm lint              # check code style and import rules
pnpm test              # unit tests
```

**How it works.** The agent sits on top of a browser control layer that looks at the page, acts on it with real browser
input, and reports what happened. It has no AI model in it, so the same input always gives the same result. The agent
asks before changing things on a site unless you allow it.

## License

Apache License 2.0, see [LICENSE](LICENSE).
