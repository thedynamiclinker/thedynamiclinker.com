# Local website editor

Run `make changes` or `make serve` from one of the four site checkouts. Open the loopback URL printed by Make. Both commands start in edit mode. Click outlined text to edit it, use **All text** to find copy and attributes such as image descriptions, and choose **Preview** to follow links and use buttons. **Save changes** or **Ctrl+S** (**Cmd+S** on macOS) writes to the source file in its checkout.

`make changes CHANGES_PORT=8082` and `make serve PORT=8082` choose a different port. The editor uses Python 3.10 or later. Local previews of the Obsidian notes also use Pandoc.

The `thedynamiclinker.com` preview opens the shared Root Enterprise homepage until a local `site/index.html` exists. Edits to the shared homepage go to the Root Enterprise checkout. **About Us** opens the LD vault note. The `wethenameless.com` preview opens the draft in `site/` and lists the original vault notes in the editor toolbar.

The editor lives in this checkout. The other launchers find it through the usual workspace layout. With a different layout, pass `EDITOR_DIR=/path/to/thedynamiclinker.com/.local-editor` to Make.
