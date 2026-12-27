---
name: Playlist Builder
description: Builds a class playlist section by section, with each section's feel first.
colors:
  strong-blue: "#1b329a"
  golden-yellow: "#f4b92e"
  golden-yellow-hover: "#ffcb4d"
  dark-navy: "#14235c"
  grey-blue: "#4a5683"
  mid-blue: "#7482b3"
  light-blue: "#cbd6f7"
  pale-blue: "#dfe6fa"
  paler-blue: "#edf1fc"
  faint-blue: "#dde3f4"
  bar-outline-blue: "#9fb0ee"
  white: "#ffffff"
  dark-brown: "#7d3410"
typography:
  display:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "4.25rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-.04em"
  display-phone:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-.04em"
  section-number:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-.03em"
  headline:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "1.4375rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-.015em"
  title:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.45
  note:
    fontFamily: "Figtree, Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: ".9375rem"
    fontWeight: 400
    lineHeight: 1.45
rounded:
  tag: "8px"
  field: "10px"
  card: "16px"
  sheet: "22px"
  pill: "24px"
spacing:
  xs: "8px"
  sm: "10px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.golden-yellow}"
    textColor: "{colors.dark-navy}"
    rounded: "{rounded.pill}"
    padding: "0 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.golden-yellow-hover}"
    textColor: "{colors.dark-navy}"
  button-outlined:
    backgroundColor: "{colors.white}"
    textColor: "{colors.dark-navy}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 18px"
    height: "44px"
  button-outlined-hover:
    backgroundColor: "{colors.paler-blue}"
  button-quiet:
    textColor: "{colors.strong-blue}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
    height: "44px"
  field:
    backgroundColor: "{colors.paler-blue}"
    textColor: "{colors.dark-navy}"
    rounded: "{rounded.field}"
    padding: "8px 12px"
    height: "44px"
  choice:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.pill}"
    padding: "0 14px 0 12px"
    height: "44px"
  section-card:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.card}"
    padding: "6px 14px 11px 0"
  class-sheet:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.sheet}"
  top-bar:
    backgroundColor: "{colors.strong-blue}"
    textColor: "{colors.white}"
    height: "64px"
  nav-current:
    backgroundColor: "{colors.white}"
    textColor: "{colors.strong-blue}"
    rounded: "{rounded.pill}"
  timeline-block:
    backgroundColor: "{colors.strong-blue}"
    textColor: "{colors.white}"
    rounded: "{rounded.field}"
    height: "44px"
  timeline-block-even:
    backgroundColor: "{colors.light-blue}"
    textColor: "{colors.dark-navy}"
  number-tag:
    backgroundColor: "{colors.pale-blue}"
    textColor: "{colors.strong-blue}"
    rounded: "{rounded.field}"
    size: "34px"
  new-tag:
    backgroundColor: "{colors.dark-navy}"
    textColor: "{colors.white}"
    rounded: "{rounded.tag}"
    padding: "1px 7px"
---

# Design System: Playlist Builder

## Overview

**Creative North Star: "The Exercise Manual"**

An exercise manual gives each move a number, a name and the result, all in one spread. This page does the same for a class. The sections and how each should feel are on one side; the class they make is on the other. The section numbers and the class length are the largest things on the working page, so they are what the eye finds first.

It is bright, plain and calm. A strong blue bar sits over a pale blue page, with white rounded sheets on it. One golden yellow button says what to do next. There are no pictures: the look comes from type, blocks of blue and a few small line icons.

It is not one long settings form. Settings stay shut until asked for, and the vibe box is always open.

**Key Characteristics:**

- Setup beside the class on a computer; two numbered steps on a phone.
- Large section numbers, a very large class length, and a numbered blue timeline.
- One font, Figtree, in a few clear sizes.
- Pill-shaped buttons, softly rounded boxes, flat sheets.
- Plain words beside every number and state.

## Colors

One family of blues does nearly all the work, with golden yellow for action and dark brown for problems.

### Primary

- **Strong Blue** (#1b329a): the top bar, section numbers, the class length, links, quiet buttons, and the odd blocks of the timeline. Also the fill of a button that is switched on, such as Lock.

### Secondary

- **Golden Yellow** (#f4b92e): the one next thing to do, such as Build class or Save to Spotify. Its text is dark navy.
- **Lighter Golden Yellow** (#ffcb4d): the same button under the pointer, with a dark navy outline.

### Tertiary

- **Dark Brown** (#7d3410): a problem or a time that is off, always with words that say so. It outlines a problem message and a field with a mistake in it.

### Neutral

- **Dark Navy** (#14235c): main text, the focus ring, and the New tag.
- **Grey Blue** (#4a5683): second text, such as hints, artists, song times and empty-box examples.
- **Mid Blue** (#7482b3): outlines of things to press or type in. Too light for text.
- **Light Blue** (#cbd6f7): the even blocks of the timeline, a button while it is pressed, and the line above the fixed bar on a phone.
- **Pale Blue** (#dfe6fa): the page, small number tags in the class, and notes set on a white sheet.
- **Paler Blue** (#edf1fc): boxes to type in, open swap choices, and an outlined button under the pointer.
- **Faint Blue** (#dde3f4): thin lines between songs. Decoration only.
- **Bar Outline Blue** (#9fb0ee): outlines of the Feedback and Menu buttons on the strong blue bar.
- **White** (#ffffff): cards, sheets, outlined buttons, and text on strong blue.

### Named Rules

**The Never Colour Alone Rule.** Colour is never the only cue, and red is never set against green. Every state also has a word, number, icon or shape. If the page were printed in grey, nothing would be lost.

**The One Next Thing Rule.** Yellow marks only the one next thing to do. When the next thing changes, the yellow moves with it: once setup changes, Build again takes it from Save to Spotify. On a computer, setup and class are side by side, so each has its own: Build class on the left, Save to Spotify on the right.

**The Number and Name Rule.** Sections are told apart by number and name, never by a colour of their own. The two timeline blues only take turns so the edges show. They mean nothing else.

## Typography

**Display Font:** Figtree (then Segoe UI, system-ui, -apple-system, sans-serif)
**Body Font:** Figtree, the same

**Character:** Friendly, round and easy to read at a glance. Figures all have the same width, so times line up and don't jump as they change.

### Hierarchy

- **Display** (700, 4.25rem on a computer, 3rem on a phone, line height 1, -.04em): the class length only, in strong blue. The words beside it, such as "Right on time", are 1.3125rem or 1.0625rem at 600.
- **Section Number** (700, 2.125rem, line height 1, -.03em): the number at the left of each section in setup.
- **Headline** (700, 1.4375rem, line height 1.2, -.015em): the title of a screen or main part. The welcome title is larger, at 3.5rem on a computer and 2.25rem on a phone.
- **Title** (700, 1.0625rem, line height 1.3): a section name in setup. In the class it is 1.1875rem.
- **Body** (400, 1rem, line height 1.45): everything else. Hints stop at 70 characters wide.
- **Label** (600, 1rem): buttons and song names. The yellow button is 700.
- **Note** (400, .9375rem): section notes in setup and the class. A song's artist and length are .875rem.

### Named Rules

**The Vibe Leads Rule.** Each section's vibe leads. In setup it is the first thing under the name, always open. In the class it sits right under the name in dark navy at 1.0625rem, above the smaller grey blue time note.

**The Fonts at Home Rule.** Fonts are self-hosted in `web/fonts/`, because the page's security policy blocks outside ones. Figtree ships as two files, Latin and extended Latin, with its licence beside them.

## Layout

**Computer (1000px of free width or more):** two columns, 24px apart, in a page up to 1480px wide. Setup is 400px to 476px; the class takes the rest. The class sheet stays put and scrolls inside itself, and the length and timeline stay at its top. Build class stays at the foot of the window while setup scrolls.

**Phone and anything narrower:** one step at a time, 1. Setup or 2. Class, chosen in the bar. The step's main button fills the width, 52px high, in a bar fixed at the bottom. From 700px the single column stops at 672px. Both sizes can do the same things, except that reading times off the Spotify window needs a computer.

**Other sizes:** Feedback can be pinned as a 380px rail from 1100px. The space it takes is counted, so the page can drop to one column beside it. Under 660px, the class sheet's row buttons show icons only. On a screen 560px high or less, only the main button stays fixed.

**Other screens:** Past classes stops at 1240px and Time a mixed playlist at 820px, each on white sheets.

**Rhythm:** 8px to 10px between things that belong together, 16px at a phone's edges, 24px between groups, and 32px inside the class sheet on a computer. Section cards sit 9px apart. Things to press or type in are at least 44px high.

## Elevation & Depth

The page is flat. Depth comes from white sheets on pale blue, not from shadows. A shadow means that something is floating over the page for now.

### Shadow Vocabulary

- **Float** (`box-shadow: 0 8px 30px rgb(20 35 92 / .28)`): the phone menu, song suggestions, a problem message, the Feedback window and the close button on an enlarged screenshot.
- **Bar line** (`box-shadow: 0 -1px 0 #cbd6f7`): the top edge of the fixed bar on a phone.

### Named Rules

**The Only Floating Things Rule.** Only something that floats over the page has a shadow. Cards, sheets and buttons stay flat, and Feedback loses its shadow when pinned.

**Motion:** small and rare. Button colours change over .15s. After a build, the timeline arrives section by section, in the order it plays: .32s each, 45ms apart. With reduced motion set, it appears at once, and going to a section jumps there instead of gliding.

## Shapes

Everything pressable or on a sheet has soft corners. Buttons and choices are pills (24px). Boxes to type in, timeline blocks and number tags are gently rounded (10px). Section cards, panels and notes are rounder (16px), and the large sheets rounder still (22px). The New tag is 8px.

Buttons have a 1.5px outline and boxes to type in 1px. A removed section is a dashed 1px outline with no fill, with words that say it was removed. Icons are 20px line drawings, 1.7px thick with round ends, drawn in the page and in the colour of the words beside them.

**No raster images ship.** Screenshots an instructor adds in the page are theirs and are not part of the design.

## Components

### Buttons

Friendly pills that say what they do.

- **Primary:** golden yellow with dark navy bold text. At least 44px high; 48px for Build class on a computer and 52px for a phone's main button.
- **Outlined:** white with a mid blue outline, for other choices. Under the pointer it turns paler blue with a strong blue outline.
- **Quiet:** strong blue words with no fill or outline, for lesser actions such as Save this vibe. Under the pointer it gets a faint blue tint.
- **Focus:** a 3px dark navy ring, 2px out, with white in the gap. On the strong blue bar the ring is white.
- **Pressed:** light blue. **Off:** half see-through, or .3 for a song's own buttons.

### Section Card (signature)

A white card with a 56px column for its large number. Beside it are the name, the time or songs with a pencil, and the vibe box. The pencil opens the name, time, songs and source under a thin line. A time with a problem turns dark brown and bold, with words.

### Vibe Box (signature)

A full-width paler blue box with an example in it, such as "Like: strong and steady". Every section has one, whatever its songs come from. On a section set to Playlist, the vibe is a note for the instructor. It shows in the class but is never sent, and the card says "The vibe is a note for you".

### Timeline (signature)

One 44px block per section, as wide as its share of class. Strong blue and light blue take turns. Every block has its number; on a computer, those over 12% of class show the name too. Pressing one goes to that section.

### Class List

Each section starts with a number tag, its name and its length, then its vibe, then its time note. Songs are rows at least 52px high with a thin line above. Lock and Swap have an icon and a word on a computer, and an icon with a spoken name on a phone. A lock that is on fills with strong blue and its icon shuts. A song that wasn't there before has a dark navy tag that says New.

### Choices

White pills holding a real radio button. The chosen one has its dot filled, a thicker strong blue outline and bolder words.

### Fields

Paler blue with a mid blue outline that turns strong blue under the pointer. Class type and Length sit on the page, so they are white. A mistake gets a 2px dark brown outline and a sentence saying what is wrong.

### Navigation

A strong blue bar, 64px high, that stays at the top. The current screen is a white pill with strong blue bold words. On a phone the screens move into a Menu, and the two steps sit under the bar.

### Messages

News sits on a white strip at the top of the page. A problem floats over the page with a 2px dark brown outline, and says what happened and what to do. Both have a close button.

## Do's and Don'ts

### Do:

- **Do** pair every colour with a word, number, icon or shape.
- **Do** keep yellow (#f4b92e) for the one next thing to do, and move it when that changes.
- **Do** show a section's number and name together wherever there is room, and always the number.
- **Do** put the vibe first in a section, above its source and the note on its time.
- **Do** say on a Playlist section that the vibe is only a note.
- **Do** serve every font, script and design file from `web/`.
- **Do** keep saved formats readable by the previous release, and check with `python3 rollback.py` before a big release.
- **Do** keep things to press at least 44px high.
- **Do** give computer and phone the same choices, in the layout that suits each.

### Don't:

- **Don't** use colour as the only cue.
- **Don't** set red against green, or rely on telling them apart.
- **Don't** use yellow for decoration, status or a second choice.
- **Don't** give sections colours of their own.
- **Don't** send the vibe of a Playlist section anywhere. It is a note.
- **Don't** link to outside fonts. The page's security policy blocks them.
- **Don't** change a saved format in a way the previous release can't read.
- **Don't** add raster images to the design.
- **Don't** put shadows on cards, sheets or buttons that sit on the page.
- **Don't** use mid blue (#7482b3) for text. It is for outlines.
