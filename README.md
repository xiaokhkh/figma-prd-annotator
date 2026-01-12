# PRD Annotation Generator (Figma Plugin)

Generates PRD-style annotation layers on selected images, frames, or exportable nodes by calling an AI endpoint (with a deterministic mock fallback).

## Requirements

- Node.js 18+
- Figma Desktop app

## Install & Build

```bash
npm install
npm run build
```

Build output:
- `dist/ui/index.html` (UI)
- `dist/code.js` (main plugin code)

## Load in Figma

1. Open Figma Desktop → **Plugins** → **Development** → **Import plugin from manifest**.
2. Select `manifest.json` from this project.
3. Run the plugin from **Plugins** → **Development**.

## Usage

1. Select one or more nodes that can be exported (Rectangle/Frame/Component/Instance/Group, etc.).
2. Run the plugin.
3. Enter prompt, max annotations, and granularity.
4. Click **生成 PRD 标注** to process sequentially.
5. Use **清理标注** to remove existing annotation layers for the current selection.

## Mock AI Server (Optional)

You can run a local mock server that returns deterministic annotations:

```bash
npm run mock:server
```

Then set the endpoint to `http://localhost:8787/annotate` in the UI.

## Project Structure

```
manifest.json
src/
  code.ts
  ui/
    index.html
    main.tsx
    App.tsx
    styles.css
  shared/
    types.ts
    utils.ts
  ui-inline.ts
mock-server/
  server.js
scripts/
  build.mjs
```

## Notes & Limitations

- This plugin creates annotation nodes (pins + text) rather than real Figma Comments.
- Annotation layers do not automatically follow after the target node is moved or resized.
- If the AI endpoint is empty or fails, the plugin uses a deterministic mock response.
