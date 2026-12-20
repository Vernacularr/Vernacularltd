# Vernacular design system (screens)

Source of truth: the Figma file "Vernacular handoff (official)", Brand Guidelines page. This file records what applies to product screens such as /team. If the two disagree, Figma wins.

## Colour
- Primary: Eerie Black `#171715`, White `#FFFFFF`, Alabaster `#F2EEE3`, Orange `#F75115`.
- Extended: Golden Yellow `#FDC319`, Cyan `#10D1EB`, Green `#07A11C`, Electric Purple `#925CF8`, Electric Blue `#025BE0`.
- Proportion: black and white lead, Alabaster supports, Orange is the primary selective accent, extended colours only in small amounts. Never exceed 3 brand colours per surface or give every colour equal weight.
- Text on yellow or cyan is black. Text on orange, purple, blue or green is white.
- Interface states use the brand colour scales: light tints for fills, deep shades for text. In /team:
  - pending / in progress: `#FFF3D1` on `#654E0A`
  - approved / sent / replied: `#CCDEF9` on `#013786`
  - paid / won: `#BFF4C6` on `#046111`
  - rejected / overdue: `#FDDCD0` on `#94310D`
  - new: Orange `#F75115` marker / bold ink
- Error and destructive text: orange shade `#C64111`.

## Surfaces & Patterns
- **Always use the exact official 16-piece Vernacular pattern unit (`145×209`, `16×6` grid from `src/team/covers.js` / `src/effects/patterns.js`, defined as `--pat-dark` and `--pat-alabaster` in `src/team/team.css`) applied tone-on-tone—never hand-draw a custom grid or multi-colour checkerboard.**
  Why: arbitrary rectangular grids break Vernacular's brand geometry and fail Figma's tone-on-tone / max-3-colours rules.
  <!-- 2026-12-19: "this is not vernacular pattern" -->
- **Stepped brand marks (e.g., the boot loader) must use the exact 4-piece `STEP` proportions from `src/team/covers.js` (`60×48` grid: `10, 12, 24, 14` wide × `12` high) in Eerie Black and Orange—never multi-colour rainbow blocks.**

## Type
- Outfit only (Regular 400 for body, Medium 500 for emphasis, Semibold 600 for subheadings, Bold 700 for headlines). KK-Topo is for expressive marketing only, never UI.
- Sentence case everywhere. No all-caps headings, no mixed cases.
- Headings: 90–100% leading, -2 to -4% tracking. Subheadings: 100–110%. Body: 140–150%, about -1% tracking.
- Left-aligned.

## Logo
- Wordmark: black on white or Alabaster, white on black, white on orange. Never under 40px tall on screen, with lowercase `"e"` clearspace on all sides.

## /team specifics
- **Navigation uses the Command `60px` sticky Eerie Black (`#171715`) top navigation bar (`40px` white wordmark, single-row links with a `2.5px` Orange `#F75115` active underline, mobile slide-over drawer with dimmed backdrop at `≤ 1100px`) over a full-width (`max-width: 1360px`) light canvas—never a permanent left sidebar.**
  Why: wide tables (`Team access`, `Payment requests`) and split editors (`Invoices`, `Articles`, `Links`) need full horizontal width without losing `240px` to a rail.
  <!-- 2026-12-19: "I prefer command" / "looks good push" -->
- **Page headers & filter bars use the Studio Dark command chrome (`.tm-chrome` + `.tm-well`)**: a compact Eerie Black (`#171715`) band textured with `--pat-dark` carrying the page title, live count/summary, actions, and a recessed `#22221F` command well with borderless search, Alabaster (`#F2EEE3`) active filter tabs, and `@base-ui/react` origin-aware filter popovers (`FilterPopover`, `DateRangePopover` in `src/team/Filters.jsx`) above an uncluttered pure white working surface. Never expose raw bordered `<select>` or `mm/dd/yyyy` `<input type="date">` boxes in toolbars.
  Why: separates controls from data, eliminates the boxed "AI CRUD" feel, and gives `/team` an unmistakable Vernacular studio identity.
  <!-- 2026-12-20: "see this boxes and all is what makes the design even look more ai... i like studio dark can this across team ui" -->
- **Detail and editor panels (`.tm-panel`) always render as right-hand overlay sheets with a dimmed clickable backdrop (`Esc` to close)—never as a 3rd grid column that squeezes the main table.**
  Why: squeezing `<main>` wraps header actions, breaks filter tab bars, and triggers horizontal table overflow.
- **Sign-in uses a two-zone white card (`8px` radius, `1px` `#E4E0D5` border) on an Alabaster (`#F2EEE3`) stage with `--pat-alabaster`, an Eerie Black top strip (`--pat-dark`, `40px` white wordmark linked to `/`), a password Show/Hide toggle, and an Orange (`#F75115`) primary CTA (`#C64111` hover).**
  Why: matches the Command portal chrome and Figma's approved White-on-Orange pairing while providing a calm, zero-scrollbar (`100dvh`) entry screen.
  <!-- 2026-12-19: "I prefer command" / "looks good push" -->
- **Primary action buttons on `/team` light surfaces (`.tm-btn-dark`) use solid Orange `#F75115` with white text (`#C64111` hover), one primary button per view.**
  Why: gives every screen one unmistakable primary action on the light Command canvas.
  <!-- 2026-12-19: "I prefer command" / "looks good push" -->
- **Team permissions (`TeamAccess.jsx`) render as compact role-chip summary rows (`0px` overflow) with a grouped slide-over permissions drawer—never a multi-column checkbox matrix.**
  Why: 10+ permission columns overflow desktop viewports and leave unlabeled checkboxes when `<thead>` hides on mobile.
- Data sits flat on white: a `1.5px` black rule under column names, hairlines between rows. No cards, no tinted header rows.
- Status is a word with a brand-colour square: filled while live, hollow once closed. Pending is yellow, approved/sent/replied blue, paid/won green, new/overdue orange. Rejected is a hollow square with orange-shade text. No pastel pills.
- Kinds are plain words. Colour is kept for status and attention. Filter tabs are underlined in black. Focus rings are orange.
- Corners are crisp on the 8px scale (`4px` on controls, inputs, tags, and markers; `8px` max on framed cards/previews; no pill inputs).
- Interaction craft: `:active { transform: scale(0.97) }` with `cubic-bezier(0.23, 1, 0.32, 1)`, hover effects gated behind `@media (hover: hover) and (pointer: fine)`, and `prefers-reduced-motion` support on every transition/animation.
