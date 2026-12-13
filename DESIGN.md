---
version: alpha
name: Citron Cadre
description: "A gym-floor-at-night iOS style: charcoal-black canvas, heavy uppercase grotesk headlines in pure white, and exactly one voltage — a neon citron yellow-green that appears as the round arrow button, the full-width CONTINUE capsule, a 1.5pt outline on the one card that matters, and concentric plate rings. Everything else is quiet graphite."
colors:
  primary: "#E3FF1F"
  accent: "#E3FF1F"
  dark:
    canvas: "#0C0C0D"
    surface: "#1B1B1D"
    raised: "#262629"
    hairline: "#303034"
    citron: "#E3FF1F"
    citron-wash: "#E3FF1F24"
    on-citron: "#0C0C0D"
    ink: "#FFFFFF"
    text: "#E9E9EC"
    secondary: "#A9A9AF"
    tertiary: "#6C6C73"
typography:
  hero: { fontFamily: SF Pro, fontSize: 58px, fontWeight: 800, lineHeight: 0.92, letterSpacing: -2.2px }
  figure: { fontFamily: SF Pro, fontSize: 50px, fontWeight: 800, lineHeight: 1.0, letterSpacing: -1.8px }
  card-title: { fontFamily: SF Pro, fontSize: 42px, fontWeight: 800, lineHeight: 0.94, letterSpacing: -1.2px }
  screen-title: { fontFamily: SF Pro, fontSize: 28px, fontWeight: 800, lineHeight: 1.05, letterSpacing: -0.5px }
  section: { fontFamily: SF Pro, fontSize: 17px, fontWeight: 800, lineHeight: 1.1, letterSpacing: -0.1px }
  eyebrow: { fontFamily: SF Pro, fontSize: 11.5px, fontWeight: 700, lineHeight: 1.0, letterSpacing: 1.3px }
  row-title: { fontFamily: SF Pro, fontSize: 16px, fontWeight: 600, lineHeight: 1.25 }
  row-value: { fontFamily: SF Pro, fontSize: 16px, fontWeight: 800, lineHeight: 1.2 }
  body: { fontFamily: SF Pro, fontSize: 16.5px, fontWeight: 400, lineHeight: 1.4 }
  button: { fontFamily: SF Pro, fontSize: 16px, fontWeight: 700, lineHeight: 1.0, letterSpacing: 0.6px }
  meta: { fontFamily: SF Pro, fontSize: 12.5px, fontWeight: 400, lineHeight: 1.3 }
  tab: { fontFamily: SF Pro, fontSize: 10.5px, fontWeight: 600, lineHeight: 1.0 }
rounded:
  code-tile: 12px
  poster: 12px
  note: 18px
  card: 22px
  pill: 9999px
  arrow: 9999px
spacing:
  margin: 20px
  card-padding: 18px
  card-gap: 12px
  section-gap: 28px
  row-padding: 13px
  cta-height: 58px
  arrow-size: 64px
  progress-height: 4px
---

## Project overrides

- **Target surface**: Responsive dark 2D web strategy game UI (*Horrible Dorm: Reaction* — Desktop `1280x720+` and Mobile Portrait `390x844` with safe-area insets), rendered over a live HTML5 Canvas world without obscuring the center playfield.
- **CJK Typography & Minimum Size Floor**: Uses local system geometric/neo-grotesque sans stacks (`PingFang SC`, `Hiragino Sans GB`, `Microsoft YaHei UI`, `Inter`, `system-ui`), translating display voice via `800-900` headline weight and scale contrast; all CSS `font-size` values are strictly `>= 12px` (overriding the `10.5px` / `11.5px` iOS micro tokens to pass repository UI legibility invariants).
- **Required Token Aliases**: `styles/base.css` preserves `--ink-1000`, `--paper`, `--lamp`, `--aqua`, `--coral`, `--font-sans`, and `--font-mono` mapped to Citron Cadre (`--ink-1000: #0C0C0D`, `--paper: #FFFFFF`, `--lamp: #E3FF1F`), alongside `--surface: #1B1B1D`, `--surface-raised: #262629`, `--hairline: #303034`, and `--on-citron: #0C0C0D`.
- **Gameplay Semantic Exception**: Neon Citron (`#E3FF1F`) is the sole UI chrome, CTA, focus outline, and active selection accent (kept below ~10% viewport coverage); restrained semantic gameplay accents remain strictly for in-game distinction: reagent/coolant (`#5EF2D6`), breach/danger/defeat (`#FF5A52`), and facility/nightmare elemental tokens defined by `src/content/`.

# Design System: Citron Cadre (iOS)

All dimensions are iOS points (front matter writes `px`; 1px = 1pt). Reference device: iPhone 17 Pro, 402pt wide. Dark is the only mode.

## 1. Visual Theme & Atmosphere

Citron Cadre looks like a strength gym with the house lights down: a charcoal-black room (`#0C0C0D`), graphite equipment, and one strip of neon. The canvas is never pure black and never blue-tinted — it is a warm, neutral near-black that lets white type feel like chalk on rubber flooring.

The signature is **one voltage**. Neon citron (`#E3FF1F`) is the only chromatic colour in the product and it always means *go*: the 64pt round arrow button with a quiet label sitting to its left, the full-width uppercase CONTINUE capsule, the 1.5pt outline on today's workout card, the last bar of a chart. Text on citron is always canvas-black, never white.

Headlines are **SF Pro heavy, uppercase, tightly tracked**, stacked in two short lines (`LOWER / POWER`) like a poster on a rack. Everything explanatory drops to regular-weight sentence case in soft greys.

The second motif is the **plate**: concentric citron rings, cropped by card and hero edges, standing in for photography — a head-on bumper plate on the cover, a five-ring corner mark on the today card, a three-ring glyph beside the wordmark.

**Key Characteristics:**
- Near-black canvas `#0C0C0D`; graphite cards `#1B1B1D`, no borders, no shadows
- Single accent: neon citron `#E3FF1F`, with canvas-black content on top
- Heavy uppercase white headlines, tracking −0.5 to −2.2, two stacked lines
- Label + 64pt citron arrow circle as the primary action; 58pt citron capsule for onboarding
- Concentric plate rings (3–7 rings, 2–5pt stroke) cropped off-edge

## 2. Color Palette & Roles

### Voltage
- **Citron** `#E3FF1F`: primary action fill, today marker, the one outlined card, completed checkmarks, positive deltas, the latest chart bar, selected tab.
- **Citron wash** `#E3FF1F` at 14%: delta chip background only.
- **On-citron** `#0C0C0D`: every glyph and label sitting on citron.

### Graphite surfaces
- **Canvas** `#0C0C0D` — the room. Tab bar shares it, separated by a 0.5pt hairline.
- **Surface** `#1B1B1D` — cards, segmented control track.
- **Raised** `#262629` — meta pills, code tiles, inactive chart bars, ring tracks.
- **Hairline** `#303034` (0.5pt) — row separators inset to the text edge, chart gridlines.

### Type greys
- **Ink** `#FFFFFF`: headlines, row titles, numerals.
- **Text** `#E9E9EC`: body and coach copy.
- **Secondary** `#A9A9AF`: units, supporting lines.
- **Tertiary** `#6C6C73`: eyebrows, timestamps, axis labels, unselected tabs.

Contrast: Ink on Canvas 19.4:1; on-citron on Citron 17.1:1; Secondary on Surface 7.3:1. Tertiary is metadata only.

## 3. Typography & Hierarchy

| Role | Font | Size | Weight | Tracking | Use |
|---|---|---|---|---|---|
| Hero | SF Pro | 58pt | 800 | −2.2 | Workout name on detail, uppercase, 2 lines |
| Figure | SF Pro | 50pt | 800 | −1.8 | Lead stat numeral; unit SF 18/600 secondary |
| Card Title | SF Pro | 42pt | 800 | −1.2 | Today card workout name |
| Screen Title | SF Pro | 28–30pt | 800 | −0.5 | Uppercase page title, one line |
| Section | SF Pro | 15–17pt | 800 | −0.1 | Uppercase group heads in white |
| Eyebrow | SF Pro | 11.5pt | 700 | +1.3 | Uppercase context line, tertiary or citron |
| Row Title | SF Pro | 16pt | 600 | 0 | Exercise and lift names |
| Row Value | SF Pro | 16–19pt | 800 | 0 | `5 × 3`, `235 lb`, monospaced digits |
| Body | SF Pro | 15–16.5pt | 400 | 0 | Coach notes, onboarding copy |
| Button | SF Pro | 16pt | 700 | +0.6 | Uppercase capsule label |

Principles: uppercase is reserved for names and titles — never body copy. Heavy weight and negative tracking go together; eyebrows are the only positively tracked text. Use `×` (not `x`) in set schemes.

## 4. Component & Surface Craft

- **Arrow circle**: 64pt citron circle (52pt inside cards), `arrow.right` semibold at 36% of the diameter in canvas-black, glow `citron 28% / r18 / y6`. Always preceded by a white 17pt semibold label, right-aligned.
- **CTA capsule**: full width, 58pt tall, citron, uppercase 16pt bold label in canvas-black. One per screen.
- **Today card**: Surface, 22pt continuous radius, 20pt padding, 1.5pt citron outline at 85%. Citron eyebrow → two-line card title → meta pills → coach line with Start + arrow. A five-ring plate mark is cropped off the top-right corner.
- **Crew poster**: 100×126 (centre 122×148), 12pt radius, tinted gradient, white bust silhouette, bottom black scrim, heavy two-line name; 1pt white 22% stroke. Only the centre poster may use citron for its second line.
- **Code tile**: 42pt rounded square (12pt radius), Raised with a white heavy code (`B1`); the session's lead lift gets a citron tile.
- **Tab bar**: canvas-coloured, 0.5pt top hairline, four items; selected glyph and label in citron, the rest tertiary. No pill, no blur.

## 5. Layout, Spacing & Rhythm

- Screen margin 20pt; card padding 18–20pt; card gap 12pt; section gap 26–30pt.
- List rows: 12–14pt vertical padding, hairline inset 56pt so it starts under the text, never under the tile or avatar.
- Detail hero is 330pt tall, bleeds under the status bar and dissolves into the canvas through a bottom gradient — no hard edge.
- Sticky action bar: solid canvas with a 32pt clear-to-canvas fade above it (list rows never show through the labels), single-line context on the left, label + arrow circle on the right.

## 6. Data, Media & Interactive States

- **Bars**: 8 columns, 10pt gaps, 6pt top radius, Raised fill; only the latest column is citron and carries a citron value label. Three 0.5pt hairline gridlines, no y-axis.
- **Rings**: 5pt stroke, Raised track, citron progress with round cap, starting at 12 o'clock.
- **Deltas**: `arrow.up.right` + value in citron; a decline is shown in Secondary grey — never red.
- **Week strip**: done = Raised circle with citron check; today = solid citron circle with black date; upcoming = hairline ring; rest day = bare tertiary numeral.
- **Pressed**: scale 0.97 and citron dims to 85%. **Disabled**: Raised fill with tertiary label.

## 7. Do's & Don'ts

**Do**
- Keep citron to things you can tap or things that are happening *now*.
- Put canvas-black content on citron, every time.
- Stack headlines in two short uppercase lines and let them run large.
- Crop plate rings off an edge; a fully visible ring set reads as a logo.

**Don't**
- Don't introduce a second accent — no red for declines, no blue links, no green success.
- Don't outline more than one card per screen in citron.
- Don't use citron for body text or long labels; it is a signal, not a text colour.
- Don't set uppercase copy longer than four words, or use system `List`/`Form` styling.
