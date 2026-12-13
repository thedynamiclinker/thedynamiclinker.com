# The Dynamic Linker

## Homepage

Change these homepage requirements when Jason specifically asks.

- Lead with “Toward a Pro Human AI Apocalypse” as the largest headline.
  Keep “The Root Enterprise.” and “Getting root on the universe, so you
  don't have to.” together below it.
- Title the directory “The orgs.” Put the column headings directly under
  the title. Keep them exactly as written in all four appearances.
  - `We | the subject | human minds as experience`
  - `Us | the objects | humans minds as computation`
- Give every org one tile with the same width and height at a given screen
  size. Keep its name and featured work inside the tile’s single link to
  the org’s landing page. Keep deep links and purchases on the owning sites.
  Keep the three book anchors and the We and Us column anchors on the hub.
- Follow the grid with one centered LD tile linking to
  `https://github.com/thedynamiclinker`. Its entire description is
  `$ ld pluribus* -o unum`. This tile takes the place of the Public
  repositories section.
- Feature Gilgamesh, Enuma Elish, and Hello World in that order in the Old
  World Books tile. Give “Our species' first book,” “Our species' first
  creation story,” and “Our species' first joke” the larger type. Put each
  work’s title beneath its feature heading. Follow the same hierarchy on
  the Old World gateway. The joke itself lives on Old World Books in
  Hello World. Use its opening page for the hub preview.
- In Old World Code, put Unix v0 above Rubberhose. Use the owning sites’
  published preview images.
- Keep the Burn Math Class cover lettering and “Where mathematics goes now
  that problem-solving is automated. (2016, Basic Books).” inside the
  New Human School tile.
- Split New Human Shell between YHWH and ix. Show `𐤉𐤄𐤅𐤄` in the
  Paleo Hebrew font with “Guess who's back?” underneath. Show one large
  `ιχ` with a medium-sized `unix → nix → ix` underneath and the caption
  “The second coming of unix.” Use the one horizontal arrow glyph for both
  steps.

Use Jason’s supplied wording and short phrases he already wrote. Look in
prior prompts, the relevant project sources and history, and `var/yamr`
for the right words. Check connected writing or conversation sources when
available. Keep the visible copy brief. Save new prose for places Jason
specifically asks you to write it.

## Hosting

The `site/new/` and `site/old/` directories hold the two shared front doors.
Use assets from the owning organization when the organization already publishes
them. Keep the `.org` sites canonical. The alternate short names redirect with
the path and query intact. `nhs` and `new` serve the same New Human page, and
`old` serves the Old World page. The same pages are available on the hub at
`/new/` and `/old/`.

Keep `/assets/new-human-school-seal.png` available for the Root Enterprise README.

Run `npx wrangler dev` from this checkout to preview the hub and the two
front doors. Add aliases in `worker.mjs` and `wrangler.jsonc` together. Deploy
from here with `npx wrangler deploy --assets <export-directory>` after
exporting the committed hub with Root’s `get websites` command. The separate,
more specific Android APK routes are managed on their own Workers.

## LD

The hub identifies as The Root Enterprise and keeps the homepage line
“Getting root on the universe, so you don't have to.” LD is the visual
signature. Use `site/assets/favicon.svg` for the shared mark, which traces
the paired corners in `include/ld.png` and the YHWH app. Put the Greek
section immediately after `LꞀ` and render `Λ → Δ` as Unicode text.

Edit “What is LD?” in `site/ld.html`. Keep the large LꞀ in the bundled
Noto Sans subset so both letters render sans in every appearance. State the LꞀ line
as “LD is LꞀ, which is obvious if you know the alphabet.” Link “the
alphabet” to `https://en.wikipedia.org/wiki/History_of_the_alphabet`.
Use Jason’s direct phrasing on this page. Use monospace for `/bin/ld`,
`/lib/ld`, and `L||ᴅ`, and sans for `Λ Δ`. Head the Sinai 358 section `ʾLD`
and keep `ʾLD LM` in its description. Keep the project's reading distinct
from the cited transliteration. Say that `||` means “or” in code, setting
“or” in small caps. Link to public YHWH installs and label source build
instructions by what they provide.
