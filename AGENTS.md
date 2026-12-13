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
from here with `npx wrangler deploy`. The separate, more specific Android APK
routes are managed on their own Workers.
