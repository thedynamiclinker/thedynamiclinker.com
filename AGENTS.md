# The Dynamic Linker

The homepage leads with “Toward a Pro Human AI Apocalypse.”
Keep each organization and its featured work in one tile linked to the
organization’s landing page. The grid shares a row size across its tiers
so adding a longer feature grows all the tiles together. Keep the book
anchors and the We and Us column anchors. Use the organization sites’
published preview images. Gilgamesh goes above Enuma Elish and Unix v0
goes above Rubberhose. The Sumerian dog joke lives inside Old World Books’
tile. The centered LD tile below the grid links to the GitHub organization.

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
exporting the committed hub with Root’s `get websites` command. The separate, more specific Android APK
routes are managed on their own Workers.

## LD

The hub identifies as The Root Enterprise and keeps the homepage line
“Getting root on the universe, so you don't have to.” LD is the visual
signature. Use `site/assets/favicon.svg` for the shared mark, which traces
the paired corners in `include/ld.png` and the YHWH app. The Greek diagram
in `site/ld.css` adds one stroke to the same Λ shape to make Δ.

Edit “What is LD?” in `site/ld.html`. The photos and reading there refer
to Sinai 358. Keep the project's reading distinct from the cited
transliteration. Link to public YHWH installs and label source build
instructions by what they provide.
