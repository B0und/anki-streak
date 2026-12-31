---
name: Anki Streak website
description: Five illustrated editions of the same sample study day.
colors:
  switcher-base: "#191b20"
  switcher-link: "#ebecef"
  switcher-hover: "#393c43"
  switcher-current: "#fff"
  widget-base: "rgba(37,43,41,1.0)"
  widget-count: "rgb(255,253,248)"
  widget-label: "rgb(189,181,171)"
  widget-streak: "rgb(184,239,227)"
  journey-ink: "#092d54"
  journey-cream: "#fff9e9"
  journey-sea: "#0063a4"
  journey-red: "#bd361e"
  journey-sun: "#ffda56"
  press-paper: "#f7f4e7"
  press-ink: "#171611"
  press-spot: "#e7371b"
  press-blue: "#263dcb"
  press-stamp: "#c53117"
  press-second-paper: "#fcedc8"
  press-second-ink: "#261631"
  press-second-spot: "#7532c2"
  press-second-blue: "#00684f"
  orbit-night: "#040b1b"
  orbit-ivory: "#fff8eb"
  orbit-sky: "#c1cfe5"
  orbit-sun: "#ffda9d"
  orbit-rule: "#a7bbe242"
  orbit-button-ink: "#251905"
  pocket-ink: "#302451"
  pocket-cave: "#302547"
  pocket-cream: "#fff8e9"
  pocket-gold: "#ffda59"
  desk-ink: "#1d3724"
  desk-paper: "#fffae9"
  desk-pencil: "#a73a19"
  desk-lake: "#083c39"
typography:
  switcher-label:
    fontFamily: "WidgetRoboto, sans-serif"
    fontWeight: 550
    fontSize: "14px"
    lineHeight: 1
  widget-count:
    fontFamily: "WidgetRoboto, sans-serif"
    fontWeight: 700
    fontSize: "65px"
  widget-label:
    fontFamily: "WidgetRoboto, sans-serif"
    fontWeight: 400
    fontSize: "18.75px"
  widget-streak:
    fontFamily: "WidgetRoboto, sans-serif"
    fontWeight: 700
    fontSize: "22.5px"
  journey-display:
    fontFamily: "Fugaz, sans-serif"
    fontSize: "min(7.05vw, 11svh, 124px)"
    fontWeight: 400
    lineHeight: 0.99
    letterSpacing: "-.035em"
  journey-body:
    fontFamily: "Barlow, sans-serif"
    fontSize: "clamp(18px, 1.45vw, 22px)"
    fontWeight: 500
    lineHeight: 1.5
  journey-label:
    fontFamily: "Condensed, sans-serif"
    fontSize: "clamp(14px, 1.17vw, 20px)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: ".085em"
  press-headline:
    fontFamily: "Schibsted Grotesk, sans-serif"
    fontSize: "clamp(60px, 6.7vw, 96px)"
    fontWeight: 850
    lineHeight: 0.96
    letterSpacing: "-.04em"
  press-body:
    fontFamily: "Schibsted Grotesk, sans-serif"
    fontSize: "18px"
    fontWeight: 520
    lineHeight: 1.35
    letterSpacing: "-.025em"
  orbit-display:
    fontFamily: "Orbit Newsreader, Georgia, serif"
    fontSize: "clamp(3.2rem, min(48vw, 77svh, 790px) * .114, 6rem)"
    fontWeight: 400
    lineHeight: 0.96
    letterSpacing: "-.033em"
  orbit-body:
    fontFamily: "Orbit Hanken, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  pocket-headline:
    fontFamily: "Pocket Pixel, Pocket Nunito, sans-serif"
    fontSize: "clamp(2.3rem, 4.7vw, 4.5rem)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-.03em"
  pocket-body:
    fontFamily: "Pocket Nunito, sans-serif"
    fontSize: "1.12rem"
    fontWeight: 670
    lineHeight: 1.55
  desk-display:
    fontFamily: "Caprasimo, serif"
    fontSize: "clamp(57px, min(6.7vw, 10.6svh), 126px)"
    fontWeight: 400
    lineHeight: 0.99
    letterSpacing: "-.029em"
  desk-body:
    fontFamily: "Onest, sans-serif"
    fontSize: "clamp(17px, 1.35vw, 22px)"
    fontWeight: 460
    lineHeight: 1.52
    letterSpacing: "-.014em"
  desk-caption:
    fontFamily: "Kalam, cursive"
    fontSize: "clamp(17px, 1.48vw, 23px)"
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: "-.018em"
rounded:
  switcher: "40px"
  widget: "20px"
  journey-punch: "30px"
  press-action: "100px"
  orbit-action: "40px"
  pocket-action: ".54em"
  desk-action: "50px"
  desk-card: "9px"
spacing:
  switcher-inset: "5px"
  switcher-gap: "6px"
  switcher-clearance: "16px"
  journey-section: "clamp(80px, 8.5vw, 150px)"
  press-gutter: "clamp(20px, 3.8vw, 88px)"
  orbit-gutter: "clamp(24px, 5vw, 92px)"
  pocket-download-gap: "18px"
  desk-section: "clamp(88px, 8vw, 136px)"
components:
  switcher:
    backgroundColor: "{colors.switcher-base}"
    textColor: "{colors.switcher-link}"
    typography: "{typography.switcher-label}"
    rounded: "{rounded.switcher}"
    padding: "{spacing.switcher-inset}"
  switcher-hover:
    backgroundColor: "{colors.switcher-hover}"
  switcher-current:
    backgroundColor: "{colors.switcher-current}"
    textColor: "{colors.switcher-base}"
  widget-compact:
    backgroundColor: "{colors.widget-base}"
    textColor: "{colors.widget-count}"
    typography: "{typography.widget-count}"
    rounded: "{rounded.widget}"
    width: "380px"
    height: "165px"
  journey-punch:
    backgroundColor: "{colors.journey-red}"
    rounded: "{rounded.journey-punch}"
  journey-punch-complete:
    backgroundColor: "{colors.journey-ink}"
  press-review:
    backgroundColor: "{colors.press-blue}"
    textColor: "{colors.press-paper}"
    padding: "1em 1.28em"
    rounded: "{rounded.press-action}"
  press-review-hover:
    backgroundColor: "{colors.press-ink}"
  press-review-second:
    backgroundColor: "{colors.press-second-blue}"
    textColor: "{colors.press-second-paper}"
  orbit-review:
    backgroundColor: "{colors.orbit-sun}"
    textColor: "{colors.orbit-button-ink}"
    padding: "10px 24px"
    rounded: "{rounded.orbit-action}"
  pocket-review:
    textColor: "{colors.pocket-cream}"
  pocket-get:
    backgroundColor: "{colors.pocket-gold}"
    textColor: "{colors.pocket-ink}"
    padding: ".56em 1.25em .62em"
    rounded: "{rounded.pocket-action}"
  desk-review:
    backgroundColor: "{colors.desk-paper}"
    textColor: "{colors.desk-ink}"
    rounded: "{rounded.desk-action}"
    padding: "0 1.15em"
  desk-get:
    backgroundColor: "{colors.desk-ink}"
    textColor: "{colors.desk-paper}"
    rounded: "{rounded.desk-action}"
    padding: ".86em 1.48em .92em"
  desk-get-hover:
    backgroundColor: "{colors.desk-lake}"
  desk-transparency:
    height: "48px"
    width: "100%"
  desk-card:
    rounded: "{rounded.desk-card}"
    width: "100%"
---

# Anki Streak website

## Overview

**Creative North Star — “One day, five editions”**

The same Sunday begins with six completed study days. One review changes the count, the streak and the cat’s expression. The surrounding artwork gives that small change a different scale in each edition, from a punched ticket to a new star in the sky.

This system covers the website in `blood/site`. The app supplies the widget. Each edition owns its illustration, typography, spacing and controls. The switcher stays in the same place across all five pages.

**Key Characteristics**

- A working sample with a readable count and a visible change of state.
- Five distinct compositions that adjust to the shape of the screen.
- A persistent row of numbered links for comparison.

## Colors

### Primary

Journey uses ticket red for the punch and selected station. Press prints the title in vermilion and uses cobalt for the review button and paper fan. Orbit uses warm gold for the review button, lit stars and italic emphasis. Pocket uses gold for the install key. Desk uses forest green for downloads and pencil red for the transparency control.

### Secondary

Journey pairs sea blue with yellow highlights. Press’s smiling rosette switches the entire sheet to butter paper, plum ink, violet type and green controls. The seal takes the violet ink too. Orbit uses pale blue for supporting text and translucent rules. Pocket carries deep violet from the outline of the handheld into the cave below. Desk darkens the download button to lake green on hover.

### Neutral

**The shared colors rule.** Keep the switcher charcoal and the sample widget in its own app colors when the surrounding artwork changes. The white selection identifies the current edition.

## Typography

The type tokens describe the wide layout. The family names match the local font aliases in `styles/`. Widget measurements use the compact Daily Progress drawing at its native size.

| Edition | Display and headings | Reading and controls |
| --- | --- | --- |
| Journey | Fugaz One on the poster and station signs | Barlow for copy and Barlow Condensed for ticket and departure labels |
| Press | Custom SVG lettering above tight, heavy Schibsted Grotesk headlines | Lighter weights of the same grotesk |
| Orbit | Newsreader with an italic word in gold | Hanken Grotesk with tabular figures |
| Pocket | Pixel art title and Pixelify Sans headings | Nunito for the instructions and status |
| Desk | Caprasimo headings with a drawn underline | Onest for controls and Kalam for handwritten captions |

**The widget type rule.** Keep Roboto, normal tracking and the original case inside the SVG. Scale the entire drawing with its container.

## Layout

- **Journey** switches to portrait artwork at 800px or a 4∶5 aspect ratio and narrower. Keep both halves of the ticket together. The stations and history stack at 760px.
- **Press** divides the opening into copy, fan and controls in a 24∶54∶22 grid. At 950px the fan spans two rows. At 680px the layout stacks, and the lettering can split over two lines.
- **Orbit** sizes the dial against both viewport axes. At 820px the moon moves inside the arc and the layout preview sits above its choices.
- **Pocket** aligns sprites and controls to a 320-unit shell. At 760px the 168-unit shell puts the controls below the screen. Short phones have a square shell.
- **Desk** frames the sample with tabletop objects. Square and tall artwork each have their own paper cat position. At 599px or an aspect ratio of 2∶3 and narrower the arrows flank the caption beneath the sample.

## Elevation & Depth

Journey casts a shadow around the ticket’s cut edges. Press builds depth by overlapping flat sheets. Orbit separates the widget from the observatory with a diffuse shadow. Pocket models raised keys with inset highlights. Desk casts soft shadows down and right from the paper and round controls.

## Shapes

The switcher has a continuous rounded edge. The widget keeps the app’s clipped corners. Journey repeats circles in its perforations and station stops. Press repeats the rosette in its seal. Orbit pairs concentric rings with a round-topped window. Pocket keeps the stepped edges of the sprites. Desk pairs round arrows with a slightly tilted, ruled flashcard.

## Components

**Edition switcher.** Center the five links above the bottom safe area. At 505px and below, keep only the current name visible alongside the numbers. Keep the full accessible names, `aria-current="page"` and white keyboard focus outline.

**Sample widget.** The app scene supplies compact (380 × 165) and tall (380 × 225) SVG frames. The first review completes Sunday. Journey and Desk can reset immediately. Press, Orbit and Pocket continue to 12 and 20 reviews before replay. Update the status text with the artwork.

| Edition | Input and feedback | Extra interaction |
| --- | --- | --- |
| Journey | Stamp the stub and choose a station to inspect a layout | Change from gulls to the night train and a shooting star |
| Press | Turn the fan, stamp the day and flip the widget to a tall view | Tap the smiling rosette to change inks |
| Orbit | Light the seventh star and complete the dotted arc | Tap the crescent to toggle meteors |
| Pocket | Cycle layouts on the D-pad and advance with A to make the courier hop | Press the star to change the orchard lighting |
| Desk | Turn through compact layouts and adjust background transparency in ten-point steps | Lift the paper cat to reveal a bilingual flashcard |

**Downloads and setup.** Pair each platform with its processor and file type. Keep installation instructions in native disclosures for Android and Linux.

## Do's and Don'ts

### Do

- Do pair the visual result of a review with a text status.
- Do keep keyboard focus visible on illustrated controls.
- Do preserve final states when reduced motion shortens animations.

### Don't

- Don't tint the widget text or portrait when changing the background transparency.
- Don't animate app screenshots. Use the original illustration layers for motion.
- Don't let an edition’s typography or colors leak into the switcher.
