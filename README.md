# Dualogue

A lightweight, dual-pane AI text editor with multi-preset workflow management.

![Dualogue Demo](promo.gif)

Dualogue is a desktop application (Tauri + React) that streamlines AI-assisted text transformation. Write in the left pane, send to your LLM API of choice, and instantly see the processed result in the right pane with markdown rendering.

## Key Features

- 10 customizable presets – store different API configurations, system prompts, and processing pipelines
- Fast preset switching – use Ctrl/Cmd + 0-9 to instantly change workflows
- Pre/post-processing hooks – wrap inputs and outputs with custom templates for consistent formatting
- Persistent state – each preset remembers its input/output across sessions
- Cross-platform – run as a native desktop app (Windows/macOS/Linux) or web app
- Privacy-first – all settings stored locally; your API keys never leave your machine

## Use Cases

- Content rewriting with different tones (formal, casual, technical)
- Multi-language translation workflows
- Code documentation generation
- Grammar correction and style polishing
- Batch text processing with templated prompts

## Quick Start

```bash
# Install dependencies
npm install

# Run in development
npm run dev

# Build desktop app
npm run tauri:build
```

Requires an OpenAI-compatible API endpoint (OpenRouter, local LLMs, etc.). Configure your API key in Settings.
