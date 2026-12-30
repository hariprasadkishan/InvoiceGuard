---
name: "InvoiceGuard - Swiss Editorial Enterprise"
description: "Swiss Modernism, editorial minimalism, warm off-white paper surfaces, charcoal typography, and restrained dark navy accents for enterprise invoice extraction and verification."
---

## Overview

InvoiceGuard is an AI-powered invoice extraction and verification platform built for accounts payable teams. The interface follows Swiss Modernism and editorial minimalism: warm off-white backgrounds (`#F4F3EF`, `#FAF9F6`), crisp white document surfaces (`#FFFFFF`), charcoal ink (`#1A1A1A`), restrained dark navy primary accents (`#1B2A4A`), and thin architectural hairline dividers (`#E2E0D8`).

Hierarchy comes from deliberate whitespace, strong grid alignment, and Neue Montreal typography (substituted via Google Fonts with `DM Sans` at weights `400` and `500`) with `tabular-nums` for all financial figures. Decorative gradients, glassmorphism, heavy drop shadows, rounded status pills, and coloured status dots are strictly avoided. Statuses use calm editorial text treatments (`Verified` in muted green, `Duplicate detected` in muted red, `Needs review` in muted amber, `Pending` in neutral grey) with thin vertical colour markers only where helpful.

## Colors

- **Backgrounds & Surfaces:** Warm off-white canvas (`#F4F3EF`), primary workspace (`#FAF9F6`), secondary navigation (`#EFEEE9`), and crisp white document/input surfaces (`#FFFFFF`).
- **Ink & Dividers:** Charcoal primary text (`#1A1A1A`), muted stone secondary text (`#52524E`), and thin architectural dividers (`#E2E0D8`).
- **Primary & Rail:** Restrained dark navy (`#1B2A4A`) for primary actions and active accents; deep charcoal (`#1C1E22`) for the far-left navigation rail.
- **Semantic Status (Editorial Text & Thin Vertical Markers):** Muted green (`#246A52`) for `Verified`, muted amber (`#8F5B14`) for `Needs review`, muted red (`#A63A3A`) for `Duplicate detected`, and neutral grey (`#52524E`) for `Pending`.

```yaml
colors:
  rail-surface: "#1C1E22"
  on-rail-surface: "#F4F3EF"
  rail-active: "#2D3036"
  verified: "#246A52"
  on-verified: "#FFFFFF"
  verified-container: "#EBF3EF"
  on-verified-container: "#1B523F"
  warning: "#8F5B14"
  on-warning: "#FFFFFF"
  warning-container: "#F7F0E4"
  on-warning-container: "#6E440C"
  light:
    primary: "#1B2A4A"
    on-primary: "#FFFFFF"
    primary-container: "#24365C"
    on-primary-container: "#E6EAF2"
    secondary: "#52524E"
    on-secondary: "#FFFFFF"
    secondary-container: "#EAE8E1"
    on-secondary-container: "#1A1A1A"
    error: "#A63A3A"
    on-error: "#FFFFFF"
    error-container: "#F7EBEB"
    on-error-container: "#7A2626"
    background: "#F4F3EF"
    on-background: "#1A1A1A"
    surface: "#FAF9F6"
    surface-dim: "#EFEEE9"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EFEEE9"
    surface-container: "#FAF9F6"
    surface-container-high: "#F4F3EF"
    surface-container-highest: "#FFFFFF"
    on-surface: "#1A1A1A"
    surface-variant: "#EAE8E1"
    on-surface-variant: "#52524E"
    outline: "#C8C5BC"
    outline-variant: "#E2E0D8"
    inverse-surface: "#1C1E22"
    inverse-on-surface: "#F4F3EF"
    inverse-primary: "#C4CEE0"
  dark:
    primary: "#C4CEE0"
    on-primary: "#141821"
    primary-container: "#24365C"
    on-primary-container: "#E6EAF2"
    secondary: "#B8B6AF"
    on-secondary: "#1C1E22"
    secondary-container: "#2D3036"
    on-secondary-container: "#EAE8E1"
    error: "#E08B8B"
    on-error: "#4A1212"
    error-container: "#5C1C1C"
    on-error-container: "#F7EBEB"
    background: "#141517"
    on-background: "#F4F3EF"
    surface: "#191A1D"
    surface-dim: "#141517"
    surface-bright: "#26282D"
    surface-container-lowest: "#111214"
    surface-container-low: "#1E2024"
    surface-container: "#222428"
    surface-container-high: "#282A2F"
    surface-container-highest: "#2F3238"
    on-surface: "#F4F3EF"
    surface-variant: "#2F3238"
    on-surface-variant: "#B8B6AF"
    outline: "#494C54"
    outline-variant: "#32353B"
    inverse-surface: "#F4F3EF"
    inverse-on-surface: "#1A1A1A"
    inverse-primary: "#1B2A4A"
```

## Typography

**Neue Montreal** (rendered via Google Fonts fallback **DM Sans** when Neue Montreal is not locally installed) is the single typeface across the entire application: Regular (`400`) as the primary weight for body text, table cells, and large editorial figures, and Medium (`500`) for section headings and navigation/form labels. Monospace is omitted in favour of proportional `tabular-nums` alignment for financial amounts, dates, and invoice identifiers.

```yaml
typography:
  display-lg:
    fontFamily: "DM Sans"
    fontSize: 36px
    fontWeight: 400
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "DM Sans"
    fontSize: 28px
    fontWeight: 400
    lineHeight: 34px
    letterSpacing: -0.3px
  headline-lg:
    fontFamily: "DM Sans"
    fontSize: 24px
    fontWeight: 500
    lineHeight: 32px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "DM Sans"
    fontSize: 18px
    fontWeight: 500
    lineHeight: 26px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "DM Sans"
    fontSize: 15px
    fontWeight: 500
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "DM Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "DM Sans"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "DM Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop-first three-zone architecture:
1. **Far-left dark charcoal icon rail** (`56px` wide, flush or cleanly framed against the workspace).
2. **Secondary navigation panel** (`240px` wide on warm stone `#EFEEE9`, separated by a `1px` vertical hairline `#E2E0D8`).
3. **Main workspace** (fluid warm off-white `#FAF9F6` canvas with generous `24px`–`32px` padding, strong grid alignment, and minimal container nesting).

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

Surfaces are flat and structured using `1px` hairline borders (`#E2E0D8`) and subtle tonal shifts (`#FAF9F6` vs `#FFFFFF` vs `#EFEEE9`). Glassmorphism, frosted blur, neumorphic highlights, and heavy drop shadows are prohibited. Only the physical invoice document preview may carry a subtle paper shadow (`0 2px 8px rgba(26, 26, 26, 0.06)`).

## Shapes

Crisp, architectural corner radii: `2px`–`6px` for inputs, buttons, and table containers, and `8px` for outer window frames. Avoid large `16px`–`24px` rounded rectangles and `rounded-full` status pills.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 6px
  lg: 8px
  xl: 8px
  2xl: 8px
  full: 9999px
```

## Motion & Micro-interaction

Quiet, immediate state transitions (`120ms ease-out`) on hover and focus.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Calm, precise, editorial, and administrative.
- **Capitalisation:** Sentence case for headings, table headers, status labels, and action labels. Avoid unnecessary uppercase labels.
- **Financial Formatting:** Currency uses `$12,480.50` with `tabular-nums`; invoice IDs use `INV-2026-XXXX` in regular proportional type with `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in `components/`. Each file contains the canonical, styled HTML components with `<!-- COMPONENT: name -->` comment markers.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Searchbar** → `@components/searchbar.html` — `searchbar-standard`, `searchbar-with-suggestions`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
