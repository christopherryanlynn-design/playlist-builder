# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

First, one Pilates instructor who builds a playlist for each class she teaches. She builds on a computer and on a phone about equally, so neither can be a cut-down version.

Later, other instructors. Someone opening it cold should be able to understand it, but her way of working comes first.

## Product Purpose

Builds a Spotify playlist that ends when class ends, with a song change where each section of class changes. It saves the instructor from adding up song lengths by hand. It has worked when the class she saves is one she can teach from, at the right length, without fixing it elsewhere.

## Positioning

It chooses whole songs so that class ends within 1 second of its length and each section ends on a song change. With Spotify's Mix on, the length is an estimate.

## Operating Context

- Before class: choose a class type, set the sections, build, swap or move songs, save to Spotify.
- The instructor plays class with Spotify's Mix on. She starts from Smart Reorder, listens to each transition, adjusts or reorders, then times the whole playlist to 50 minutes.
- After class: say how each section went, which shapes the next build.
- Music plays in Spotify, never in this app.

## Capabilities and Constraints

- [README.md](README.md) is the full record of what the app does. Design work keeps all of it unless a change is agreed.
- Static HTML, CSS and JavaScript with no build step or packages to install, published from `main` to GitHub Pages. The page's content security policy blocks outside fonts, scripts and images, so any must be served from `web/`.
- Spotify's policy: its content never goes to an AI model, and the app never mixes or overlaps songs. Spotify gives this app no BPM and no access to its Radio.
- Setup, vibes, past classes and song times are kept in each browser. They move between devices only by a setup file.
- Reading times off the Spotify window works on computers only. Screenshots work on any device.
- Terms in use: class type, section, vibe, Radio, exit song, extra songs, lock, swap, Mix.

## Brand Commitments

None. The name, wording and colours can all change (confirmed 2026-12-27). There is no logo.

## Evidence on Hand

- `web/sample.js` has made-up songs for showing the app without an account.
- There are no testimonials, user numbers or press. Don't invent any.

## Product Principles

1. The timing can be trusted. Say how close class is, and say plainly when a time is an estimate.
2. Each section's vibe makes the class. Getting the feel right section by section is as crucial as the timing, so vibe is a main choice in every section, never an extra.
3. The instructor has the last word. Locks, order and typed times survive whatever the app does next.
4. It works the first time, and she can recover without help.
5. Computer and phone are equals.
6. Say what happened and why, in plain words, where she is looking.

## Accessibility & Inclusion

- Colour is never the only cue. Name or number anything a colour marks.
- Never set red against green, and don't rely on telling them apart.
