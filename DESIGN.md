# Open Air — Style Reference
> Bright sky, white cards, one confident blue. A friendly travel-and-logistics UI where soft sky gradients set the mood, white rounded cards carry the content, and a single blue action finishes every screen.

**Theme:** light

Built from three references: (1) a camping app with flat illustrations ("Create Your Own Camp Story"), (2) the Kite drone-delivery app with 3D objects on a photographic sky, (3) a second camping app with an illustrated onboarding ("Let's explore nature"). Colours were sampled from the images and then adjusted to pass contrast checks. Font is fixed to **Inter**. Roles and recommendations are design decisions, not measurements. HTML/CSS examples are reconstructions, not source components.

Open Air uses the sky as its canvas: hero areas open with a blue-to-white gradient, and the working area sits on white cards over a cool tinted page (#ecf1f7). Corners are big and soft (24px cards, 32px sheets, full pills for buttons), and shadows are wide, light and slightly blue, never grey or harsh. Colour is used sparingly: Sky Blue for brand and mood, Action Blue for the one main button, Night black for strong secondary choices, and small accents (orange, green, red, yellow) that each mean exactly one thing. Text is dark navy, tight and clean; numbers (prices, ratings, ETAs) are bold and big because they are what users scan for.

---

## Product Lead Notes — what I kept, what I fixed

**What works in the references**
- One dominant blue, white cards on a tinted page, one clear CTA per screen.
- Big radii and floating docks make the UI feel light and touchable.
- Key numbers (price, rating, "Arriving in 8 min") get the biggest weight. This is right.
- Status is shown with colour + icon + word ("✓ Delivered"), not colour alone.

**What was wrong or unclear, and the decision**
| Problem in refs | Why it matters | Decision in this system |
|---|---|---|
| Three different blues across the 3 images | Feels like 3 brands | One blue ramp. **Sky #1FA4FC** = brand/decor; **Action Blue #0A78D1** = filled buttons & links |
| Bright sky blue with white text = 2.7:1 contrast | Fails accessibility (needs 4.5:1) | White text only on Action Blue (4.55:1) or darker |
| Orange FAB and blue "Book Now" both shout | Two primary colours = user unsure what to tap | Orange is allowed on **one** hero action per view, never next to a blue primary |
| Flat illustration vs 3D/photo-real objects | Mixing styles looks cheap | Pick **one** primary imagery style per product (see Imagery) |
| Light grey meta text (~#8a93a6, 3.1:1) | Hard to read on web screens | Secondary text = **#6B7489** (4.68:1). Light grey only for placeholders/disabled |
| Title Case vs sentence case | Inconsistent voice | **Sentence case** everywhere |
| Pill buttons vs 12px square buttons | Inconsistent shape language | Text buttons = pill. Icon-only buttons = rounded square (14px) |
| "Swipe to Book" | Swipe does not work with a mouse | Mobile web only; desktop gets a normal button |

---

## Tokens — Colors

### Brand & Action
| Name | Value | Token | Role |
|------|-------|-------|------|
| Sky 50 | `#F0F8FF` | `--color-sky-50` | Faintest blue wash, selected row background |
| Sky 100 | `#E3F2FE` | `--color-sky-100` | Soft fills: active nav pill, info strips, icon chips, swipe track |
| Sky 200 | `#C9E8FF` | `--color-sky-200` | Page tint for marketing screens, hero gradient bottom, sky-header top |
| Sky 300 | `#8FD0FD` | `--color-sky-300` | Hero gradient middle, decorative clouds/illustration fills |
| Sky 400 | `#4DB8FC` | `--color-sky-400` | Hover tint on decor, chart secondary |
| **Sky 500** | `#1FA4FC` | `--color-sky-500` | **Brand blue.** Icons, location pins, progress, focus ring, swipe knob, decor. Not for text-bearing fills |
| **Action Blue** | `#0A78D1` | `--color-action` | **Primary filled buttons, text links, selected icons.** White text passes AA (4.55:1) |
| Action Hover | `#0A6EC0` | `--color-action-hover` | Hover on primary button and links |
| Action Pressed | `#095EA6` | `--color-action-pressed` | Pressed / active state |
| Sky 800 | `#0B568F` | `--color-sky-800` | Text on Sky 100 fills when extra contrast is needed |
| Deep Sky | `#092C52` | `--color-sky-900` | Ground band on achievement cards, deep illustration shadows |

### Neutrals
| Name | Value | Token | Role |
|------|-------|-------|------|
| Ink | `#141A2A` | `--color-ink` | Headlines, body, card titles, primary icons (navy-black, never pure black for text) |
| Ink Soft | `#4A5468` | `--color-ink-soft` | Body copy on long text, descriptions, nav labels |
| Muted | `#6B7489` | `--color-muted` | Secondary text: dates, locations, "/person", helper text (4.68:1) |
| Faint | `#8A93A6` | `--color-faint` | Placeholders, disabled text, inactive nav icons only |
| Ghost | `#B6BECC` | `--color-ghost` | Inactive progress checks, disabled icons, drag-handle |
| Night | `#0F1115` | `--color-night` | Black pill buttons ("Continue with Apple", "Edit Profile"), dark counter chips |
| Canvas | `#ECF1F7` | `--color-canvas` | App page background behind cards (sampled) |
| Surface | `#FFFFFF` | `--color-surface` | Cards, sheets, nav dock, inputs |
| Surface Soft | `#F5F8FC` | `--color-surface-soft` | Inner tiles inside a white card (info strip, equipment tile, search field) |
| Surface Sunken | `#EFF2F6` | `--color-surface-sunken` | Progress track, disabled fill, skeleton loaders |

### Strokes (borders)
| Name | Value | Token | Role |
|------|-------|-------|------|
| Hairline | `#E6EBF2` | `--stroke-hairline` | Default 1px card border, dividers, list separators |
| Control | `#D5DDE8` | `--stroke-control` | Outline buttons, inputs at rest, chip outline |
| Control Strong | `#AEB8C8` | `--stroke-strong` | Input hover |
| Focus | `#1FA4FC` | `--stroke-focus` | 2px focus ring (+ 4px Sky 100 halo) |
| Glass Edge | `rgba(255,255,255,0.72)` | `--stroke-glass` | 1px border on any glass surface sitting on sky/imagery |
| Dashed Add | `#1FA4FC` @ 1.5px dashed | `--stroke-dashed` | "+ Add" tiles, "+ New" contact circle, avatar ring |
| Gradient Stroke | `linear-gradient(180deg, rgba(255,255,255,.95), rgba(255,255,255,.15))` | `--stroke-gradient-glass` | Top-lit edge on glass cards and floating dock (see Quick Start for the CSS) |
| Gradient Stroke (on white) | `linear-gradient(180deg, #FFFFFF, #E6EBF2)` | `--stroke-gradient-card` | Subtle bevel on raised white cards over Canvas |

### Accents (each has one job)
| Name | Value | Soft fill | Text on soft | Token | Only use for |
|------|-------|-----------|--------------|-------|-------------|
| Ember | `#E85A2A` (top `#FA7847`) | `#FFEDE5` | `#C2410C` | `--color-ember` | One hero action per view (center FAB), "Read more" style text links in editorial copy |
| Meadow | `#22A447` (light `#34C759`) | `#E3F6E8` | `#136B2F` | `--color-meadow` | Success, "Delivered", "Online", progress fill, completed steps |
| Coral | `#F04E4E` | `#FFE8E8` | `#B42323` | `--color-coral` | Favourite / heart, notification dot, errors |
| Sun | `#F5B400` | `#FFF4D6` | `#8A5A00` | `--color-sun` | Rating stars, "pending/scheduled" warnings |

### Gradients
| Name | Value | Token | Use |
|------|-------|-------|-----|
| Sky Hero | `linear-gradient(180deg, #2EB9F2 0%, #8FD0FD 55%, #E3F2FE 100%)` | `--grad-sky-hero` | Onboarding, sign-in, marketing hero (sampled top #2eb9f2) |
| Sky Header | `linear-gradient(180deg, #C9E8FF 0%, #FFFFFF 100%)` | `--grad-sky-header` | Top 200–280px of app home / profile behind the greeting |
| Action Button | `linear-gradient(180deg, #1A8CE6 0%, #0A78D1 100%)` | `--grad-action` | Optional soft gradient on primary pill (Kite "Track Shipment") |
| Ember FAB | `linear-gradient(180deg, #FA7847 0%, #E85A2A 100%)` | `--grad-ember` | Center FAB only |
| Progress | `linear-gradient(90deg, #34C759 0%, #22A447 100%)` | `--grad-progress` | Shipment / achievement progress fill |
| Glass | `rgba(255,255,255,0.72)` + `backdrop-filter: blur(20px) saturate(180%)` | `--glass` | Frosted labels on images, floating dock, map overlays |

---

## Tokens — Typography

### Inter — the only typeface · `--font-sans`
- **Why:** neutral, very legible at small UI sizes, has tabular numbers for prices/ETAs, and its stylistic sets give the friendly round feel of the geometric fonts in the references.
- **Fallback:** `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
- **Weights:** 400 (body), 500 (labels, meta), 600 (titles, buttons), 700 (prices, stats, hero only)
- **Sizes:** 11, 12, 14, 16, 17, 20, 24, 28, 32, 40, 56px
- **Line height:** 1.07 (hero) → 1.5 (body). Tighter as size grows.
- **Letter spacing:** negative on everything ≥ 14px (Inter is wide by default). -0.025em at 56px, -0.02em at 32–40px, -0.015em at 20–28px, -0.011em at 14–17px, 0 at 12px, +0.02em at 11px, +0.06em on uppercase micro labels.
- **OpenType features:** `"cv11"` (single-storey a — friendlier, closer to the refs), `"ss01"` (open digits), `"tnum"` on prices, timers, tables, progress counts. Turn `tnum` off in headlines.
- **Rendering:** `-webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;`
- **Optional:** use the "Inter Display" optical size (Inter 4.x, `font-optical-sizing: auto`) for sizes ≥ 32px.

### Type Scale
| Role | Weight | Size | Line Height | Letter Spacing | Token | Example from refs |
|------|--------|------|-------------|----------------|-------|------|
| hero-display | 700 | 56px | 1.07 (60px) | -1.4px | `--text-hero` | "Your shipment, delivered fast by air" (web hero) |
| display | 600 | 40px | 1.1 (44px) | -0.8px | `--text-display` | Section hero, onboarding on desktop |
| title-1 | 600 | 32px | 1.19 (38px) | -0.6px | `--text-title-1` | "Create your own camp story." (mobile hero) |
| title-2 | 600 | 24px | 1.25 (30px) | -0.36px | `--text-title-2` | "Mount Denali", "Christian Pulisic" |
| title-3 | 600 | 20px | 1.3 (26px) | -0.3px | `--text-title-3` | "Recommended", "My schedule", "Arriving in 8 min" |
| headline | 600 | 17px | 1.41 (24px) | -0.19px | `--text-headline` | Card titles: "Alaska camping", "Mount Elbrus" |
| body | 400 | 16px | 1.5 (24px) | -0.18px | `--text-body` | Descriptions, "About destination" copy |
| body-small | 400 | 14px | 1.43 (20px) | -0.15px | `--text-body-small` | Subtitles, addresses, profile bio |
| label | 600 | 15px | 1.33 (20px) | -0.15px | `--text-label` | Button text, tab labels |
| label-small | 500 | 14px | 1.43 (20px) | -0.15px | `--text-label-small` | "See all", chips, input text |
| caption | 500 | 12px | 1.33 (16px) | 0px | `--text-caption` | Location · date meta, "10 of 30 completed", nav labels |
| micro | 600 | 11px | 1.27 (14px) | +0.22px | `--text-micro` | Status tags "In transit", counters "+6" |
| micro-caps | 700 | 11px | 1.27 (14px) | +0.66px, uppercase | `--text-micro-caps` | "BOOK →" inline card action |
| price | 700 | 28px | 1.14 (32px) | -0.56px, tnum | `--text-price` | "$185", "€8.25" — currency symbol at 14px/600, raised |
| stat | 700 | 20px | 1.2 (24px) | -0.3px, tnum | `--text-stat` | "15K", "4.8", "2.5k" |

**Colour pairing:** titles & headline = Ink. Body = Ink or Ink Soft. Meta/caption = Muted. Price unit ("/person") = Muted 14px/400.

---

## Tokens — Spacing & Shapes

**Base unit:** 4px
**Density:** comfortable (touch-first, airy). Never tighter than 8px between tappable things.

### Spacing Scale
| Name | Value | Token | Typical use |
|------|-------|-------|-------------|
| 2 | 2px | `--space-2` | Icon-to-text nudge, tag inner vertical |
| 4 | 4px | `--space-4` | Meta row gaps (pin → "Alaska") |
| 6 | 6px | `--space-6` | Tag padding, avatar-stack overlap offset |
| 8 | 8px | `--space-8` | Chip gaps, small stacks |
| 12 | 12px | `--space-12` | Inside info strips, title → meta |
| 16 | 16px | `--space-16` | Card inner padding (compact), grid gap mobile |
| 20 | 20px | `--space-20` | Screen side padding on mobile, card padding |
| 24 | 24px | `--space-24` | Card padding (default), grid gap desktop |
| 32 | 32px | `--space-32` | Between sections on mobile |
| 40 | 40px | `--space-40` | Sheet top padding below image |
| 48 | 48px | `--space-48` | Between sections on desktop |
| 64 | 64px | `--space-64` | Hero vertical padding |
| 96 | 96px | `--space-96` | Marketing section gap |
| 128 | 128px | `--space-128` | Large hero top padding (desktop) |

### Border Radius
| Element | Value | Token |
|---------|-------|-------|
| Tags / status | 8px | `--radius-tag` |
| Small tiles, map thumb, image inside a tile | 12px | `--radius-sm` |
| Icon square buttons (back, filter, heart, bell, share) | 14px | `--radius-icon` |
| Inputs, search field, inner tiles, info strip | 16px | `--radius-md` |
| Images inside cards | 20px | `--radius-image` |
| Cards | 24px | `--radius-card` |
| Bottom sheets, modals, floating dock | 32px | `--radius-sheet` |
| Buttons, chips, category capsules, tags with icon | 9999px | `--radius-pill` |
| Avatars, FAB, dots | 50% | `--radius-full` |

**Nested radius rule:** inner radius = outer radius − padding. A 24px card with 8px padding holds a 16px tile.

### Shadows (soft, blue-tinted, never grey-black)
| Name | Value | Token | Use |
|------|-------|-------|-----|
| xs | `0 1px 2px rgba(16,40,80,0.06)` | `--shadow-xs` | Chips, inputs at rest |
| sm | `0 2px 8px rgba(16,40,80,0.06), 0 1px 2px rgba(16,40,80,0.04)` | `--shadow-sm` | Default card on Canvas |
| md | `0 12px 28px -8px rgba(16,60,120,0.14)` | `--shadow-md` | Hovered card, floating labels on images |
| lg | `0 20px 48px -12px rgba(16,60,120,0.20)` | `--shadow-lg` | Floating dock, bottom sheet, modal, popover |
| cta-blue | `0 10px 20px -8px rgba(10,120,209,0.55)` | `--shadow-cta` | Primary pill button |
| cta-ember | `0 10px 20px -6px rgba(232,90,42,0.50)` | `--shadow-ember` | Center FAB |
| glass-inset | `inset 0 1px 0 rgba(255,255,255,0.85)` | `--shadow-glass-inset` | Top highlight on glass and white raised surfaces |

### Layout
- **Section gap:** 32px mobile / 48px desktop / 96px marketing
- **Card padding:** 20px mobile / 24px desktop
- **Element gap:** 12px (related), 16–20px (siblings)
- **Screen side padding:** 20px mobile, 32px tablet, auto-centred container on desktop
- **Container:** 1200px max content, 1440px max for full-bleed hero
- **Grid:** 4 col (mobile) / 8 col (tablet) / 12 col (desktop), 16 / 20 / 24px gutters
- **Breakpoints:** `sm 640` · `md 768` · `lg 1024` · `xl 1280` · `2xl 1536`
- **Touch target:** min 44×44px everywhere, even on desktop

---

## Components

### App Top Bar
**Role:** Greeting + identity on home screens

Left: 40px circle avatar + two-line text — "Welcome," caption/Muted over name headline/Ink. Right: 44px white icon square (14px radius, Hairline border, shadow-xs) holding a bell; unread = 8px Coral dot with 2px white ring at top-right. Sits on the Sky Header gradient. On desktop it becomes the right side of the top nav.

### Sky Hero Stage
**Role:** Onboarding, sign-in, landing hero

Full-bleed Sky Hero gradient with soft white clouds (blurred PNG/SVG, 60–90% opacity) and one hero object (3D drone, tent scene) centred in the top 55%. Headline title-1 (mobile) / hero-display (desktop) in Ink, centred, max 18 words, max-width 16ch–20ch. Subtitle body-small/Muted. CTAs stack below with 12px gap. Small floating objects may drift (see Motion), never more than 5.

### Primary Pill Button
**Role:** The one main action per screen ("Book now", "Track shipment", "Let's start")

Height 52px (mobile) / 48px (desktop), padding 0 24px, radius pill, Action Blue fill (or `--grad-action`), white label 15px/600, optional trailing chevron 16px. Shadow `--shadow-cta`. Hover = Action Hover + shadow grows 2px. Pressed = Action Pressed + scale 0.97. Disabled = Surface Sunken fill, Faint text, no shadow. Full width on mobile in bottom bars; auto width on desktop (min 160px).

### Night Pill Button
**Role:** Strong secondary / third-party sign-in / profile actions

Night #0F1115 fill, white text 15px/600, radius pill, 52px (sign-in) or 36px (compact "Edit profile" with 14px leading icon). No coloured shadow; `--shadow-sm`. Hover = #23262D.

### Outline Pill Button
**Role:** Secondary choice next to a primary ("Continue with Google", "Friends list")

White fill, 1px Control stroke, Ink text, radius pill. Hover = Surface Soft fill + Control Strong stroke. Never filled with a colour.

### Text Link / "See all"
**Role:** Section-level navigation

label-small 14px/500 Muted + 14px chevron. Hover = Action Blue. Inline links inside body copy = Action Blue 500 weight, underline on hover only.

### Icon Square Button
**Role:** Back, filter, favourite, share, bell

44×44px, radius 14px. Three variants: **White** (Surface + Hairline + shadow-xs, Ink icon) · **Action** (Sky 500 fill, white 20px icon — used for filter next to search) · **Coral** (Coral fill, white heart, for saved state). On images use the Glass variant: `--glass` + Glass Edge stroke.

### Search Field
**Role:** Global search

Height 52px, Surface Soft fill, radius 16px, no border at rest, 20px search icon (Faint) at 16px left, placeholder body-small Faint ("Search destinations"). Focus = white fill + 2px Focus stroke + 4px Sky 100 halo. Filter Icon Square (Action) sits 12px to the right, outside the field.

### Category Capsule
**Role:** Horizontal category filter (All, Camping, Rafting…)

Vertical pill 72×104px, radius pill, Sky 50 fill. 56px white circle at top holding a coloured illustration icon, label caption/Ink Soft below. Selected = Sky 100 fill + 1.5px Sky 500 stroke + label Ink 600. Scrolls horizontally with 12px gap; on desktop becomes a wrapped row of horizontal chips (icon 24px + label, height 40px).

### Destination Card
**Role:** Recommended items in a carousel or grid

White card, radius 24px, 8px inner padding, shadow-sm. Image fills top, radius 20px, aspect 4:3. Overlay on image: rating chip top-left (white, radius pill, "★ 4.8" micro + Sun star) and favourite Icon Square top-right. Below (or as a frosted label over the bottom of the image): headline title + meta row (pin icon Sky 500 + location, calendar icon + date, caption/Muted, separated by "·"). Optional micro-caps "BOOK →" in Action Blue at bottom-right. Hover (desktop) = lift 4px + shadow-md + image scale 1.03.

### Info Strip
**Role:** Key facts row inside a detail sheet (rating, members, map)

Surface Soft fill, radius 16px, padding 12px 16px. Columns divided by 1px Hairline vertical lines. Each column: caption/Muted label over stat value. Map thumbnail 64px square, radius 12px, on the right.

### Status Tag
**Role:** Shipment/booking state ("In transit", "Delivered", "Online")

Height 24px, padding 0 8px, radius 8px, soft fill + matching dark text, 12px leading icon. In transit = Sky 100 / Sky 800 · Delivered/Online = Meadow soft / #136B2F · Pending = Sun soft / #8A5A00 · Failed = Coral soft / #B42323. Always icon + word, never colour alone.

### Progress Tracker
**Role:** Multi-step progress ("Dispatched → In transit → Delivered")

8px track, Surface Sunken, radius pill. Fill uses `--grad-progress`. Step nodes = 20px circles: done = white circle with Meadow check; current = white with 3px Meadow ring; future = white with Ghost check. Labels caption/Muted under each node, current step Ink 600. Animate fill width 480ms on change.

### Avatar Stack
**Role:** Social proof ("Joined members", followers)

28px avatars, 2px white ring, overlap −8px, max 3 visible, then a 28px counter circle (Sky 100 fill, micro Sky 800 "+6"). Next to it: stat ("15K") over caption ("Followers").

### Quick Contact Row
**Role:** "Send again" / recent people

56px circle avatars with caption name below, 16px gap, horizontal scroll. First item = "New": 56px circle with 1.5px dashed Sky 500 stroke and a "+" in Sky 500.

### Detail Sheet
**Role:** Item detail over hero image (mobile) / side panel (desktop)

Mobile: hero image top 40% of viewport; white sheet overlaps image by 32px, top radius 32px, 36×4px Ghost drag handle centred 8px from top, padding 24px 20px. Desktop: 2-column — image left (radius 24px), content right; or a 480px right drawer with radius 32px on the left edge, shadow-lg.

### Booking Bar
**Role:** Price + final action, pinned to bottom

White bar, top 1px Hairline (or floating with radius 24px + shadow-lg on mobile), padding 16px 20px + safe-area. Left: caption/Muted "Total price" over price ("$20" + "/person" Muted). Right: Primary Pill Button. On desktop: sticky card in the right column instead of a bottom bar.

### Swipe-to-Confirm (mobile only)
**Role:** Commit-heavy action on touch devices

56px track, Sky 100 fill, radius 16px, label "Swipe to book" label/Action Blue centred. Knob 48px square, radius 12px, Sky 500 fill, white double-chevron. Track fills with Sky 200 as knob moves; on release past 85% → success haptic + Meadow flash. Desktop and keyboard users get the Primary Pill Button instead.

### Floating Dock Navigation
**Role:** Main navigation

Mobile: floating bar 64px tall, 16px from screen sides and bottom, radius 32px, white (or Glass), shadow-lg. 5 slots, icons 24px Faint; active = Sky 100 pill behind icon + Action Blue icon + caption label (Kite style) or an 6px Sky 500 dot above. Optional center FAB: 56px Ember circle, white 24px icon, `--shadow-ember`, raised 8px — only if it is the single most important action in the app. Desktop: becomes a 248px left sidebar (white, right border Hairline) with icon + label rows 44px tall, radius 12px, active row Sky 100 fill + Action Blue text.

### Achievement Card
**Role:** Progress milestones on profile

Tinted card (Sky 100 or Meadow soft), radius 24px, padding 20px, height ~140px. Title headline Ink (2 lines), caption/Muted "10 of 30 completed" under it. Illustration on right, cropped by the card edge. Bottom 16px = darker ground band (Deep Sky or #0C502B) for a "landscape" feel.

### Equipment Tile & Add Tile
**Role:** Selectable add-ons

Tile 88×88px, Surface Soft, radius 16px, item image centred. Selected = 1.5px Sky 500 stroke + small check badge. Add tile = transparent fill, 1.5px dashed Sky 500 stroke, "+" icon + caption "Add" in Action Blue.

### Social Sign-in Stack
**Role:** Auth

Vertical stack, 12px gap, full width, max 400px on desktop: Night Pill ("Continue with Apple") then Outline Pill ("Continue with Google"), each 52px with 20px brand logo. Legal line caption/Muted centred below with "Terms of use" as Action Blue link.

### Map Card
**Role:** Live tracking

Map fills top area (radius 24px on desktop). Route line 4px Ink with white 2px casing; origin = 14px Sky 500 dot with white ring; vehicle = 32px white circle with Ink icon + shadow-md. Overlay card (white, radius 24px, shadow-lg) holds ETA as title-3 ("Arriving in 8 min"), Status Tag, Progress Tracker, then address rows (icon in 32px Sky 100 circle + caption label over body-small address).

---

## Tone, Voice & Copy

- **Vibe:** fresh, optimistic, outdoorsy, effortless. "Open window on a clear morning." Calm confidence, not hype.
- **Voice:** friendly, short, direct, second person. Verb-first headlines: "Create your own camp story", "Let's explore nature", "Your shipment, delivered fast by air".
- **Case:** sentence case for everything (headlines, buttons, tabs). Uppercase only for micro-caps labels.
- **Buttons:** 1–2 words + optional chevron: "Book now", "Track shipment", "Let's start". Never "Click here" / "Submit".
- **Numbers:** always shown with units and context: "Arriving in 8 min", "$185 /person", "10 of 30 completed". Abbreviate large counts the same way everywhere: `2.5K`, `15K`, `1.2M` (capital K/M).
- **Meta separators:** middle dot with spaces — "Alaska · 1 Jan – 5 Jan".
- **Empty states:** one illustration, one line of encouragement, one button. "No trips yet. Let's plan your first one."
- **Errors:** say what happened + what to do, no blame. "We couldn't load the map. Check your connection and try again."
- **Emoji:** allowed only in user-written content (bios), never in UI chrome.

---

## Iconography
- Style: rounded outline, 1.75px stroke, round caps and joins, 24px grid (20px in buttons, 16px in meta rows). Lucide or Phosphor (Regular) fit best.
- Active nav icons may switch to filled.
- Colour: Ink by default, Muted in meta rows, Sky 500 for location pins / brand moments, white on filled buttons.
- Feature icons (delivery options, categories) may use a single accent colour each: blue paper-plane for express, Ember clock for scheduled.

## Motion
| Token | Value | Use |
|-------|-------|-----|
| `--dur-fast` | 120ms | Hover colour, press |
| `--dur-base` | 200ms | Buttons, chips, tabs |
| `--dur-slow` | 320ms | Cards lift, dropdowns, toasts |
| `--dur-sheet` | 480ms | Sheets, drawers, progress fill |
| `--ease-standard` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | Most transitions |
| `--ease-sheet` | `cubic-bezier(0.32, 0.72, 0, 1)` | Sheets and drawers (iOS-like) |
| `--ease-bounce` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | Favourite heart pop, success check |

- Press feedback: scale 0.97 on buttons, 0.98 on cards.
- Hero floating objects: 6–10px vertical drift, 4–6s loop, staggered.
- Heart toggle: scale 1 → 1.25 → 1 with `--ease-bounce`, Coral fill.
- Respect `prefers-reduced-motion`: drop drift and scale, keep opacity fades ≤ 150ms.

## States (apply to every interactive element)
| State | Treatment |
|-------|-----------|
| Hover (desktop) | Darker fill one step OR Surface Soft background; cards lift 4px |
| Focus-visible | 2px Sky 500 ring, 2px offset, + 4px Sky 100 halo. Never remove outlines |
| Pressed | Pressed colour + scale 0.97 |
| Selected | Sky 100 fill + Action Blue text/icon (+ 1.5px Sky 500 stroke on tiles) |
| Disabled | Surface Sunken fill, Faint text, no shadow, `cursor: not-allowed` |
| Loading | Label replaced by 18px spinner (white on primary), width locked |
| Skeleton | Surface Sunken blocks, same radius as real content, 1.4s shimmer |
| Error | 1.5px Coral stroke + caption Coral-dark message below field |

## Accessibility
- Body and meta text ≥ 4.5:1 (all text tokens above pass on white). Ink on Canvas = 15.3:1.
- Never put white text on Sky 500 (2.7:1) or on Ember #FA7847 (2.7:1). Use Action Blue (4.55:1) and Ember #E85A2A only with icons/large bold text.
- Status = colour + icon + word.
- Min touch target 44px; min text size 12px (11px only for micro tags with 600 weight).
- Glass surfaces must keep text contrast ≥ 4.5:1 over the busiest part of the image — add a white 72%+ fill, not blur alone.

---

## Do's and Don'ts

### Do
- Use Canvas #ECF1F7 behind content and white #FFFFFF cards on top; use Sky gradients only in hero/header zones.
- Keep one Action Blue primary button per screen or section.
- Use 24px radius for cards, 32px for sheets/docks, pills for text buttons, 14px for icon squares.
- Use soft blue-tinted shadows (`rgba(16,60,120,…)`), wide blur, low opacity.
- Make prices, ETAs and ratings the boldest thing in their card (700, tabular numbers).
- Put a 1px Glass Edge stroke on any frosted surface over imagery.
- Use 4px spacing steps; 20px mobile side padding.
- Show meta as icon + text pairs (pin + place, calendar + date).

### Don't
- Don't use pure black #000 for text — use Ink #141A2A. (Night #0F1115 is only for black buttons.)
- Don't use Sky 500 as a button fill with white text.
- Don't put Ember and Action Blue primary buttons side by side.
- Don't mix flat illustration and 3D/photo-real objects in the same view.
- Don't use grey/black shadows or shadows with y-offset larger than blur.
- Don't use square corners or radii under 8px anywhere.
- Don't use more than 3 accent colours on one screen.
- Don't rely on swipe gestures on desktop.
- Don't Title Case UI copy.

---

## Surfaces

| Level | Name | Value | Purpose |
|-------|------|-------|---------|
| -1 | Sky | `--grad-sky-hero` / `--grad-sky-header` | Mood layer: hero, onboarding, header backdrop |
| 0 | Canvas | `#ECF1F7` | App page background |
| 1 | Surface | `#FFFFFF` | Cards, sheets, inputs, docks |
| 2 | Surface Soft | `#F5F8FC` | Tiles nested inside white cards |
| 3 | Sky Tint | `#E3F2FE` | Selected, active, info fills |
| G | Glass | `rgba(255,255,255,.72)` + blur 20px | Anything floating over imagery or maps |

## Elevation

Depth comes from three things together: white on Canvas contrast, big radii, and soft blue shadows. Resting cards use shadow-sm (barely visible). Things that float above content — dock, sheets, booking bar, map overlay — use shadow-lg. Only the primary CTA and the FAB get coloured shadows, which makes them "glow" and pulls the eye. Glass surfaces add a top inset highlight and a gradient stroke so they read as lit from above.

## Imagery

Two allowed directions; choose one as primary for the product and do not mix them in one view.

1. **Soft 3D on real sky (recommended for web):** photographic blue sky with soft clouds, 3D-rendered everyday objects (parcels, documents, devices) with gentle studio lighting and soft contact shadows. Feels premium and modern, scales well to large screens.
2. **Flat vector landscapes:** layered mountains, lakes, pine trees, tents in yellow/red/blue/green; no outlines; simple gradients for sky; round sun. Friendly and warm; best for travel/outdoor products.

Rules for both: daylight palette (sky blues, fresh greens, warm yellow/orange highlights), no dark or night scenes, people shown cheerful and simple, images always inside 20–24px radius containers or bleeding off the screen edge in heroes. Avatars are illustrated or real photos — pick one per product. The secondary style may appear only in empty states and achievements.

## Layout

Mobile: Sky Header with greeting at top → search + filter → category capsules → horizontal card carousel ("Recommended") → vertical list ("My schedule") → floating dock. Detail screens: hero image → overlapping white sheet → info strip → description → add-ons → pinned booking bar.

Web: 72px top bar (logo, search, avatar) + optional 248px left sidebar for app sections. Content in a 1200px centred container on Canvas. Carousels become 3–4 column grids at ≥1024px. Detail pages become 7/5 column split: image + description left, sticky booking card right. Bottom sheets become right drawers (480px) or centred modals (max 560px, radius 32px). Marketing/onboarding uses a full-bleed Sky Hero with headline left (6 cols) and hero object right (6 cols).

---

## Agent Prompt Guide

Quick Color Reference:
- Sky 500: #1FA4FC — brand blue, icons, pins, progress, focus
- Action Blue: #0A78D1 — primary buttons and links (white text OK)
- Sky 100: #E3F2FE — soft selected/active fills
- Ink: #141A2A — titles and body
- Muted: #6B7489 — secondary text
- Night: #0F1115 — black pill buttons
- Canvas: #ECF1F7 — page background
- Surface: #FFFFFF — cards
- Surface Soft: #F5F8FC — nested tiles, search field
- Hairline: #E6EBF2 — borders
- Ember: #E85A2A — single hero FAB
- Meadow: #22A447 — success / progress
- Coral: #F04E4E — favourite / error
- Sun: #F5B400 — ratings

Prompts:
- Create a sign-in hero on a vertical sky gradient (#2EB9F2 → #8FD0FD → #E3F2FE) with soft clouds and one 3D object centred; Inter 32px/600 Ink headline in sentence case, 14px Muted subtitle, then a 52px Night pill "Continue with Apple" and a white outline pill "Continue with Google", 12px apart.
- Create an app home on #ECF1F7 with a sky header gradient, a greeting (40px avatar, "Welcome," 12px Muted, name 17px/600 Ink), a 44px white bell square with Coral dot, a 52px #F5F8FC search field with a Sky 500 filter square beside it, and a row of 24px-radius white destination cards with 20px-radius images, a white "★ 4.8" chip and a heart square.
- Create a shipment card: white, 24px radius, shadow-sm; "In transit" tag (Sky 100 / #0B568F, 8px radius); order ID 12px Muted; title 17px/600; Meadow progress tracker with three check nodes; full-width Action Blue pill "Track shipment".
- Create a detail page: image left, right column with 24px/600 title, meta row with Sky 500 pin, #F5F8FC info strip (rating, avatar stack, 64px map), body copy 16px/24px Ink Soft, and a sticky booking card with "$185" 28px/700 tnum + "/person" Muted and an Action Blue "Book now" pill.
- Create a floating white dock (64px, 32px radius, shadow-lg) with 5 outline icons; active tab shows a Sky 100 pill with Action Blue icon and label.

## Similar Brands
- **Airbnb** — white cards, big rounded imagery, price-first booking bar.
- **Apple iOS 26 (Liquid Glass)** — frosted floating docks, glass edges, sky-light feel (Kite ref).
- **Hopper** — friendly travel tone with playful illustration and bright blue actions.
- **Zipline / Wing (drone delivery)** — sky imagery and clear live-tracking UI.
- **AllTrails** — outdoors content, soft greens and blues, card-based discovery.

---

## Quick Start

### CSS Custom Properties

```css
@import url('https://rsms.me/inter/inter.css');

:root {
  /* Brand & action */
  --color-sky-50: #F0F8FF;
  --color-sky-100: #E3F2FE;
  --color-sky-200: #C9E8FF;
  --color-sky-300: #8FD0FD;
  --color-sky-400: #4DB8FC;
  --color-sky-500: #1FA4FC;
  --color-sky-800: #0B568F;
  --color-sky-900: #092C52;
  --color-action: #0A78D1;
  --color-action-hover: #0A6EC0;
  --color-action-pressed: #095EA6;

  /* Neutrals */
  --color-ink: #141A2A;
  --color-ink-soft: #4A5468;
  --color-muted: #6B7489;
  --color-faint: #8A93A6;
  --color-ghost: #B6BECC;
  --color-night: #0F1115;
  --color-canvas: #ECF1F7;
  --color-surface: #FFFFFF;
  --color-surface-soft: #F5F8FC;
  --color-surface-sunken: #EFF2F6;

  /* Accents: base / soft / on-soft */
  --color-ember: #E85A2A;   --color-ember-light: #FA7847; --color-ember-soft: #FFEDE5; --color-ember-text: #C2410C;
  --color-meadow: #22A447;  --color-meadow-light: #34C759; --color-meadow-soft: #E3F6E8; --color-meadow-text: #136B2F;
  --color-coral: #F04E4E;   --color-coral-soft: #FFE8E8;  --color-coral-text: #B42323;
  --color-sun: #F5B400;     --color-sun-soft: #FFF4D6;    --color-sun-text: #8A5A00;

  /* Strokes */
  --stroke-hairline: #E6EBF2;
  --stroke-control: #D5DDE8;
  --stroke-strong: #AEB8C8;
  --stroke-focus: #1FA4FC;
  --stroke-glass: rgba(255, 255, 255, 0.72);
  --stroke-gradient-glass: linear-gradient(180deg, rgba(255,255,255,.95), rgba(255,255,255,.15));
  --stroke-gradient-card: linear-gradient(180deg, #FFFFFF, #E6EBF2);

  /* Gradients */
  --grad-sky-hero: linear-gradient(180deg, #2EB9F2 0%, #8FD0FD 55%, #E3F2FE 100%);
  --grad-sky-header: linear-gradient(180deg, #C9E8FF 0%, #FFFFFF 100%);
  --grad-action: linear-gradient(180deg, #1A8CE6 0%, #0A78D1 100%);
  --grad-ember: linear-gradient(180deg, #FA7847 0%, #E85A2A 100%);
  --grad-progress: linear-gradient(90deg, #34C759 0%, #22A447 100%);
  --glass-fill: rgba(255, 255, 255, 0.72);
  --glass-blur: blur(20px) saturate(180%);

  /* Typography */
  --font-sans: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --font-features: 'cv11', 'ss01';
  --text-hero: 56px;        --leading-hero: 1.07;        --tracking-hero: -1.4px;
  --text-display: 40px;     --leading-display: 1.1;      --tracking-display: -0.8px;
  --text-title-1: 32px;     --leading-title-1: 1.19;     --tracking-title-1: -0.6px;
  --text-title-2: 24px;     --leading-title-2: 1.25;     --tracking-title-2: -0.36px;
  --text-title-3: 20px;     --leading-title-3: 1.3;      --tracking-title-3: -0.3px;
  --text-headline: 17px;    --leading-headline: 1.41;    --tracking-headline: -0.19px;
  --text-body: 16px;        --leading-body: 1.5;         --tracking-body: -0.18px;
  --text-body-small: 14px;  --leading-body-small: 1.43;  --tracking-body-small: -0.15px;
  --text-label: 15px;       --leading-label: 1.33;       --tracking-label: -0.15px;
  --text-caption: 12px;     --leading-caption: 1.33;     --tracking-caption: 0px;
  --text-micro: 11px;       --leading-micro: 1.27;       --tracking-micro: 0.22px;
  --text-price: 28px;       --leading-price: 1.14;       --tracking-price: -0.56px;
  --text-stat: 20px;        --leading-stat: 1.2;         --tracking-stat: -0.3px;
  --font-weight-regular: 400;
  --font-weight-medium: 500;
  --font-weight-semibold: 600;
  --font-weight-bold: 700;

  /* Spacing */
  --space-2: 2px;  --space-4: 4px;  --space-6: 6px;  --space-8: 8px;
  --space-12: 12px; --space-16: 16px; --space-20: 20px; --space-24: 24px;
  --space-32: 32px; --space-40: 40px; --space-48: 48px; --space-64: 64px;
  --space-96: 96px; --space-128: 128px;

  /* Radius */
  --radius-tag: 8px;
  --radius-sm: 12px;
  --radius-icon: 14px;
  --radius-md: 16px;
  --radius-image: 20px;
  --radius-card: 24px;
  --radius-sheet: 32px;
  --radius-pill: 9999px;

  /* Shadows */
  --shadow-xs: 0 1px 2px rgba(16, 40, 80, 0.06);
  --shadow-sm: 0 2px 8px rgba(16, 40, 80, 0.06), 0 1px 2px rgba(16, 40, 80, 0.04);
  --shadow-md: 0 12px 28px -8px rgba(16, 60, 120, 0.14);
  --shadow-lg: 0 20px 48px -12px rgba(16, 60, 120, 0.20);
  --shadow-cta: 0 10px 20px -8px rgba(10, 120, 209, 0.55);
  --shadow-ember: 0 10px 20px -6px rgba(232, 90, 42, 0.50);
  --shadow-glass-inset: inset 0 1px 0 rgba(255, 255, 255, 0.85);
  --ring-focus: 0 0 0 2px #FFFFFF, 0 0 0 4px #1FA4FC, 0 0 0 8px #E3F2FE;

  /* Motion */
  --dur-fast: 120ms; --dur-base: 200ms; --dur-slow: 320ms; --dur-sheet: 480ms;
  --ease-standard: cubic-bezier(0.2, 0.8, 0.2, 1);
  --ease-sheet: cubic-bezier(0.32, 0.72, 0, 1);
  --ease-bounce: cubic-bezier(0.34, 1.56, 0.64, 1);

  /* Layout */
  --container: 1200px;
  --sidebar: 248px;
  --topbar: 72px;
}

html {
  font-family: var(--font-sans);
  font-feature-settings: var(--font-features);
  font-optical-sizing: auto;
  color: var(--color-ink);
  background: var(--color-canvas);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
.tnum { font-variant-numeric: tabular-nums; }

/* Gradient stroke on glass (works on any radius) */
.glass {
  position: relative;
  background: var(--glass-fill);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-lg), var(--shadow-glass-inset);
}
.glass::before {
  content: '';
  position: absolute; inset: 0;
  border-radius: inherit;
  padding: 1px;
  background: var(--stroke-gradient-glass);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
          mask-composite: exclude;
  pointer-events: none;
}

/* Primary pill */
.btn-primary {
  height: 52px; padding: 0 24px;
  border-radius: var(--radius-pill);
  background: var(--grad-action);
  color: #fff;
  font: 600 var(--text-label)/var(--leading-label) var(--font-sans);
  letter-spacing: var(--tracking-label);
  box-shadow: var(--shadow-cta);
  transition: transform var(--dur-fast) var(--ease-standard),
              background var(--dur-base) var(--ease-standard);
}
.btn-primary:hover { background: var(--color-action-hover); }
.btn-primary:active { background: var(--color-action-pressed); transform: scale(0.97); }
.btn-primary:focus-visible { outline: none; box-shadow: var(--ring-focus); }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 1ms !important; transition-duration: 1ms !important; }
}
```

### Tailwind v4

```css
@import "tailwindcss";

@theme {
  --font-sans: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;

  --color-sky-50: #F0F8FF;
  --color-sky-100: #E3F2FE;
  --color-sky-200: #C9E8FF;
  --color-sky-300: #8FD0FD;
  --color-sky-400: #4DB8FC;
  --color-sky-500: #1FA4FC;
  --color-sky-800: #0B568F;
  --color-sky-900: #092C52;
  --color-action: #0A78D1;
  --color-action-hover: #0A6EC0;
  --color-action-pressed: #095EA6;

  --color-ink: #141A2A;
  --color-ink-soft: #4A5468;
  --color-muted: #6B7489;
  --color-faint: #8A93A6;
  --color-ghost: #B6BECC;
  --color-night: #0F1115;
  --color-canvas: #ECF1F7;
  --color-surface: #FFFFFF;
  --color-surface-soft: #F5F8FC;
  --color-surface-sunken: #EFF2F6;
  --color-hairline: #E6EBF2;
  --color-control: #D5DDE8;

  --color-ember: #E85A2A;  --color-ember-soft: #FFEDE5;  --color-ember-text: #C2410C;
  --color-meadow: #22A447; --color-meadow-soft: #E3F6E8; --color-meadow-text: #136B2F;
  --color-coral: #F04E4E;  --color-coral-soft: #FFE8E8;  --color-coral-text: #B42323;
  --color-sun: #F5B400;    --color-sun-soft: #FFF4D6;    --color-sun-text: #8A5A00;

  --text-hero: 56px;       --text-hero--line-height: 1.07;       --text-hero--letter-spacing: -1.4px;
  --text-display: 40px;    --text-display--line-height: 1.1;     --text-display--letter-spacing: -0.8px;
  --text-title-1: 32px;    --text-title-1--line-height: 1.19;    --text-title-1--letter-spacing: -0.6px;
  --text-title-2: 24px;    --text-title-2--line-height: 1.25;    --text-title-2--letter-spacing: -0.36px;
  --text-title-3: 20px;    --text-title-3--line-height: 1.3;     --text-title-3--letter-spacing: -0.3px;
  --text-headline: 17px;   --text-headline--line-height: 1.41;   --text-headline--letter-spacing: -0.19px;
  --text-body: 16px;       --text-body--line-height: 1.5;        --text-body--letter-spacing: -0.18px;
  --text-body-sm: 14px;    --text-body-sm--line-height: 1.43;    --text-body-sm--letter-spacing: -0.15px;
  --text-label: 15px;      --text-label--line-height: 1.33;      --text-label--letter-spacing: -0.15px;
  --text-caption: 12px;    --text-caption--line-height: 1.33;
  --text-micro: 11px;      --text-micro--line-height: 1.27;      --text-micro--letter-spacing: 0.22px;
  --text-price: 28px;      --text-price--line-height: 1.14;      --text-price--letter-spacing: -0.56px;

  --radius-tag: 8px;
  --radius-sm: 12px;
  --radius-icon: 14px;
  --radius-md: 16px;
  --radius-image: 20px;
  --radius-card: 24px;
  --radius-sheet: 32px;

  --shadow-xs: 0 1px 2px rgba(16, 40, 80, 0.06);
  --shadow-sm: 0 2px 8px rgba(16, 40, 80, 0.06), 0 1px 2px rgba(16, 40, 80, 0.04);
  --shadow-md: 0 12px 28px -8px rgba(16, 60, 120, 0.14);
  --shadow-lg: 0 20px 48px -12px rgba(16, 60, 120, 0.20);
  --shadow-cta: 0 10px 20px -8px rgba(10, 120, 209, 0.55);
  --shadow-ember: 0 10px 20px -6px rgba(232, 90, 42, 0.50);

  --ease-standard: cubic-bezier(0.2, 0.8, 0.2, 1);
  --ease-sheet: cubic-bezier(0.32, 0.72, 0, 1);
  --ease-bounce: cubic-bezier(0.34, 1.56, 0.64, 1);
}
```

### TypeScript tokens (`tokens.ts`)

```ts
export const color = {
  sky: { 50: '#F0F8FF', 100: '#E3F2FE', 200: '#C9E8FF', 300: '#8FD0FD', 400: '#4DB8FC', 500: '#1FA4FC', 800: '#0B568F', 900: '#092C52' },
  action: { DEFAULT: '#0A78D1', hover: '#0A6EC0', pressed: '#095EA6' },
  ink: { DEFAULT: '#141A2A', soft: '#4A5468', muted: '#6B7489', faint: '#8A93A6', ghost: '#B6BECC' },
  night: '#0F1115',
  surface: { canvas: '#ECF1F7', base: '#FFFFFF', soft: '#F5F8FC', sunken: '#EFF2F6' },
  stroke: { hairline: '#E6EBF2', control: '#D5DDE8', strong: '#AEB8C8', focus: '#1FA4FC', glass: 'rgba(255,255,255,0.72)' },
  ember: { DEFAULT: '#E85A2A', light: '#FA7847', soft: '#FFEDE5', text: '#C2410C' },
  meadow: { DEFAULT: '#22A447', light: '#34C759', soft: '#E3F6E8', text: '#136B2F' },
  coral: { DEFAULT: '#F04E4E', soft: '#FFE8E8', text: '#B42323' },
  sun: { DEFAULT: '#F5B400', soft: '#FFF4D6', text: '#8A5A00' },
} as const;

export const gradient = {
  skyHero: 'linear-gradient(180deg, #2EB9F2 0%, #8FD0FD 55%, #E3F2FE 100%)',
  skyHeader: 'linear-gradient(180deg, #C9E8FF 0%, #FFFFFF 100%)',
  action: 'linear-gradient(180deg, #1A8CE6 0%, #0A78D1 100%)',
  ember: 'linear-gradient(180deg, #FA7847 0%, #E85A2A 100%)',
  progress: 'linear-gradient(90deg, #34C759 0%, #22A447 100%)',
  strokeGlass: 'linear-gradient(180deg, rgba(255,255,255,.95), rgba(255,255,255,.15))',
} as const;

type TextStyle = { size: number; lineHeight: number; weight: 400 | 500 | 600 | 700; tracking: number; tnum?: boolean; upper?: boolean };
export const text: Record<string, TextStyle> = {
  hero:      { size: 56, lineHeight: 1.07, weight: 700, tracking: -1.4 },
  display:   { size: 40, lineHeight: 1.1,  weight: 600, tracking: -0.8 },
  title1:    { size: 32, lineHeight: 1.19, weight: 600, tracking: -0.6 },
  title2:    { size: 24, lineHeight: 1.25, weight: 600, tracking: -0.36 },
  title3:    { size: 20, lineHeight: 1.3,  weight: 600, tracking: -0.3 },
  headline:  { size: 17, lineHeight: 1.41, weight: 600, tracking: -0.19 },
  body:      { size: 16, lineHeight: 1.5,  weight: 400, tracking: -0.18 },
  bodySmall: { size: 14, lineHeight: 1.43, weight: 400, tracking: -0.15 },
  label:     { size: 15, lineHeight: 1.33, weight: 600, tracking: -0.15 },
  caption:   { size: 12, lineHeight: 1.33, weight: 500, tracking: 0 },
  micro:     { size: 11, lineHeight: 1.27, weight: 600, tracking: 0.22 },
  microCaps: { size: 11, lineHeight: 1.27, weight: 700, tracking: 0.66, upper: true },
  price:     { size: 28, lineHeight: 1.14, weight: 700, tracking: -0.56, tnum: true },
  stat:      { size: 20, lineHeight: 1.2,  weight: 700, tracking: -0.3, tnum: true },
};

export const font = {
  sans: "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  features: "'cv11', 'ss01'",
} as const;

export const space = { 2: 2, 4: 4, 6: 6, 8: 8, 12: 12, 16: 16, 20: 20, 24: 24, 32: 32, 40: 40, 48: 48, 64: 64, 96: 96, 128: 128 } as const;

export const radius = { tag: 8, sm: 12, icon: 14, md: 16, image: 20, card: 24, sheet: 32, pill: 9999 } as const;

export const shadow = {
  xs: '0 1px 2px rgba(16,40,80,0.06)',
  sm: '0 2px 8px rgba(16,40,80,0.06), 0 1px 2px rgba(16,40,80,0.04)',
  md: '0 12px 28px -8px rgba(16,60,120,0.14)',
  lg: '0 20px 48px -12px rgba(16,60,120,0.20)',
  cta: '0 10px 20px -8px rgba(10,120,209,0.55)',
  ember: '0 10px 20px -6px rgba(232,90,42,0.50)',
  glassInset: 'inset 0 1px 0 rgba(255,255,255,0.85)',
  focus: '0 0 0 2px #FFFFFF, 0 0 0 4px #1FA4FC, 0 0 0 8px #E3F2FE',
} as const;

export const motion = {
  duration: { fast: 120, base: 200, slow: 320, sheet: 480 },
  ease: {
    standard: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    sheet: 'cubic-bezier(0.32, 0.72, 0, 1)',
    bounce: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  },
} as const;

export const breakpoint = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 } as const;
export const layout = { container: 1200, sidebar: 248, topbar: 72, dock: 64, touchMin: 44 } as const;

export type StatusTone = 'transit' | 'success' | 'pending' | 'error';
export const status: Record<StatusTone, { bg: string; fg: string }> = {
  transit: { bg: color.sky[100], fg: color.sky[800] },
  success: { bg: color.meadow.soft, fg: color.meadow.text },
  pending: { bg: color.sun.soft, fg: color.sun.text },
  error:   { bg: color.coral.soft, fg: color.coral.text },
};
```
