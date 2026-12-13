# The Dynamic Linker

Each cell in the enterprise grid links to the organization and features its
work in place. Keep the three book anchors on the homepage so existing links
reach the books. Books use the same banner treatment as the New Human Shell
link. The Burn Math Class banner lays three crops of the published cover
side by side. Keep purchase links beneath the banners. The New Human Shell
cell has one link to the organization landing page, with one half for YHWH
and one half for ix.
In the Old World row, link Hello World to the Sumerian dog joke and put it
above Gilgamesh, with Enuma Elish below. Lead Old World Code with Unix v0
before Rubberhose. Use the organization sites' published preview images.

The `site/new/` and `site/old/` directories hold the two shared front doors.
Use assets from the owning organization when the organization already publishes
them. Keep the `.org` sites canonical. The alternate short names redirect with
the path and query intact. `nhs` and `new` serve the same New Human page, and
`old` serves the Old World page. The same pages are available on the hub at
`/new/` and `/old/`.

Run `npx wrangler dev` from this checkout to preview the hub and the two
front doors. Add aliases in `worker.mjs` and `wrangler.jsonc` together. Deploy
from here with `npx wrangler deploy`. The separate, more specific Android APK
routes are managed on their own Workers.
