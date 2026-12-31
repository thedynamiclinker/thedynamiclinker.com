# The Dynamic Linker

## Homepage

Change these homepage requirements when Jason specifically asks.

- Link the LD mark and “What is LD?” together on the left of the homepage
  masthead. Center “The Root Enterprise” and keep the appearance dial on the right.
  Lead with “Toward a Pro Human AI Apocalypse” as the largest headline
  and give “What are We?” its own prominent space in the first viewport.
  In every appearance, center the original paragraph below the motto and
  give it a modest increase in type size. Center “So What are We?” beneath
  it as one heading, with “So” on its own smaller line above “What are We?”
  Keep “The Root Enterprise.” and “Getting root on the universe, so you
  don't have to.” together as a smaller heading immediately below
  “Our story.”
- Start the directory with headings aligned with the two columns of tiles.
  Give each a name and descriptor on the first line and its purpose underneath.
  On phones, keep the headings visible while scrolling the directory. Keep
  We on the left and Us on the right through every tier. Reflow the contents
  inside each tile so the two paths stay visible together.
  - `We | the subject` above `Human minds as experience`
  - `Us | the objects` above `Humans minds as computation`
- Give every org one tile. Match tile width and height within each pair.
  Let each mobile tier fit its own content. Make each tile link to its org’s
  landing page. Give the Sumerian Dog Joke emblem its own link inside
  Old World Books. Keep the directory links to
  the owning sites and preserve the book, We, and Us anchors. Use `/#books`
  for the hub’s Books links. Give the
  organization marks prominent space beside their names.
- In the We The Nameless preview, put bold “The most famous book in
  human history.” above “We made it better.” Use the same two-paragraph
  pattern for Sudocode, with bold “Us, in two bits.” above “Computing,
  history, and how we built minds.”
- Follow the grid with one centered LD tile linking to
  `https://github.com/thedynamiclinker`. Center the LD mark and name together
  and center `$ ld pluribus* -o unum` on its own line underneath.
- Set the roles in the story sign-off in muted italic type without
  parentheses. Keep each name and its full role on one line on phones.
  J’s sign-off links discreetly to `site/yhwh/android/mobile/`. Keep that
  page unlisted and noindex with YHWH Mobile, YHWH Cloud, and We Board
  in the list. Their APKs live on separate download Workers. Show each
  upload time in the reader's time zone using a HEAD request to the APK.
  Use the original deployment timestamp only for an exact legacy ETag.
  Keep iPhone and iPad releases on the unlisted iOS page at `/yhwh/ios/`,
  reached through R’s COO sign-off. “Our team” in the masthead jumps to
  the sign-off at `/#team`.
- Keep mobile builds, app signing, billing integrations and deployment on
  hosted runners and Cloudflare. Both maintainers must be able to release
  from a phone. Never require a remembered local key path, running laptop,
  local service or terminal enrollment. Reuse the existing signing identities
  and family invites. See [mobile releases](tools/mobile-releases.md).
- Feature Gilgamesh, Enuma Elish, and Hello World in that order in the Old
  World Books tile. Give “Our species' first book,” “Our species' first
  creation story,” and “Our species' first joke” the larger type. In the
  hub tile, put Gilgamesh and Enuma Elish beneath separate Dingir signs
  beside their feature headings. Put “Sumerian Dog Joke” beneath the
  upright MUNUS sign from the 3000 BC illustration. Link the emblem to
  the top of Hello World at `https://old-world-books.org/hello-world/`.
  Reuse the same themed frame for all three signs.
- In Old World Code, put Rubberhose (keyhole) first and Python (`>>>`) second.
  Pair Unix v0 and Linux 0.01 in the bottom row with their `~ @` and `~ #`
  emblems at the outside edges. On phones, stack Linux 0.01 above Unix v0.
  Credit the young Julian Assange, Guido van Rossum, Ken Thompson, and
  Linus Torvalds under their respective titles.
  Set versions in Mono for YHWH for its slashed zero. Keep screenshots
  on the Old World Code homepage.
- Keep the Burn Math Class cover lettering and “Where mathematics goes now
  that problem-solving is automated. (2016, Basic Books).” inside the
  New Human School tile. Follow it with three matching rows for
  A Taste of Cun, The Alphabet, and The Big LD Dict. Set 𒈗 above 𒊩,
  Phoenician letters, and a small dictionary mark in their left column.
  Composite the three Burn Math Class cover words with
  `site/burn-lettering.css`. Use a charcoal backing in 明 to preserve
  the chalk colors on its light blue showcase.
- Split New Human Shell between YHWH and ix. Show `𐤉𐤄𐤅𐤄` in the
  Paleo Hebrew font, regular-weight YHWH, and “Guess who's back?” on three aligned
  rows. Align them with `ιχ`, `unix → nix → ix`, and “The second coming of
  unix” across the tile.

Use Jason’s supplied wording and short phrases he already wrote. Look in
prior prompts, the relevant project sources and history, and `var/yamr`
for the right words. Check connected writing or conversation sources when
available. Keep the visible copy brief. Save new prose for places Jason
specifically asks you to write it.

## Print orders

Link “Order a book” from Core to `/#order`, after the directory. Offer
Genesis and Samuel from We The Nameless and Sudocode, The Book of Roots.
Keep the rough draft and work in progress notices for Samuel and Sudocode
on the shelf, order form and checkout. Keep test mode obvious.

The alias and hub use the same `site/order.html` and `site/books.js`.
Keep `/api/books/` limited to customer actions in `books.mjs`. The shared
press in `notarealdeveloper/history.dog` owns the edition manifest, private
PDFs, price calculation, Stripe webhook and Lulu submission. See its
`docs/editions.md` to replace or validate an edition. Keep receipts in
URL fragments and provider credentials out of both sites. Run
`node --test tests/books.mjs` before exporting and check /#order and
/order?book=samuel on both domains after deploying.

## Appearances

Keep homepage wording, link targets, and content order in `site/index.html`.
Keep the four opening layouts in `site/home-hero.css` and the shared tile
layout in `site/enterprise.css`. Use `site/home-themes.css` for the homepage
base and 曰 background marks. The 明 and 月 homepage adjustments live in
`site/alternate-themes.css`. The enterprise palette, typography, and dial
come from `site/assets/root-theme/`. The right-hand control cycles
日 → 明 → 月 → 曰 in quarter turns and shows the active appearance at
twelve o'clock. Mount it on every page, including the gateways and
unlisted videos. The choice follows the reader within the same origin.
Keep the special heading fonts on the unlisted video pages.

The themed organization templates opt into the shared 曰 artwork with
`data-root-speech` on `<html>`. The shared glyphs, Wadi el-Hol tracing,
and credits live in `site/assets/root-theme/`. Start the artwork after
the lead section if it has `data-root-theme-fixed`, as the Sudocode
banner does. Keep the hub homepage’s own authored placement.

- 日 is the default. On wide screens, put a modest LD mark beside the motto
  and leave enough room for “Toward a Pro Human” to read as one line.
  Keep the rule between the motto and the opening paragraph.
- 明 is the modern light appearance. Keep the indigo question panel.
- 月 centers the motto on midnight ink with a faint grid. Set the
  open question in Instrument Serif, centered beneath the paragraph.
  Align the directory headings to the outside edges on wide screens.
- 曰 pairs the motto with the LD seal on wide screens. Keep Wadi
  el-Hol, cuneiform, Greek, LꞀ, and the full Phoenician alphabet in the
  background. Repeat the tracing and lettering in the directory, story,
  and welcome backgrounds. Share the 日 backgrounds and layout for the
  six paired organization tiles, including their showcases. Keep the
  sandstone LD tile.

## Gateways

Use aligned School/Shell and Books/Code pairs in `site/new/` and `site/old/`.
Pair Enuma Elish with Rubberhose, which carries the poem in its source.
Use readable wordmarks and terminal prompts in the small panels. Keep
page screenshots on the owning sites. Keep the logo PNGs, prominent org
marks on the owning sites, and GitHub avatars in sync. The New Human Shell
mark is white `a|b` on black in Noto Sans Mono Regular.

## Hosting

The `site/new/` and `site/old/` directories hold the two shared front doors.
Use assets from the owning organization when the organization already publishes
them. Keep the `.org` sites canonical. The alternate short names redirect with
the path and query intact. `nhs` and `new` serve the same New Human page, and
`old` serves the Old World page. The same pages are available on the hub at
`/new/` and `/old/`.

Keep `/assets/new-human-school-seal.png` available for the Root Enterprise README.

Keep `ld0.org` in its Cloudflare account. `wrangler.aliases.jsonc` attaches it
to the Worker in `alias.mjs`, which serves the live hub and keeps same-site
links and redirects on the alias. Push changes to the forwarding Worker
or its configuration to master. The [LD0 alias workflow](.github/workflows/ld0-alias.yml)
checks Cloudflare access and verifies both origins. For a manual retry select
**Publish**. If the hub token cannot reach the alias account, configure
`CLOUDFLARE_ALIAS_API_TOKEN` in the hub's GitHub Actions secrets with access
to the existing forwarding Worker and its ld0.org route. Ordinary site and
app edits go through the hub publisher independently.

Run `npx wrangler dev` from this checkout to preview the hub and the two
front doors. Add aliases under `thedynamiclinker.com` in `worker.mjs` and
`wrangler.jsonc` together. Push site, hub Worker, Ancestral service and book proxy
changes to master. The hosted publish-hub workflow exports committed assets,
keeps the existing Worker settings and verifies both domains. Use Update apps
on master to retry a publisher without a checkout. The separate,
more specific Android APK routes are managed on their own Workers.

### Mobile releases from a hosted workspace

For authorized releases from ChatGPT, prefer the connected GitHub app for
writes when the checkout has no push credentials. A public clone can fetch
without being able to push. Use the existing connection for the app and
the corresponding hub marker. Keep all release checks and approval controls.

Fetch master, review the staged diff and verify the GitHub tree matches
`git write-tree`. Advance master with the fetched parent as `expected_sha`
and `force=false`. If master has moved, integrate the new work and recheck.
For Ancestral, use its `release/sync.py staged` output and update only
`.github/ancestral-source.txt` in the marker commit. For We Board, update
only the `weboard` field in `.github/android-previews.json`. Each marker
uses the full app commit at the tip of its master branch. Check both live
downloads and Update All after publishing.

## Astounding

Publish Spread Sheetmusic at `/astounding` from `site/astounding.html`.
Use Cormorant Garamond Medium Italic with curly double quotes for the
heading and Pinyon Script for the “Memento Mori” line below the note.
Keep the video controls and Jason's wording. Old World Books links here
from Hello World.
The web encode uses `img/astounding.mp4` from the Root checkout. From the
Root workspace, run:

```sh
ffmpeg -i img/astounding.mp4 -map 0:v:0 -map 0:a:0 -c:v libx264 \
  -preset fast -threads 4 -crf 21 -maxrate 1400k -bufsize 2800k \
  -c:a copy -movflags +faststart \
  src/thedynamiclinker/thedynamiclinker.com/site/img/astounding.mp4
```

Keep the MP4 under Cloudflare's 25 MiB static asset limit and serve byte
ranges for browser playback and seeking.

## YHWH and El

`site/yhwh-and-el.html` is the unlisted page reached through the profile
photo in `site/yhwh.html`. Keep that link on the image and the Exodus
reference in its caption. Let the biography follow the portrait directly.
Use Bible Gateway for biblical references in the biography. Cite 1 Esdras
4:45 in NRSVUE for the Edomites footnote.
Set the video page heading in the bundled Pinyon Script.

`site/img/yhwh-and-el.mp4` contains 1:04:34 through 1:12:32 from On The
Lamb video 5, `https://fukkot.com/5-do-it-yourself-apocalypse.mp4`. Use
the original MP4 as `source` and run this in Bash from the hub checkout
to rebuild the web clip:

```sh
work=$(mktemp -d)
video=(-ss 01:04:34 -i "$source" -t 478 -map 0:v:0 -vf scale=-2:540
       -c:v libx264 -preset veryfast -pix_fmt yuv420p
       -b:v 350k -maxrate 700k -bufsize 1200k -passlogfile "$work/encode")
ffmpeg "${video[@]}" -pass 1 -an -f null /dev/null &&
ffmpeg "${video[@]}" -pass 2 -map 0:a:0 -map_metadata -1 -map_chapters -1 \
  -c:a aac -b:a 72k -movflags +faststart site/img/yhwh-and-el.mp4
```

Check the clip's duration and size with `ffprobe` before exporting. The hub
serves byte ranges for both video pages from `worker.mjs`.

## LD

The hub identifies as The Root Enterprise and keeps the homepage line
“Getting root on the universe, so you don't have to.” LD is the visual
signature. Use `site/assets/favicon.svg` for the shared mark, which traces
the paired corners in `include/ld.png` and the YHWH app. Put the Greek
section immediately after `LꞀ`. Link “the alphabet” in the Greek paragraph
to New Human School’s The Alphabet PDF. Follow the paragraph with
“So basically, Λ → Δ.” in the same body type.

Edit “What is LD?” in `site/ld.html`. Keep the large LꞀ in the bundled
Noto Sans subset so both letters render sans in every appearance. State the LꞀ line
as “LD is LꞀ, which is obvious if you know the alphabet.” Link “the
alphabet” to `https://en.wikipedia.org/wiki/History_of_the_alphabet`.
Use Jason’s direct phrasing on this page. Use monospace for `/bin/ld`,
`/lib/ld`, and `L||D`, and sans for `Λ Δ`. Link `/bin/ld` to Wikipedia’s
“Linker (computing)” and `/lib/ld` to OSDev Wiki’s “Dynamic Linker.”
Head the Sinai 358 section with a wider serif `ʾLD`
and keep `ʾLD LM` in its description. Keep the project's reading distinct
from the cited transliteration. Keep Butin's photograph and drawing of
Sinai 358 together, with the Sinai 367 drawing from the earlier 曰 theme
alongside them under its own caption. Say that `||` means “or” in code, setting
“or” in small caps. Set the final row’s `LD` in the same regular-width
sans serif as `Λ Δ`.
Link the closing YHWH reference to Meet YHWH at `/yhwh`. Keep the Android APK
link and the desktop and iOS instructions in Downloads. Label source builds
by what they provide.
