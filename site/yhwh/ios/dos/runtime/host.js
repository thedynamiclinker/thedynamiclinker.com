"use strict";
(() => {
    const bar = document.querySelector("#web-toolbar");
    const menu = document.querySelector("#web-files");
    const ime = document.querySelector("#web-ime");
    const picker = document.querySelector("#web-import");
    let importSlot, focusAfterTap = false;
    // Mobile WebKit and Chromium synthesize a click after the pointer-up that
    // requested the keyboard. Keep that click from taking focus back to the canvas.
    document.querySelector("canvas").addEventListener("click", () => {
        if (focusAfterTap) { focusAfterTap = false; ime.focus({preventScroll:true}); }
    });
    document.addEventListener("pointerdown", () => { focusAfterTap = false; }, true);
    function report(message) {
        if (window.DOSCheckpoints?.fileResult) window.DOSCheckpoints.fileResult(message);
        else document.querySelector("#status").textContent = message;
    }
    function keyboard() {
        window.showDosControls?.(false);
        ime.focus({preventScroll:true});
        ime.setSelectionRange(ime.value.length, ime.value.length);
    }
    function commitText() {
        const entered = ime.value.replace(/^\u200b/, "");
        ime.value = "\u200b";
        if (entered) window.DOSInput?.text(entered);
    }
    ime.value = "\u200b";
    ime.addEventListener("keydown", e => {
        e.stopPropagation();
        if (e.isComposing) return;
        const name = e.key === "Enter" ? "Enter" : e.key === "Tab" ? "Tab" :
            ["Escape", "ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(e.key) ? e.key : null;
        if (name) { e.preventDefault(); window.DOSInput?.key(name); }
    });
    ime.addEventListener("keyup", e => e.stopPropagation());
    ime.addEventListener("beforeinput", e => {
        if (e.isComposing || e.inputType !== "deleteContentBackward") return;
        e.preventDefault(); window.DOSInput?.key("Backspace");
    });
    ime.addEventListener("input", e => { if (!e.isComposing) commitText(); });
    ime.addEventListener("compositionend", () => queueMicrotask(commitText));
    const fullHeight = () => document.documentElement.clientHeight;
    const updateViewport = () => {
        const visible = window.visualViewport?.height || fullHeight();
        document.body.style.height = Math.min(visible, fullHeight()) + "px";
        document.documentElement.style.setProperty("--web-ime-height", Math.max(0, fullHeight()-visible) + "px");
        window.fitDisplay?.();
    };
    window.visualViewport?.addEventListener("resize", updateViewport);
    window.addEventListener("resize", updateViewport);
    window.DOSHost = {
        setControlsVisible(visible) { bar.hidden = !visible; },
        controlsTimeoutMs() { return 4000; },
        showKeyboard() { focusAfterTap = true; keyboard(); },
        hideKeyboard() { if (document.activeElement === ime) ime.blur(); },
        displayHeightRatio() {
            const area = document.getElementById("viewport");
            const style = getComputedStyle(document.body);
            const height = fullHeight() - parseFloat(style.paddingTop || 0) - parseFloat(style.paddingBottom || 0);
            return area?.clientWidth ? height / area.clientWidth : 0;
        },
        importCheckpoint(id) { importSlot = id; picker.value = ""; picker.click(); },
        async exportCheckpoint(id, filename) {
            try {
                const file = await WebDOSDisk.readPoint(id);
                if (!file) throw Error("Checkpoint is missing");
                const link = Object.assign(document.createElement("a"), {
                    href:URL.createObjectURL(file), download:filename
                });
                document.body.appendChild(link); link.click(); link.remove();
                setTimeout(() => URL.revokeObjectURL(link.href), 60000);
                report("Checkpoint exported");
            } catch (e) { report(e.message); }
        }
    };
    picker.onchange = async () => {
        const file = picker.files[0];
        if (!file || !importSlot) return;
        const id = importSlot; importSlot = null;
        try { await WebDOSDisk.putPoint(id, file); window.DOSCheckpoints?.imported(id); }
        catch (e) { report(e.message); }
    };
    picker.addEventListener("cancel", () => { importSlot = null; report(""); });
    document.querySelector("#web-keyboard").onclick = keyboard;
    document.querySelector("#web-open-files").onclick = () => { window.holdDosControls?.(true); menu.showModal(); };
    menu.addEventListener("close", () => window.holdDosControls?.(false));
    for (const kind of ["keydown","keyup"]) menu.addEventListener(kind,e => e.stopPropagation());
    const screenButton = document.querySelector("#web-fullscreen");
    const standalone = () => window.navigator.standalone || matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches;
    if (document.fullscreenEnabled) {
        const updateFullScreen = () => screenButton.textContent = document.fullscreenElement ? "Leave full screen" : "Full screen";
        screenButton.onclick = async () => {
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
            } catch (e) { report(e.message); }
            menu.close();
        };
        document.addEventListener("fullscreenchange", updateFullScreen);
        updateFullScreen();
    } else screenButton.hidden = true;
    document.querySelector("#web-install").hidden = standalone();
    document.addEventListener("pointerdown", () => {
        navigator.storage?.persist?.().catch(() => {});
    }, {once:true,passive:true});
    const offline = document.querySelector("#web-offline");
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("../sw.js", {scope:"../"}).then(reg => {
            const worker = reg.installing;
            if (worker) worker.addEventListener("statechange", () => {
                if (worker.state === "redundant") offline.textContent = "Offline download interrupted. Reopen DOS while connected.";
            });
            return navigator.serviceWorker.ready;
        }).then(() => { offline.textContent = "Available offline"; })
          .catch(() => { offline.textContent = "Offline storage unavailable"; });
    } else offline.textContent = "Offline storage unavailable";
    updateViewport();
    // Keep two tabs from writing two different machines into the same autosave.
    async function start(lock) {
        if (!lock) {
            document.querySelector("#status").textContent = "DOS is open in another window. Close it, then reload here.";
            return;
        }
        const runtime = document.createElement("script");
        runtime.src = "runtime.js"; document.body.appendChild(runtime);
        await new Promise(() => {}); // Browser releases the lock when the document is destroyed.
    }
    if (navigator.locks) navigator.locks.request("org.ld0.dos.machine", {ifAvailable:true}, start)
        .catch(e => report("Could not start DOS: " + e.message));
    else start(true);
})();
