"use strict";

// The native apps serve these same routes on loopback. Safari stores the responses
// on the device, including while the Home Screen app is offline.
window.WebDOSDisk = (() => {
    const base = new URL("../", document.baseURI);
    const maxFile = 640 * 1024 * 1024;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const database = new Promise((resolve, reject) => {
        const open = indexedDB.open("org.ld0.dos.web.v1", 1);
        open.onupgradeneeded = () => {
            for (const store of ["data", "points", "labels"]) open.result.createObjectStore(store);
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
    });
    async function read(store, key) {
        const db = await database;
        return new Promise((resolve, reject) => {
            const table = db.transaction(store).objectStore(store);
            const request = key === undefined ? table.getAll() : table.get(key);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    async function write(stores, apply) {
        const db = await database;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(stores, "readwrite");
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error || new Error("Storage transaction interrupted"));
            apply(tx);
        });
    }
    async function inspect(blob) {
        if (blob.size < 14 || blob.size > maxFile) throw Error("Invalid checkpoint size");
        const prefix = await blob.slice(0, 12).arrayBuffer();
        if (new TextDecoder().decode(prefix.slice(0, 8)) !== "DOSCHK1\n") throw Error("Expected a DOS checkpoint");
        const length = new DataView(prefix).getUint32(8);
        if (length < 1 || length > 4096 || 12 + length >= blob.size) throw Error("Invalid checkpoint header length");
        const h = JSON.parse(await blob.slice(12, 12 + length).text());
        if (h.version !== 1 || h.engine !== "ld0-dosbox-1" || typeof h.name !== "string" ||
            !h.name.trim() || h.name !== h.name.trim() || h.name.length > 80 || /[\u0000-\u001f]/u.test(h.name) ||
            !Number.isSafeInteger(h.savedAt) || h.savedAt <= 0 || h.bytes !== blob.size - 12 - length ||
            !/^[a-f0-9]{64}$/.test(h.sha256)) throw Error("Incompatible checkpoint");
        const digest = await crypto.subtle.digest("SHA-256", await blob.slice(12 + length).arrayBuffer());
        const actual = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, "0")).join("");
        if (actual !== h.sha256) throw Error("Checkpoint is damaged");
        return h;
    }
    async function putPoint(id, blob) {
        if (id !== "auto" && id !== "undo" && !uuid.test(id)) throw Error("Invalid checkpoint slot");
        const h = await inspect(blob);
        const db = await database;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(["points", "labels"], "readwrite");
            const points = tx.objectStore("points"), labels = tx.objectStore("labels");
            let reason;
            const writeNew = () => {
                points.put(blob, id);
                labels.put({id, name:h.name, savedAt:h.savedAt, bytes:blob.size}, id);
            };
            if (id === "auto") {
                const priorLabel = labels.get("auto");
                priorLabel.onsuccess = () => {
                    if (!priorLabel.result) { writeNew(); return; }
                    const previous = points.get("auto");
                    previous.onsuccess = () => {
                        if (previous.result) {
                            points.put(previous.result, "previous");
                            labels.put({...priorLabel.result, id:"previous"}, "previous");
                        }
                        writeNew();
                    };
                };
            } else if (id === "undo") {
                writeNew();
            } else {
                const keys = labels.getAllKeys();
                keys.onsuccess = () => {
                    if (!keys.result.includes(id) && keys.result.filter(k => uuid.test(k)).length >= 12) {
                        reason = "Delete a named checkpoint to make room";
                        tx.abort();
                    } else writeNew();
                };
            }
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error || new Error(reason || "Checkpoint could not be saved"));
        });
    }
    const fetchNetwork = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
        const url = new URL(input instanceof Request ? input.url : input, document.baseURI);
        if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return fetchNetwork(input, init);
        const path = url.pathname.slice(base.pathname.length);
        const method = (init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
        const body = () => new Response(init.body ?? input.body).blob();
        const point = /^checkpoint\/(auto|previous|undo|[0-9a-f-]{36})$/.exec(path);
        try {
            if (path === "changes.zip" && method === "GET") {
                const blob = await read("data", "drive");
                return blob ? new Response(blob) : new Response(null, {status:404});
            }
            if (path === "save.zip" && method === "POST") {
                const drive = await body();
                if (drive.size > maxFile) return new Response(null, {status:413});
                await write("data", tx => tx.objectStore("data").put(drive, "drive"));
                return new Response(null, {status:204});
            }
            if (path === "checkpoints.json" && method === "GET") return Response.json(await read("labels"));
            if (point) {
                const id = point[1];
                if (method === "GET") {
                    const file = await read("points", id);
                    return file ? new Response(file) : new Response(null, {status:404});
                }
                if (method === "POST") {
                    await putPoint(id, await body());
                    return new Response(null, {status:204});
                }
                if (method === "DELETE" && uuid.test(id)) {
                    await write(["points", "labels"], tx => {
                        tx.objectStore("points").delete(id);
                        tx.objectStore("labels").delete(id);
                    });
                    return new Response(null, {status:204});
                }
                return new Response(null, {status:405});
            }
            return fetchNetwork(input, init);
        } catch (error) {
            return new Response(error.message, {status:error.name === "QuotaExceededError" ? 507 : 400});
        }
    };
    return {putPoint, readPoint:id => read("points", id)};
})();
