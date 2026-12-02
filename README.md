<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/DrawDesign.svg">
  <img alt="DrawDesign" src="./public/DrawDesign.svg" width="96">
</picture>

# DrawDesign

**A free, private, hand-drawn whiteboard for diagrams, wireframes, and ideas.**

[![Live Demo](https://img.shields.io/badge/Open-Live_Demo-0891b2?style=for-the-badge)](https://drawdesign.vercel.app/)
[![React](https://img.shields.io/badge/React-19-087ea4?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![License](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](./LICENSE)

[![GitHub Stars](https://img.shields.io/github/stars/lokeshazad10/DrawDesign?style=for-the-badge&logo=github&label=Stars)](https://github.com/lokeshazad10/DrawDesign/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/lokeshazad10/DrawDesign?style=for-the-badge&logo=github&label=Forks)](https://github.com/lokeshazad10/DrawDesign/forks)

<a href="https://drawdesign.vercel.app/">
  <img alt="DrawDesign Sketchboard preview" src="./docs/images/screenshot.png">
</a>

</div>

## What you can do

Sketchboard is a fast, local-first canvas with no account or sign-up required.

| | |
| --- | --- |
| **Draw freely** | Rectangles, diamonds, ellipses, arrows, lines, freehand strokes, and text |
| **Fine-tune** | Stroke, fill, width, style, roughness, corner radius, opacity, fonts, and size |
| **Arrange** | Move, resize, select, duplicate, copy, cut, paste, reorder, and delete |
| **Add images** | Insert from the toolbar or drag and drop image files onto the canvas |
| **Navigate** | Infinite canvas, pan, pinch zoom, zoom controls, fit-to-content, and optional grid |
| **Stay productive** | 200-step undo/redo history, tool lock, keyboard shortcuts, and touch/pen support |
| **Keep control** | Autosave locally, save/open board files, and export only what you need |

## Preview

The app provides two routes:

- [`/`](https://drawdesign.vercel.app/) opens **Sketchboard**, the drawing workspace.
- [`/website/`](https://drawdesign.vercel.app/website/) opens the responsive **DrawDesign website**.

## Drawing tools

| Tool | Shortcut | Tool | Shortcut |
| --- | --- | --- | --- |
| Select | `V` / `1` | Line | `L` / `6` |
| Hand | `H` | Freehand | `P` / `7` |
| Rectangle | `R` / `2` | Text | `T` / `8` |
| Diamond | `D` / `3` | Eraser | `E` / `0` |
| Ellipse | `O` / `4` | Keep tool active | `Q` |
| Arrow | `A` / `5` | Keyboard help | `?` |

Hold **Shift** while drawing for constrained shapes or 15-degree line snapping.

## Save, open, and export

- **Local autosave:** The current board is stored in browser local storage.
- **Board files:** Save and reopen `.json` board files from the menu.
- **Images:** Insert an image or drag a file onto the board. Image data is stored in IndexedDB.
- **PNG:** Download at 1x, 2x, or 3x scale, with or without a background.
- **SVG:** Download a scalable vector export.
- **Clipboard:** Copy the rendered PNG directly to the clipboard.
- **Selection export:** Choose **Selected objects only** to export the current selection.

> Board files and images remain in the browser. DrawDesign does not upload board content to a server.

## Keyboard shortcuts

| Action | Windows/Linux | macOS |
| --- | --- | --- |
| Undo / redo | `Ctrl+Z` / `Ctrl+Shift+Z` | `Cmd+Z` / `Cmd+Shift+Z` |
| Copy / cut / paste | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | `Cmd+C` / `Cmd+X` / `Cmd+V` |
| Duplicate | `Ctrl+D` | `Cmd+D` |
| Select all | `Ctrl+A` | `Cmd+A` |
| Export | `Ctrl+Shift+E` | `Cmd+Shift+E` |
| Toggle grid | `Ctrl+'` | `Cmd+'` |
| Zoom in / out | `Ctrl++` / `Ctrl+-` | `Cmd++` / `Cmd+-` |
| Reset zoom | `Ctrl+0` | `Cmd+0` |
| Zoom to fit | `Shift+1` | `Shift+1` |
| Pan | Hold `Space` and drag | Hold `Space` and drag |
| Nudge | Arrow keys | Arrow keys |
| Nudge 10 px | `Shift+Arrow` | `Shift+Arrow` |
| Bring forward / backward | `Ctrl+]` / `Ctrl+[` | `Cmd+]` / `Cmd+[` |
| Delete selection | `Delete` / `Backspace` | `Delete` / `Backspace` |

Open the full shortcut reference inside Sketchboard with `?`.

## Tech stack

- **React 19** and **JavaScript ES modules**
- **Vite 8** with multi-route static builds
- **Tailwind CSS 4**
- **Rough.js** for hand-drawn rendering
- **Lucide React** for interface icons
- **IndexedDB** for image persistence
- **Node.js test runner**, **jsdom**, and **`@napi-rs/canvas`**
- **ESLint 10**

## Requirements

- Node.js `22.22.2+` on Node 22, `24.15.0+` on Node 24, or `26.0.0+`
- npm
- Git for cloning
- A modern browser

## Local development

```powershell
git clone https://github.com/lokeshazad10/DrawDesign.git
cd DrawDesign
npm ci
npm run dev
```

Vite prints the local URL, normally `http://localhost:5173`.

- Sketchboard: `http://localhost:5173/`
- Website: `http://localhost:5173/website/`

## Available scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Create the production build in `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run ESLint |
| `npm test` | Run the Node.js unit tests |

## Testing

```powershell
npm test
npm run lint
npm run build
```

The tests cover element geometry, hit testing, rendering, image handling, and PNG/SVG exports.

For optional rendered test output:

```powershell
New-Item -ItemType Directory -Force test-output
$env:DRAWDESIGN_TEST_OUT = "test-output"
npm test
```

See [`.env.example`](./.env.example) for details. The test runner does not automatically load environment files.

## Project structure

```text
src/
├── app/                    # Route selection, board shell, global shortcuts
├── features/
│   ├── website/            # DrawDesign landing page
│   ├── board/              # Canvas, tools, properties, and board state
│   ├── export/             # PNG, SVG, and clipboard export dialog
│   └── help/               # Shortcut reference
├── shared/                 # Hooks, file helpers, and shared UI
├── main.jsx
└── styles.css

tests/                      # Node.js unit tests
public/                     # Icons, fonts, sitemap, and robots.txt
docs/images/                # README and website preview assets
```

## Roadmap

- Real-time collaboration
- Arrow binding to shapes
- Shape grouping
- Shareable board links
- Reusable shape libraries

These ideas are proposals, not committed release dates.

## Contributing

Bug reports, feature requests, documentation, tests, code, design, accessibility improvements,
and translations are welcome.

Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening an issue or pull request.
For security issues, follow [SECURITY.md](./SECURITY.md).

## Community and support

- [Report a bug or request a feature](https://github.com/lokeshazad10/DrawDesign/issues)
- Email: [lokeshazad6@gmail.com](mailto:lokeshazad6@gmail.com)
- [Read the Code of Conduct](./CODE_OF_CONDUCT.md)
- [View the MIT License](./LICENSE)

## License

DrawDesign and Sketchboard are distributed under the [MIT License](./LICENSE).
