"use strict";
(() => {
    const panel = document.getElementById("checkpoint-panel");
    const restart = document.getElementById("restart"), restartPanel = document.getElementById("restart-panel");
    const confirmRestart = document.getElementById("restart-confirm"), cancelRestart = document.getElementById("restart-cancel");
    const restartStatus = document.getElementById("restart-status");
    const field = id => document.getElementById("checkpoint-" + id);
    const list = field("list"), name = field("name"), message = field("status");
    const maxBytes = 640 * 1024 * 1024;
    const engine = "ld0-dosbox-1";
    const magic = new TextEncoder().encode("DOSCHK1\n");
    const managed = ["auto", "previous", "undo"];
    const slotPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const validId = id => managed.includes(id) || slotPattern.test(id);
    const validName = value => typeof value === "string" && value.length > 0 && value.length <= 80 &&
        value === value.trim() && !/[\u0000-\u001f]/.test(value);
    let records = [], ready = false, starting = false, restoring = false, paused = false, automaticEnabled = true;
    let busy = false, periodic, quiet, automaticInFlight, backgroundSave, chain = Promise.resolve();
    let lastSaved = 0, inputGeneration = 0, capturedGeneration = 0;
    const date = ms => new Date(ms).toLocaleString();
    const url = id => "../checkpoint/" + id;
    const labels = {auto:"Automatic", previous:"Previous automatic"};

    function queue(action) {
        const promise = chain.then(action);
        chain = promise.catch(() => {});
        return promise;
    }
    function display(text) { message.textContent = text || ""; }
    function fail(error) {
        const text = error?.message || String(error);
        display(text);
        if (!panel.open && typeof status === "function") status(text, true);
    }
    async function checked(response) {
        if (!response.ok) {
            const text = (await response.text()).slice(0,180);
            throw new Error(text || "Checkpoint storage returned " + response.status);
        }
        return response;
    }
    function uuid() {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
        const h = Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
        return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join("-");
    }
    async function digest(bytes) {
        const result = await crypto.subtle.digest("SHA-256", bytes);
        return Array.from(new Uint8Array(result), b => b.toString(16).padStart(2,"0")).join("");
    }
    async function envelope(label, payload) {
        if (!(payload instanceof Uint8Array) || !payload.length || payload.length > maxBytes)
            throw new Error("The emulator returned an invalid checkpoint size");
        const header = new TextEncoder().encode(JSON.stringify({version:1, engine, name:label, savedAt:Date.now(),
            bytes:payload.length, sha256:await digest(payload)}));
        const prefix = new Uint8Array(12);
        prefix.set(magic);
        new DataView(prefix.buffer).setUint32(8, header.length);
        const blob = new Blob([prefix, header, payload], {type:"application/octet-stream"});
        if (blob.size > maxBytes) throw new Error("Checkpoint exceeds 640 MiB");
        return {blob, payload};
    }
    async function capture(label) { return envelope(label, await window.captureDosCheckpoint()); }
    async function stored(id) {
        const response = await checked(await fetch(url(id), {cache:"no-store"}));
        if (Number(response.headers.get("Content-Length")) > maxBytes) throw new Error("Checkpoint exceeds 640 MiB");
        const data = new Uint8Array(await response.arrayBuffer());
        if (data.length < 13 || data.length > maxBytes || !magic.every((x,i) => x === data[i]))
            throw new Error("Invalid checkpoint file");
        const length = new DataView(data.buffer).getUint32(8);
        if (!length || length > 4096 || length + 12 >= data.length) throw new Error("Invalid checkpoint header");
        const meta = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data.subarray(12,12+length)));
        const payload = data.subarray(12+length);
        if (meta.version !== 1 || meta.engine !== engine) throw new Error("Incompatible checkpoint version");
        if (!validName(meta.name) || !Number.isSafeInteger(meta.savedAt) || meta.savedAt <= 0 ||
                meta.bytes !== payload.length || await digest(payload) !== meta.sha256)
            throw new Error("Checkpoint is damaged");
        return {payload};
    }
    async function put(id, blob) { await checked(await fetch(url(id), {method:"POST", body:blob})); }
    function buttons() {
        restart.disabled = busy || !ready;
        confirmRestart.disabled = cancelRestart.disabled = busy;
        const selected = !!list.value && validId(list.value);
        field("create").disabled = busy || !ready;
        field("import").disabled = busy || typeof window.DOSHost?.importCheckpoint !== "function";
        field("restore").disabled = busy || !ready || !selected;
        field("export").disabled = busy || !selected || typeof window.DOSHost?.exportCheckpoint !== "function";
        field("delete").disabled = busy || !slotPattern.test(list.value);
    }
    async function refresh(selected = list.value) {
        const response = await checked(await fetch("../checkpoints.json", {cache:"no-store"}));
        const index = await response.json();
        if (!Array.isArray(index)) throw new Error("Checkpoint list is unavailable");
        records = index.filter(p => validId(p.id)).sort((a,b) => b.savedAt-a.savedAt);
        list.replaceChildren();
        for (const item of records) {
            const option = document.createElement("option");
            option.value = item.id;
            option.textContent = (labels[item.id] || item.name) + " · " + date(item.savedAt);
            list.appendChild(option);
        }
        if (records.some(p => p.id === selected)) list.value = selected;
        const last = records.find(p => p.id === "auto");
        field("last").textContent = !automaticEnabled ? "Automatic saving is paused." : last ?
            "Last automatic checkpoint: " + date(last.savedAt) : ready ? "Automatic saving is on." : "Waiting for DOS…";
        field("retry").hidden = automaticEnabled;
        buttons();
    }
    async function manual(action) {
        if (busy) return;
        busy = true; buttons();
        try { await queue(action); } catch (error) { fail(error); }
        finally { busy = false; buttons(); }
    }
    function auto() {
        if (!ready || !window.dosCheckpointReady || !automaticEnabled) return Promise.resolve();
        if (automaticInFlight) return automaticInFlight;
        automaticInFlight = queue(async () => {
            const generation = inputGeneration;
            const snap = await capture("Automatic");
            await put("auto",snap.blob);
            lastSaved = Date.now(); capturedGeneration = generation;
            if (panel.open) await refresh();
        }).catch(error => {
            fail(new Error("Automatic checkpoint failed: " + (error?.message || error)));
        }).finally(() => { automaticInFlight = undefined; });
        return automaticInFlight;
    }
    function guestInput() {
        if (!ready || paused || panel.open || !automaticEnabled) return;
        inputGeneration++;
        clearTimeout(quiet);
        const wait = Math.max(2000, 5000 - (Date.now() - lastSaved));
        quiet = setTimeout(() => { if (!paused && !busy && !document.hidden) void auto(); }, wait);
    }
    function schedule() {
        clearInterval(periodic);
        if (ready && !paused) periodic = setInterval(() => { if (!busy && !document.hidden && Date.now() - lastSaved >= 5000) void auto(); }, 20000);
    }
    async function start() {
        if (starting || ready || !window.dosCheckpointReady) return;
        starting = true;
        try {
            await refresh();
            const attempts = ["auto","previous"].filter(id => records.some(p => p.id === id));
            let restored = false, problem;
            for (const id of attempts) {
                try {
                    await window.restoreDosCheckpoint((await stored(id)).payload);
                    restored = true;
                    if (id === "previous") fail(new Error("Recovered the previous automatic checkpoint."));
                    break;
                } catch (e) { problem = e; }
            }
            if (!restored && problem) throw problem;
        } catch (error) {
            automaticEnabled = false;
            fail(new Error("Automatic restore unavailable: " + (error?.message || error)));
        } finally {
            await window.finishDosStartup?.();
            ready = true; starting = false; buttons();
            field("retry").hidden = automaticEnabled;
            schedule();
        }
    }
    function background() {
        paused = true; clearInterval(periodic); clearTimeout(quiet);
        if (!backgroundSave) backgroundSave = auto().then(() => {
            if (paused && ready && capturedGeneration < inputGeneration) return auto();
        }).finally(() => {
            if (paused) window.pauseDosForBackground?.();
        });
        return backgroundSave;
    }
    function foreground() {
        paused = false; backgroundSave = undefined;
        window.resumeDosFromBackground?.();
        schedule();
    }
    function close() {
        if (panel.open) panel.close();
    }
    document.getElementById("checkpoints").onclick = async () => {
        if (!panel.open) panel.showModal();
        window.showDosControls?.(false);
        try { await refresh(); } catch (e) { fail(e); }
    };
    restart.onclick = () => {
        restartStatus.textContent = "";
        restartPanel.showModal();
        window.showDosControls?.(false);
    };
    cancelRestart.onclick = () => restartPanel.close();
    restartPanel.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
    restartPanel.addEventListener("close", () => document.querySelector("canvas").focus({preventScroll:true}));
    confirmRestart.onclick = () => manual(async () => {
        restoring = true;
        try {
            restartStatus.textContent = "Saving your spot and starting Loom…";
            await put("undo", (await capture("Before restart")).blob);
            await window.restartDosLoom(async bytes => {
                await put("auto", (await envelope("Automatic", bytes)).blob);
            });
            automaticEnabled = true;
            lastSaved = Date.now(); capturedGeneration = inputGeneration;
            restartPanel.close();
        } catch (error) {
            restartStatus.textContent = "Could not start over: " + (error?.message || error);
        } finally { restoring = false; }
    });
    field("close").onclick = close;
    panel.addEventListener("close", () => {
        delete field("delete").dataset.confirm;
        window.DOSHost?.setCheckpointEditor?.(false);
        document.querySelector("canvas").focus({preventScroll:true});
    });
    name.addEventListener("focus", () => window.DOSHost?.setCheckpointEditor?.(true));
    name.addEventListener("blur", () => window.DOSHost?.setCheckpointEditor?.(false));
    list.onchange = () => { delete field("delete").dataset.confirm; buttons(); };
    field("create").onclick = () => manual(async () => {
        const label = name.value.trim();
        if (!validName(label)) { name.focus(); throw new Error("Enter a checkpoint name (up to 80 characters)."); }
        const id = uuid();
        display("Saving checkpoint…");
        await put(id, (await capture(label)).blob);
        name.value = ""; await refresh(id); display("Checkpoint saved.");
    });
    field("restore").onclick = () => manual(async () => {
        const id = list.value;
        restoring = true;
        try {
            display("Restoring checkpoint…");
            const chosen = await stored(id);
            const original = await capture("Before restore");
            await put("undo", original.blob);
            await window.restoreDosCheckpoint(chosen.payload);
            automaticEnabled = true;
            try { await put("auto", (await envelope("Automatic", chosen.payload)).blob); }
            catch (error) { throw new Error("Checkpoint restored, but the automatic copy could not be saved: " + error.message); }
            lastSaved = Date.now(); capturedGeneration = inputGeneration;
            await refresh(id); display("Checkpoint restored. Your prior session is under Before restore.");
        } finally { restoring = false; }
    });
    field("delete").onclick = () => manual(async () => {
        const id = list.value;
        const record = records.find(p => p.id === id);
        if (!record || !slotPattern.test(id)) return;
        // A second press confirms without relying on a native WebChromeClient dialog.
        if (field("delete").dataset.confirm !== id) {
            field("delete").dataset.confirm = id; display("Press Delete again to remove “" + record.name + "”."); return;
        }
        delete field("delete").dataset.confirm;
        await checked(await fetch(url(id), {method:"DELETE"})); await refresh(); display("Checkpoint deleted.");
    });
    field("import").onclick = () => window.DOSHost?.importCheckpoint?.(uuid());
    field("export").onclick = () => {
        const item = records.find(p => p.id === list.value);
        if (item) window.DOSHost?.exportCheckpoint?.(item.id, (labels[item.id] || item.name).replace(/[\\/]/g,"-")+".dosstate");
    };
    field("retry").onclick = () => { automaticEnabled = true; void auto().then(() => refresh()).catch(fail); };
    window.DOSCheckpoints = {
        background, foreground, input:guestInput,
        get restoring() { return starting || restoring; },
        imported: id => { if (validId(id)) refresh(id).then(() => display("Checkpoint imported. Select Restore to use it.")).catch(fail); },
        fileResult: display,
        beforeDriveSwitch: () => !ready || !automaticEnabled ? Promise.resolve() :
            queue(async () => { await put("auto", (await capture("Automatic")).blob); })
    };
    document.addEventListener("visibilitychange", () => { if (document.hidden) void background(); else foreground(); });
    window.addEventListener("pagehide", () => { void background(); });
    window.addEventListener("pageshow", foreground);
    window.addEventListener("dos-checkpoint-ready", () => { void start(); });
    if (window.dosCheckpointReady) void start();
    buttons();
})();
