# The Dynamic Linker

Each cell in the enterprise grid links to the organization and features its
work in place. Keep the three book anchors on the homepage so existing links
reach the books. Books use the same banner treatment as the New Human Shell
link. The Burn Math Class banner lays three crops of the published cover
side by side. Keep purchase links beneath the banners. The New Human Shell
cell has one link to the organization landing page, with one half for YHWH
and one half for ix.
In the Old World row, put Gilgamesh above Enuma Elish and Unix v0 above
Rubberhose. Put short links to `old-world-code.org/#python` and `#linux`
beneath Rubberhose, then the Git first-commit banner linking to
`old-world-code.org/git/`. Use the organization sites' published preview
images. Put the Sumerian dog joke banner last in the homepage's main content,
before the footer, and link it directly to the joke in Hello World.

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
