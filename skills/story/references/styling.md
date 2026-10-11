# Story styling contract

Every assembled page inlines `assets/story.css` and has a single light fallback theme. It has no network dependency or dark-mode media query. A reader can replace the theme without editing a generated page: set the following properties on the root `<html>` element, either in its inline style or in a stylesheet injected at document start.

| Reader property | Meaning | Default |
|---|---|---|
| `--story-background` | page background | `#fbfaf6` |
| `--story-surface` | panels and figures | `#f1ede4` |
| `--story-text` | main text | `#24211c` |
| `--story-muted` | secondary text | `#6c665b` |
| `--story-link` | citation and navigation links | `#1d5c87` |
| `--story-border` | separators | `#dcd5c7` |
| `--story-accent` | labels and emphasis | `#9b3d1c` |
| `--story-on-accent` | text on accent | `#ffffff` |
| `--story-focus` | keyboard focus outline | `#1d5c87` |
| `--story-font-body` | reading face | Charter, Iowan Old Style, Palatino, Georgia, serif |
| `--story-font-ui` | controls and labels | system UI sans-serif |
| `--story-text-size` | reading size | `1.0625rem` |
| `--story-line-height` | reading leading | `1.62` |
| `--story-content-width` | narrative measure | `38rem` |

Pages **never declare** a `--story-*` property. Their stylesheet reads each token through a private alias, for example `--bg: var(--story-background, #fbfaf6)`, and styles elements with the alias. A reader setting tokens on `body` will not override aliases resolved on `:root`; set them on `<html>`. No page source may declare tokens, a `<style>` element, or an external stylesheet.

The verdict colours (`pass`, `fail`, `blocked`) and conflict colour, including their chart marks, belong to the page, not the reader token vocabulary. Tints mix with `--bg` to remain legible under a reader theme; readers should check contrast for their own replacements. Inline CSS lets the page work offline even in readers that block sibling files. mdhere currently reads the pages but does not yet supply theme overrides; its active-theme integration remains to be checked when supported.
