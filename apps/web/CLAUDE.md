# CLAUDE.md

React 19 + Vite frontend. TypeScript, ESM, Tailwind CSS 4 via `@tailwindcss/vite`.

This package is `apps/web` in the pnpm/turbo workspace rooted two levels up — see the root `CLAUDE.md` for Node/pnpm pinning and workspace-wide commands. The commands below run from this directory; from the repo root, prefix with `pnpm --filter web run` (e.g. `pnpm --filter web run dev`).

## Project map

- `src/components/ui/` — shadcn/ui components (`components.json`: `base-nova` style, `neutral` base color, Lucide icons). Regenerate or add with the `shadcn` CLI rather than hand-rolling a primitive it already covers.
- `src/lib/` — shared helpers, including `cn()` (`clsx` + `tailwind-merge`) that `components/ui` expects for class merging.
- `@/*` resolves to `src/*` (`vite.config.ts` and `tsconfig.app.json`), matching the alias `components.json` assumes.
- `src/index.css` is where Tailwind and its CSS variables are declared; `components.json` points at it.

## Commands

| Command            | What it does                   |
| ------------------ | ------------------------------ |
| `pnpm run dev`     | Start the Vite dev server      |
| `pnpm run build`   | Typecheck (`tsc -b`) and build |
| `pnpm run lint`    | Lint with oxlint               |
| `pnpm run preview` | Serve the built output locally |

## When linting

- oxlint is configured with the `react`, `typescript` and `oxc` plugins (`.oxlintrc.json`), not ESLint.
- `react/only-export-components` allows a constant export alongside a component (`allowConstantExport: true`) — shadcn's own components (e.g. `buttonVariants` beside `Button`) rely on this; don't tighten it without checking those files still pass.
