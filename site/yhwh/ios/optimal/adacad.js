/* Single, editable Jacquard seed draft in AdaCAD's native 5.1.0 .ada
   workspace schema. No machine controls. Schema and reader checked against
   https://github.com/UnstableDesign/AdaCAD/tree/7ad1d2df1f9714cb3469f75d7f82a0a57e4702b9
   projects/ui/public/examples/first_workspace.ada, core/model/helper.ts,
   core/provider/file.service.ts and adacad-drafting-lib/src/draft/draft.ts. */
;(function () {
  'use strict';
  const MAX = 6250000; // AdaCAD's default draft area limit.
  function supported(m) {
    return !!m && Number.isInteger(m.nx) && Number.isInteger(m.ny) &&
      m.nx > 0 && m.ny > 0 && m.nx * m.ny <= MAX;
  }

  function material(id, name, color) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Check the yarn colours.');
    const c = parseInt(color.slice(1), 16);
    // Match the editor's default display thickness. No yarn count is inferred.
    return {id, name, color, stretch: 1, insert: true, visible: true, thickness: 100,
      diameter: 1, type: 0, notes: 'Display size only. Confirm yarn with the mill.',
      rgb: {r: c >> 16, g: (c >> 8) & 255, b: c & 255}};
  }

  function make(p, m) {
    if (!supported(m)) throw new Error('AdaCAD supports up to 6,250,000 crossings by default. Export the lift BMP for this grid.');
    const {nx, ny, up} = m;
    if (p.nx !== nx || p.ny !== ny || !(up instanceof Uint8Array) || up.length !== nx * ny ||
        ![p.mmW, p.mmH].every(n => Number.isFinite(n) && n > 0))
      throw new Error('Refresh the lift plan before exporting to AdaCAD.');
    for (let i = 0; i < up.length; i++)
      if (up[i] > 1) throw new Error('AdaCAD needs a binary lift plan.');
    // The IDs are local to this single-node workspace. The loom is Jacquard,
    // so the frame and treadle defaults are inactive user-interface settings.
    const id = 10000001, names = {ud_name: String(p.name || 'Optimal'), gen_name: 'Optimal'};
    const settings = {type: 'jacquard', units: 'in', epi: nx * 25.4 / p.mmW, ppi: ny * 25.4 / p.mmH};
    const pocket = p.pocket === true;
    if (pocket && (nx % 2 || ny % 2)) throw new Error('Alternating yarns need even grid counts.');
    // In double cloth, use distinct systems for the two yarn sets. Row zero
    // is the last pick of the repeat. The first pick is the bottom row.
    const cols = Array.from({length: nx}, (_, x) => pocket ? x % 2 : 0);
    const rows = Array.from({length: ny}, (_, y) => pocket ? (ny - 1 - y) % 2 : 1);
    const draft = {id, ...names, warps: nx, wefts: ny, compressed_drawdown: [],
      colSystemMapping: cols, colShuttleMapping: cols,
      rowSystemMapping: pocket ? rows : Array(ny).fill(0), rowShuttleMapping: rows};
    const small = Math.max(nx, ny) < 128;
    const workspace = {
      version: '5.1.0', type: 'mixer',
      workspace: {...settings, min_frames: 8, min_treadles: 10, show_materials: true,
        black_cell_up: true, number_threading: false,
        // Default, unflipped view. The first array row is the top of lift.bmp.
        selected_origin_option: 3, file_favorites: [], hide_mixer_drafts: false,
        show_advanced_operations: false, oversize_dim_threshold: 2500, max_draft_input_area: MAX},
      zoom: small ? {editor: 0.663, mixer: 0.303} : {editor: 0.087, mixer: 0.177},
      nodes: [{node_id: id, type: 'draft', topleft: {x: 64, y: 64}}],
      tree: [{node: id, parent: -1, inputs: [], outputs: []}],
      draft_nodes: [{node_id: id, draft_id: id, ...names, draft_visible: true,
        notes: 'Front face, ' + p.mmW + ' × ' + p.mmH + ' mm. End 1 left, pick 1 bottom. Black means warp up. Review with a mill before weaving.',
        loom: null, loom_settings: {...settings, frames: 8, treadles: 10},
        render_colors: true, scale: 1, compressed_draft: draft}],
      materials: [material(0, (pocket ? 'Odd ends and picks · ' : 'Warp · ') + (p.warpSpec || p.warp), p.warp),
        material(1, (pocket ? 'Even ends and picks · ' : 'Weft · ') + (p.weftSpec || p.weft), p.weft)],
      ops: [], notes: [], indexed_image_data: []
    };
    // Stream typed-array chunks into the only empty drawdown field instead of
    // boxing millions of cells as a second ordinary JS array on a phone.
    const json = JSON.stringify(workspace), marker = '"compressed_drawdown":[';
    const slot = json.indexOf(marker) + marker.length;
    const chunks = [];
    for (let i = 0; i < up.length; i += 16384) chunks.push(up.subarray(i, i + 16384).join(','));
    return json.slice(0, slot) + chunks.join(',') + json.slice(slot);
  }

  const api = {make, supported, MAX};
  if (typeof window !== 'undefined') window.AdaCad = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
