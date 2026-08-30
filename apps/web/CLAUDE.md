# CLAUDE.md

React 19 + Vite frontend. TypeScript, ESM, Tailwind CSS 4 via `@tailwindcss/vite`.

This package is `apps/web` in the pnpm/turbo workspace rooted two levels up — see the root `CLAUDE.md` for Node/pnpm pinning and workspace-wide commands. The commands below run from this directory; from the repo root, prefix with `pnpm --filter web run` (e.g. `pnpm --filter web run dev`).

## Project map

- `src/components/ui/` — shadcn/ui components (`components.json`: `base-nova` style, `neutral` base color, Lucide icons). Regenerate or add with the `shadcn` CLI rather than hand-rolling a primitive it already covers.
- `src/lib/` — shared helpers, including `cn()` (`clsx` + `tailwind-merge`) that `components/ui` expects for class merging.
- `@/*` resolves to `src/*` (`vite.config.ts` and `tsconfig.app.json`), matching the alias `components.json` assumes.
- `src/index.css` is where Tailwind and its CSS variables are declared; `components.json` points at it.

## Commands

| Command                 | What it does                     |
| ----------------------- | -------------------------------- |
| `pnpm run dev`          | Start the Vite dev server        |
| `pnpm run build`        | Typecheck (`tsc -b`) and build   |
| `pnpm run lint`         | Lint with oxlint, type-aware     |
| `pnpm run prettier`     | Format the repo (writes)         |
| `pnpm run format:check` | Check formatting without writing |
| `pnpm run preview`      | Serve the built output locally   |

## When linting

- oxlint is configured with the `react`, `typescript`, `oxc`, `unicorn` and `import` plugins (`.oxlintrc.json`), not ESLint. `options.typeAware: true` enables rules needing real type information (e.g. `typescript/no-floating-promises`), backed by the `oxlint-tsgolint` devDependency rather than `tsc` — oxlint calls this mode experimental.
- `react/only-export-components` allows a constant export alongside a component (`allowConstantExport: true`) — shadcn's own components (e.g. `buttonVariants` beside `Button`) rely on this; don't tighten it without checking those files still pass.
- `react/react-in-jsx-scope` is off: this project uses the automatic JSX runtime (`"jsx": "react-jsx"` in `tsconfig.app.json`), so no `React` import is ever in scope, and the rule's premise doesn't hold here.
- `import/no-unassigned-import` allows `**/*.css`: a side-effect CSS import (`import './index.css'`) has nothing to assign.
- Formatting is entirely Prettier's job (`.prettierrc`, matching `apps/api`'s) — oxlint owns no stylistic rules.
