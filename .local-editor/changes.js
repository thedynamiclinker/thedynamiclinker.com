const manifest = JSON.parse(document.getElementById("changes-data").textContent);
const markers = new Map(Array.from(document.querySelectorAll("[data-change-id]"),
  (marker) => [marker.dataset.changeId, marker]));
const fields = manifest.fields.map((field) => ({
  ...field,
  original: field.value,
  marker: markers.get(String(field.id)),
}));

const toolbar = document.createElement("header");
toolbar.className = "changes-toolbar";
toolbar.setAttribute("aria-label", "Local website editor");
toolbar.innerHTML = `
  <div class="wrap changes-toolbar-inner">
    <div class="changes-title"><span class="ld-mark" aria-hidden="true"></span> Website editor</div>
    <nav class="changes-pages" aria-label="Editable pages"></nav>
    <div class="changes-actions">
      <button type="button" data-changes-all>All text</button>
      <button type="button" data-changes-mode>Preview</button>
      <button type="button" data-changes-save>Save changes</button>
    </div>
    <p class="changes-status" role="status"></p>
  </div>`;
document.body.prepend(toolbar);
document.body.classList.add("changes-page");
const navigation = toolbar.querySelector(".changes-pages");
for (const page of manifest.pages) {
  const link = document.createElement("a");
  link.href = page.url;
  link.textContent = page.label;
  if (page.key === manifest.page) link.setAttribute("aria-current", "page");
  navigation.append(link);
}

const dialog = document.createElement("dialog");
dialog.className = "changes-dialog";
dialog.setAttribute("aria-labelledby", "changes-dialog-title");
dialog.innerHTML = `
  <div class="changes-dialog-head">
    <h2 id="changes-dialog-title">All text</h2>
    <button type="button" data-changes-close>Close</button>
  </div>
  <div class="changes-dialog-body">
    <label class="changes-field">
      <span>Find text</span>
      <input type="search" id="changes-find" autocomplete="off" autofocus>
    </label>
    <div class="changes-fields"></div>
    <p class="changes-no-match" hidden>No matching text.</p>
  </div>
  <div class="changes-dialog-foot">
    <p class="changes-status" role="status"></p>
    <button type="button" data-changes-save>Save changes</button>
  </div>`;
document.body.append(dialog);

const modeButton = toolbar.querySelector("[data-changes-mode]");
const search = dialog.querySelector("#changes-find");
const fieldList = dialog.querySelector(".changes-fields");
const saveButtons = document.querySelectorAll("[data-changes-save]");
const statusLines = document.querySelectorAll(".changes-status");
const directoryToolbar = document.querySelector(".directory-toolbar");
const directoryEmpty = document.querySelector(".empty-state");
const textControls = new Map();
const editableParents = new Map();
let revision = manifest.revision;
let editing = true;
let saving = false;
let message = "";
let failed = false;

function dirtyFields() {
  return fields.filter((field) => field.value !== field.original);
}

function renderStatus() {
  const count = dirtyFields().length;
  const pending = count === 1 ? "1 unsaved edit" : `${count} unsaved edits`;
  const hint = editing ? "Click highlighted text to edit." : "Preview mode";
  const status = saving ? "Saving…" : message || (count ? pending : hint);

  for (const line of statusLines) {
    if (line.textContent !== status) line.textContent = status;
    line.dataset.failed = String(failed);
  }
  for (const button of saveButtons) button.disabled = saving || count === 0;
}

function updateField(field, value, origin) {
  field.value = value;
  if (field.marker && origin !== field.marker) field.marker.textContent = value;
  const control = textControls.get(field.id);
  if (control && origin !== control) control.value = value;
  field.marker?.classList.toggle("changes-dirty", value !== field.original);
  message = "";
  failed = false;
  renderStatus();
}

for (const field of fields) {
  const marker = field.marker;
  if (!marker) continue;
  marker.addEventListener("input", () => updateField(field, marker.textContent, marker));
  marker.addEventListener("beforeinput", (event) => {
    if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak") event.preventDefault();
  });
  marker.addEventListener("drop", (event) => event.preventDefault());
  const parent = marker.closest("a, button");
  if (parent) editableParents.set(parent, parent.getAttribute("tabindex"));
}

// Headers, labels and copy inside links all keep their surrounding markup.
// In editing mode the marked segment takes focus in place of its link or button.
function setMode(enabled) {
  editing = enabled;
  document.body.classList.toggle("changes-editing", editing);
  modeButton.textContent = editing ? "Preview" : "Edit text";
  for (const { marker, label } of fields) {
    if (!marker) continue;
    if (editing) {
      marker.setAttribute("contenteditable", "plaintext-only");
      marker.setAttribute("role", "textbox");
      marker.setAttribute("aria-label", label);
    } else {
      marker.removeAttribute("contenteditable");
      marker.removeAttribute("role");
      marker.removeAttribute("aria-label");
    }
  }
  for (const [parent, tabIndex] of editableParents) {
    if (editing) parent.tabIndex = -1;
    else if (tabIndex === null) parent.removeAttribute("tabindex");
    else parent.setAttribute("tabindex", tabIndex);
  }
  if (directoryToolbar) directoryToolbar.hidden = false;
  if (directoryEmpty) directoryEmpty.hidden = !editing;
  message = "";
  failed = false;
  renderStatus();
}

function findFields() {
  const needle = search.value.trim().toLowerCase();
  let found = false;
  for (const field of fields) {
    const control = textControls.get(field.id);
    const matches = `${field.label} ${field.value}`.toLowerCase().includes(needle);
    control.closest("label").hidden = !matches;
    if (matches) found = true;
  }
  dialog.querySelector(".changes-no-match").hidden = found;
}

function openAllText() {
  if (textControls.size === 0) {
    for (const field of fields) {
      const row = document.createElement("label");
      row.className = "changes-field";
      const caption = document.createElement("span");
      caption.textContent = field.label;
      const control = document.createElement(field.kind === "attribute" ? "input" : "textarea");
      control.dataset.changeField = field.id;
      control.value = field.value;
      control.addEventListener("input", () => updateField(field, control.value, control));
      textControls.set(field.id, control);
      row.append(caption, control);
      fieldList.append(row);
    }
  }
  findFields();
  dialog.showModal();
  search.focus();
}

async function save() {
  const snapshot = new Map(dirtyFields().map((field) => [field, field.value]));
  if (saving || snapshot.size === 0) return;
  saving = true;
  failed = false;
  renderStatus();
  try {
    const response = await fetch("/__changes/save", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Changes-Token": manifest.token },
      body: JSON.stringify({
        page: manifest.page,
        revision,
        changes: Object.fromEntries(Array.from(snapshot, ([field, value]) => [field.id, value])),
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not save changes.");
    if (typeof result.revision !== "string") throw new Error("Could not confirm that your changes were saved.");
    revision = result.revision;
    for (const [field, value] of snapshot) {
      field.original = value;
      field.marker?.classList.toggle("changes-dirty", field.value !== value);
    }
    message = dirtyFields().length ? "Saved earlier edits. Newer edits are unsaved." : `Saved to ${manifest.page}.`;
  } catch (error) {
    message = error.message;
    failed = true;
  } finally {
    saving = false;
    renderStatus();
  }
}

document.addEventListener("click", (event) => {
  if (!editing) return;
  const link = event.target.closest("a, button");
  if (!editableParents.has(link)) return;
  event.preventDefault();
  const marker = event.target.closest("[data-change-id]") ?? link.querySelector("[data-change-id]");
  if (marker && document.activeElement !== marker) marker.focus({ preventScroll: true });
}, { capture: true });

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    void save();
  }
  if (editing && event.key === "Enter" && !event.isComposing && event.target.closest("[data-change-id]")) {
    event.preventDefault();
  }
});

window.addEventListener("beforeunload", (event) => {
  if (dirtyFields().length === 0 && !saving) return;
  event.preventDefault();
  event.returnValue = true;
});

toolbar.querySelector("[data-changes-all]").addEventListener("click", openAllText);
modeButton.addEventListener("click", () => setMode(!editing));
dialog.querySelector("[data-changes-close]").addEventListener("click", () => dialog.close());
search.addEventListener("input", findFields);
for (const button of saveButtons) button.addEventListener("click", save);

new ResizeObserver(() => {
  document.body.style.setProperty("--changes-toolbar-height", `${toolbar.offsetHeight}px`);
}).observe(toolbar);
setMode(true);
