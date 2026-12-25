"use strict";

const screenCanvas = document.querySelector("canvas");
const display = screenCanvas.getContext("2d", {alpha: false});
const viewport = document.querySelector("#viewport");
const controls = document.querySelector("nav");
const controlsToggle = document.querySelector("#controls-toggle");
const statusLine = document.querySelector("#status");
const saveButton = document.querySelector("#save");
const soundButton = document.querySelector("#sound");
let dos, pixels, sound, nextSoundTime = 0, zoomed = false, statusTimeout;
let checkpointBusy = false, checkpointRestoring = false, backgroundPaused = false, pickerMarker = "", checkpointBootBundle;
let loomBoot;
window.dosCheckpointReady = false;
const guestInputLocked = () => checkpointRestoring || backgroundPaused || window.DOSCheckpoints?.restoring;

let controlsTimer, controlsHeld = false;
window.setDosControlInsets = (left, right, bottom) => {
    const style = document.documentElement.style;
    style.setProperty("--edge-left", left + "px");
    style.setProperty("--edge-right", right + "px");
    style.setProperty("--edge-bottom", bottom + "px");
};
function showDosControls(visible) {
    clearTimeout(controlsTimer);
    controls.hidden = !visible;
    controlsToggle.setAttribute("aria-expanded", String(visible));
    controlsToggle.setAttribute("aria-label", visible ? "Hide controls" : "Show controls");
    window.DOSHost?.setControlsVisible?.(visible);
    if (visible && !controlsHeld) {
        const timeout = window.DOSHost?.controlsTimeoutMs?.() ?? 4000;
        if (timeout > 0) controlsTimer = setTimeout(() => {
            if (!controls.matches(":focus-within")) showDosControls(false);
        }, timeout);
    }
}
window.holdDosControls = held => {
    controlsHeld = held;
    showDosControls(true);
};
controlsToggle.onclick = event => {
    showDosControls(controls.hidden);
    if (event.detail > 0) screenCanvas.focus({preventScroll:true});
};
controls.addEventListener("pointerdown", () => clearTimeout(controlsTimer));
controls.addEventListener("pointerup", () => showDosControls(true));
controls.addEventListener("pointercancel", () => showDosControls(true));
controls.addEventListener("focusout", () => { if (!controls.hidden) showDosControls(true); });
showDosControls(true);

function status(message, temporary = false) {
    clearTimeout(statusTimeout);
    statusLine.textContent = message;
    if (temporary) statusTimeout = setTimeout(() => { statusLine.textContent = ""; }, 2700);
}

function fitDisplay() {
    // DOSBox reports the startup text screen as 640×400. Give each row more
    // height on portrait phones. The 320×200 EGA/VGA game uses its CRT aspect.
    const widthAvailable = viewport.clientWidth;
    const nativeRatio = window.DOSHost?.displayHeightRatio?.() || 0;
    // The keyboard clips the viewport. Scale against the app window with the keyboard closed.
    const fullHeight = nativeRatio > 0 ? widthAvailable * nativeRatio : viewport.clientHeight;
    if (widthAvailable <= 0 || fullHeight <= 0) return;
    const largeText = screenCanvas.width === 640 && screenCanvas.height === 400 && widthAvailable < fullHeight;
    viewport.classList.toggle("text", largeText);
    const aspect = largeText ? 0.75 : 4 / 3;
    const width = Math.min(widthAvailable, fullHeight * aspect) * (zoomed ? 1.75 : 1);
    const height = width / aspect;
    screenCanvas.style.width = width + "px";
    screenCanvas.style.height = height + "px";
    viewport.classList.toggle("pannable", zoomed || height > viewport.clientHeight + 1);
}
new ResizeObserver(fitDisplay).observe(viewport);
document.querySelector("#zoom").onclick = event => {
    zoomed = !zoomed;
    event.currentTarget.setAttribute("aria-pressed", zoomed);
    fitDisplay();
};

function sizeDisplay(width, height) {
    if (!width || !height) return;
    screenCanvas.width = width;
    screenCanvas.height = height;
    pixels = display.createImageData(width, height);
    pixels.data.fill(255);
    fitDisplay();
}
function drawFrame(rgb, rgba) {
    if (!pixels) return;
    if (rgba && rgba.length === pixels.data.length) pixels.data.set(rgba);
    else if (rgb) {
        for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
            pixels.data[j] = rgb[i];
            pixels.data[j + 1] = rgb[i + 1];
            pixels.data[j + 2] = rgb[i + 2];
        }
    } else return;
    display.putImageData(pixels, 0, 0);
}

// Audio comes from the emulated sound hardware. Unlock Web Audio on first interaction.
let soundEnabled = true;
async function unlockSound() {
    if (!soundEnabled) return;
    try {
        if (!sound) sound = new AudioContext({latencyHint: "interactive"});
        if (sound.state === "suspended") await sound.resume();
        soundButton.setAttribute("aria-pressed", sound.state === "running");
    } catch (error) { status("Audio: " + error.message, true); }
}
document.addEventListener("pointerdown", event => {
    if (event.target !== soundButton) unlockSound();
}, {passive: true});
soundButton.onclick = async () => {
    if (sound?.state === "running" && soundEnabled) {
        soundEnabled = false;
        await sound.suspend();
        soundButton.setAttribute("aria-pressed", "false");
        status("Sound off", true);
    } else {
        soundEnabled = true;
        await unlockSound();
        status("Sound on", true);
    }
};
const scheduledAudio = new Set();
function clearAudio() {
    for (const source of scheduledAudio) source.stop();
    scheduledAudio.clear();
    nextSoundTime = 0;
}
function playSamples(samples) {
    if (backgroundPaused || !soundEnabled || sound?.state !== "running" || !samples.length) return;
    const rate = dos.soundFrequency();
    if (rate < 8000) return;
    if (nextSoundTime - sound.currentTime > 0.3) return;
    const buffer = sound.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const source = sound.createBufferSource();
    source.buffer = buffer;
    source.connect(sound.destination);
    scheduledAudio.add(source);
    source.onended = () => scheduledAudio.delete(source);
    nextSoundTime = Math.max(nextSoundTime, sound.currentTime + 0.02);
    source.start(nextSoundTime);
    nextSoundTime += buffer.duration;
}

const namedKeys = {
    Escape:256, Enter:257, Tab:258, Backspace:259, Insert:260, Delete:261,
    ArrowRight:262, ArrowLeft:263, ArrowDown:264, ArrowUp:265,
    PageUp:266, PageDown:267, Home:268, End:269, CapsLock:280,
    ShiftLeft:340, ControlLeft:341, AltLeft:342, ShiftRight:344,
    ControlRight:345, AltRight:346, Space:32, Quote:39, Comma:44, Minus:45,
    Period:46, Slash:47, Semicolon:59, Equal:61, BracketLeft:91,
    Backslash:92, BracketRight:93, Backquote:96, NumpadEnter:257
};
function keyCode(code) {
    if (Object.hasOwn(namedKeys, code)) return namedKeys[code];
    if (/^Key[A-Z]$/.test(code) || /^Digit[0-9]$/.test(code)) return code.charCodeAt(code.length - 1);
    if (/^F([1-9]|1[0-2])$/.test(code)) return 289 + Number(code.slice(1));
    return undefined;
}
const held = new Set();
function physicalKey(event) {
    const code = keyCode(event.code);
    if (!dos || guestInputLocked() || event.isComposing || code === undefined || event.metaKey ||
        event.target.closest?.("dialog, input, textarea, [contenteditable=true]")) return;
    if (event.target.closest("button") && ["Space", "Enter", "NumpadEnter", "Tab"].includes(event.code)) return;
    event.preventDefault();
    const pressed = event.type === "keydown";
    if (pressed) { held.add(code); unlockSound(); } else held.delete(code);
    dos.sendKeyEvent(code, pressed);
    if (pressed) window.DOSCheckpoints?.input();
}
document.addEventListener("keydown", physicalKey);
document.addEventListener("keyup", physicalKey);
window.addEventListener("blur", () => {
    for (const code of held) dos?.sendKeyEvent(code, false);
    held.clear();
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const direct = "abcdefghijklmnopqrstuvwxyz0123456789 `-=[]\\;',./";
// Punctuation pairing is explicit to account for the US DOS keyboard layout.
const shiftedBase = new Map(Array.from("~!@#$%^&*()_+{}|:\"<>?").map((ch,i) =>
    [ch, "`1234567890-=[]\\;',./"[i]]));
function characterKeys(char) {
    if (char === "\r" || char === "\n") return [257];
    if (char === "\t") return [258];
    if (direct.includes(char)) return [char.toUpperCase().charCodeAt(0)];
    if (char >= "A" && char <= "Z") return [340, char.charCodeAt(0)];
    const base = shiftedBase.get(char);
    return base === undefined ? [] : [340, base.charCodeAt(0)];
}
let typing = Promise.resolve();
function queueKeys(strokes, automated = false) {
    if (!automated && (guestInputLocked() || document.activeElement?.closest("dialog"))) return;
    typing = typing.then(async () => {
        for (const keys of strokes) {
            if (!dos || !keys.length) continue;
            dos.simulateKeyPress(...keys);
            if (!automated) window.DOSCheckpoints?.input();
            // Loom polls its save-name field once per game tick. Android can commit a whole word at once.
            await delay(activeProgram === "LOOM" ? 150 : 26);
        }
    }).catch(error => status("Keyboard: " + error.message));
}
window.DOSInput = {
    text(value) { unlockSound(); queueKeys(Array.from(value.replace(/\r\n/g,"\n"), characterKeys)); },
    key(name) { const code = keyCode(name); if (code !== undefined) queueKeys([[code]]); }
};
document.querySelector("#escape").onclick = () => DOSInput.key("Escape");
document.querySelector("#f5").onclick = () => DOSInput.key("F5");

let pointer = null, shellInput = false, activeProgram = "";
let loomMouseEvents = Promise.resolve(), loomCursor = null;
const loomGraphics = () => activeProgram === "LOOM" && screenCanvas.width === 320 && screenCanvas.height === 200;
function queueLoomMouse(action) {
    const engine = dos;
    loomMouseEvents = loomMouseEvents.then(() => {
        if (engine && engine === dos && loomGraphics()) return action(engine);
    }).catch(error => status("Mouse: " + error.message));
}
function position(event, anchor = false) {
    const bounds = screenCanvas.getBoundingClientRect();
    const clamp = v => Math.max(0, Math.min(1, v));
    const x = clamp((event.clientX - bounds.left) / bounds.width);
    const y = clamp((event.clientY - bounds.top) / bounds.height);
    if (!loomGraphics()) {
        loomCursor = null;
        dos?.sendMouseMotion(x, y);
        return;
    }
    const target = [Math.min(319, Math.floor(x * 320)), Math.min(199, Math.floor(y * 200))];
    queueLoomMouse(async engine => {
        // This DOS interpreter polls relative motion at two mouse counts per pixel.
        // It can reposition its cursor between scenes. Anchor each new press at
        // the corner, let the game poll, then move directly to the tapped pixel.
        if (anchor || !loomCursor) {
            engine.sendMouseRelativeMotion(-2048, -2048);
            await delay(75);
            loomCursor = [0, 0];
        }
        engine.sendMouseRelativeMotion(2 * (target[0] - loomCursor[0]), 2 * (target[1] - loomCursor[1]));
        loomCursor = target;
    });
}
function mouseButton(button, pressed) {
    if (!loomGraphics()) {
        dos?.sendMouseButton(button, pressed);
        return;
    }
    queueLoomMouse(async engine => {
        // Preserve even a quick phone tap across the game's input polls.
        if (pressed) await delay(60);
        engine.sendMouseButton(button, pressed);
        if (pressed) await delay(80);
    });
}
function releasePointer(event) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const tap = event.type === "pointerup" && !pointer.dragged &&
        Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 8;
    if (pointer.shell) {
        if (tap && shellInput && pointer.button === 0) {
            showDosControls(false);
            window.DOSHost?.showKeyboard?.();
        }
    } else if (pointer.down) mouseButton(pointer.button, false);
    else if (tap) {
        position(event, true);
        mouseButton(pointer.button, true);
        mouseButton(pointer.button, false);
    }
    if (!pointer.shell && event.type === "pointerup" && (pointer.down || tap)) window.DOSCheckpoints?.input();
    pointer = null;
}
screenCanvas.oncontextmenu = event => event.preventDefault();
screenCanvas.onpointerdown = event => {
    if (pointer || !dos || guestInputLocked()) return;
    screenCanvas.focus({preventScroll:true});
    const button = event.button === 2 ? 1 : event.button === 1 ? 2 : 0;
    const down = event.pointerType === "mouse" || !viewport.classList.contains("pannable");
    pointer = {id:event.pointerId, x:event.clientX, y:event.clientY, button, down, shell:shellInput};
    screenCanvas.setPointerCapture(event.pointerId);
    if (pointer.shell) return;
    if (down) {
        position(event, true);
        mouseButton(button, true);
    }
};
screenCanvas.onpointermove = event => {
    if (guestInputLocked()) return;
    if (pointer?.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) >= 8) {
        pointer.dragged = true;
    }
    if (!shellInput && !pointer?.shell &&
        (event.pointerType === "mouse" || (pointer?.id === event.pointerId && pointer.down))) position(event);
};
screenCanvas.onpointerup = screenCanvas.onpointercancel = screenCanvas.onlostpointercapture = releasePointer;

async function optionalZip(path) {
    const result = await fetch(path, {cache:"no-store"});
    if (result.status === 404 || result.status === 204) return null;
    if (!result.ok) throw new Error(path + " returned " + result.status);
    return new Uint8Array(await result.arrayBuffer());
}
let pendingSave, hasMountedArchive = false;
function persistDrive() {
    if (pendingSave) return pendingSave;
    saveButton.disabled = true;
    pendingSave = (async () => {
        const bytes = await dos.persist(false);
        if (!(bytes instanceof Uint8Array)) throw new Error("DOS could not create a drive snapshot");
        const response = await fetch("../save.zip", {
            method:"POST", headers:{"Content-Type":"application/zip"}, body:bytes
        });
        if (!response.ok) throw new Error("Storage returned " + response.status);
    })().finally(() => { pendingSave = undefined; saveButton.disabled = false; });
    return pendingSave;
}
saveButton.onclick = async () => {
    if (!dos) return;
    try { await persistDrive(); status("Drive saved", true); }
    catch (error) { status("Save failed: " + error.message); }
};
document.querySelector("nav").addEventListener("click", () => screenCanvas.focus({preventScroll:true}));

// A guest snapshot can contain an older .jsdos/dosbox.conf. The worker extracts
// ZIPs after loose files, in bundle order. Send these few app files together as
// the final, uncompressed ZIP; a large imported drive never needs repacking.
async function systemZip(entries) {
    const local = [], directory = [];
    let localSize = 0, directorySize = 0;
    for (const [path, bytes] of entries) {
        const name = new TextEncoder().encode(path);
        let crc = -1;
        for (const byte of bytes) {
            crc ^= byte;
            for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
        }
        const header = new Uint8Array(30);
        const h = new DataView(header.buffer);
        h.setUint32(0, 0x04034b50, true);
        h.setUint16(4, 20, true);                       // ZIP version 2.0
        h.setUint16(12, 0x21, true);                    // 1980-01-01
        h.setUint32(14, ~crc, true);
        h.setUint32(18, bytes.length, true);
        h.setUint32(22, bytes.length, true);
        h.setUint16(26, name.length, true);
        const record = new Uint8Array(46);
        const d = new DataView(record.buffer);
        d.setUint32(0, 0x02014b50, true);
        d.setUint16(4, 20, true);
        record.set(header.subarray(4, 28), 6);
        if (path.endsWith("/")) d.setUint32(38, 0x10, true);
        d.setUint32(42, localSize, true);
        local.push(header, name, bytes);
        directory.push(record, name);
        localSize += header.length + name.length + bytes.length;
        directorySize += record.length + name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, localSize, true);
    return new Uint8Array(await new Blob([...local, ...directory, end]).arrayBuffer());
}

window.loomSaveBeforeSwitch = async () => {
    if (!dos) return false;
    try {
        await window.DOSCheckpoints?.beforeDriveSwitch();
        const files = await dos.fsTree();
        if (hasMountedArchive || files.nodes?.some(node => node.name.toLowerCase() !== ".jsdos")) {
            await persistDrive();
        }
        return true;
    } catch (error) {
        status("Could not save the current drive: " + error.message);
        return false;
    }
};
let choosing = false;
window.loomPickerClosed = () => {
    choosing = false;
    status("Type LOOM to choose your DOS copy.", true);
    screenCanvas.focus({preventScroll:true});
};
async function chooseLoom() {
    if (choosing) return;
    if (window.top !== window || typeof window.DOSHost?.chooseLoom !== "function") {
        status("Use Files to import your DOS copy of Loom.");
        return;
    }
    choosing = true;
    try {
        if (await window.loomSaveBeforeSwitch()) window.DOSHost.chooseLoom();
        else choosing = false;
    } catch (error) {
        choosing = false;
        status("Could not prepare the drive for import: " + error.message);
    }
}

async function boot() {
    emulators.pathPrefix = new URL("vendor/", location.href).href;
    const page = new URL(location.href);
    const launch = page.searchParams.get("launch") === "loom";
    if (launch) {
        page.searchParams.delete("launch");
        history.replaceState(null, "", page.href);
    }
    const archive = await optionalZip("../changes.zip") || await optionalZip("../drive.zip");
    hasMountedArchive = archive !== null;
    const mount = await fetch("../mount.json", {cache:"no-store"});
    if (!mount.ok) throw new Error("Could not read the DOS drive information");
    const info = await mount.json();
    const directory = info.directory || "";
    const safePath = !directory || directory.split("/").every(part =>
        /^[A-Za-z0-9_ ().-]+$/.test(part) && part !== "." && part !== "..");
    if (!safePath) throw new Error("The game folder contains unsupported DOS path characters");
    const target = directory ? "./" + directory : ".";
    const executable = /^LOOM\.(COM|EXE|BAT)$/i.test(info.executable || "") ?
        info.executable.toUpperCase() : "";
    const incompatibleOnly = !executable && info.unsupported === true;
    // A command-driven import reloads the WebView and its audio context.
    if (launch && executable) void unlockSound();

    // DOS searches the working directory before PATH. Its ordinary command lookup
    // handles case, arguments and launch precedence for a local EXE, COM or BAT.
    // The private fallback batch file signals the host through the pinned engine's
    // parsed-command event. Text printed by a guest program cannot signal a picker.
    const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4)), n =>
        n.toString(16).padStart(8, "0")).join("");
    pickerMarker = "rem LOOM-PICK-" + nonce;
    const helper = "@echo off\r\necho Choose your original DOS folder or ZIP.\r\n" + pickerMarker + "\r\n";
    const config = [
        "[dosbox]", "machine=svga_s3", "[cpu]", "cycles=auto", "[mixer]", "rate=44100",
        "[midi]", "mididevice=none", "[sblaster]", "sbtype=sb16", "oplmode=auto",
        "[autoexec]", "@echo off", "mount y .jsdos",
        ...(incompatibleOnly ? ['mount d "' + target + '"', "mount c .jsdos"] : ['mount c "' + target + '"']),
        "c:", "set PATH=Z:\\;C:\\;Y:\\", "y:\\dos40.com",
        executable ? "echo Type LOOM to start." : "echo Type LOOM to select your DOS copy.",
        ...(incompatibleOnly ? ["echo Imported files are on drive D."] : []),
        "echo.", "rem LOOM-READY"
    ].join("\r\n") + "\r\n";
    // BIOS INT 10h mode 01h selects 40-column color text. Games choose their own video mode.
    const encoder = new TextEncoder();
    const init = [await systemZip([
        [".jsdos/", new Uint8Array()],
        [".jsdos/dosbox.conf", encoder.encode(config)],
        [".jsdos/jsdos.json", encoder.encode('{"version":"8"}')],
        [".jsdos/dos40.com", Uint8Array.of(0xb8,1,0,0xcd,0x10,0xcd,0x20)],
        [".jsdos/loom.bat", encoder.encode(helper)],
        [".jsdos/ls.bat", encoder.encode([
            "@echo off", 'if "%1"=="-l" goto long',
            "dir /b /on %1", "goto done",
            ":long", "dir /on %2", ":done", ""
        ].join("\r\n"))],
        [".jsdos/cat.bat", encoder.encode("@echo off\r\ntype %1 %2 %3 %4 %5 %6 %7 %8 %9\r\n")]
    ])];
    checkpointBootBundle = init[0].slice();
    if (executable) {
        loomBoot = {config, executable, pickerMarker, launch};
        document.getElementById("restart").hidden = false;
    }
    if (archive) init.unshift(archive);
    dos = await emulators.dosboxWorker(init);
    sizeDisplay(dos.width(), dos.height());
    bindEngine(dos);
    try { display.putImageData(await dos.screenshot(), 0, 0); } catch (_) { /* First frame is pending. */ }
    if (launch && !executable) status("No DOS Loom executable found. Type LOOM to choose another copy.");
    else status("");
}
function bindEngine(engine) {
    engine.events().onFrameSize((width, height) => { if (dos === engine) sizeDisplay(width,height); });
    engine.events().onFrame((rgb, rgba) => { if (dos === engine) drawFrame(rgb,rgba); });
    engine.events().onSoundPush(samples => { if (dos === engine) playSamples(samples); });
    engine.events().onMessage((type, message) => {
        if (dos !== engine) return;
        if (message === "[shell]input") {
            shellInput = true;
            if (!window.dosCheckpointReady) {
                window.dosCheckpointReady = true;
                window.dispatchEvent(new Event("dos-checkpoint-ready"));
            }
        }
        if (message === "[shell]execute") shellInput = false;
        if (message.startsWith("[program]")) {
            const name = message.slice("[program]".length).trim().toUpperCase();
            if (name === "LOOM" && name !== activeProgram) {
                showDosControls(false);
                window.DOSHost?.hideKeyboard?.();
            } else if (activeProgram === "LOOM" && name !== activeProgram) {
                showDosControls(true);
            }
            activeProgram = name;
        }
        if (message === "[LOG_EXEC]Parsing command line: " + pickerMarker) chooseLoom();
    });
    engine.events().onExit(() => {
        if (dos !== engine) return;
        dos = null;
        window.dosCheckpointReady = false;
        status("DOS exited. Reopen DOS to start another session.");
    });
}

function checkpointMessage(engine, op, frontend, bytes, deadline = 120000) {
    const channel = new MessageChannel();
    return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { channel.port1.close(); reject(new Error("DOS checkpoint timed out")); }, deadline);
        channel.port1.onmessage = ({data}) => {
            clearTimeout(timeout);
            channel.port1.close();
            if (data.error) reject(new Error(data.error)); else resolve(data);
        };
        engine.transport.sendMessageToServer("dos-checkpoint", {sessionId:engine.transport.sessionId,
            op, bytes, frontend, port:channel.port2}, [channel.port2]);
    });
}
// A launch link waits for automatic restore. A saved game resumes in place;
// at a DOS prompt Esc clears any partially typed input before running Loom.
window.finishDosStartup = async () => {
    if (!loomBoot?.launch || !shellInput || activeProgram === "LOOM") return;
    queueKeys([[256], ...Array.from("c:\\" + loomBoot.executable.toLowerCase() + "\r", characterKeys)], true);
    await typing;
};

async function freshLoomBundles(original) {
    if (!loomBoot) throw new Error("The mounted drive has no Loom executable.");
    const archive = await original.persist(false);
    if (!(archive instanceof Uint8Array) || !archive.length) throw new Error("Could not preserve the current DOS drive.");
    const config = loomBoot.config + "C:\\" + loomBoot.executable + "\r\n";
    const launch = await systemZip([[".jsdos/dosbox.conf", new TextEncoder().encode(config)]]);
    return [archive, checkpointBootBundle.slice(), launch];
}

async function waitForLoom(engine) {
    const deadline = performance.now() + 15000;
    do {
        await delay(50);
        try {
            const state = await checkpointMessage(engine, "probe", undefined, undefined, 3000);
            if (state.program === "LOOM") return state;
        } catch (error) {
            if (error.message !== "DOS is not at a resumable instruction boundary") throw error;
        }
    } while (performance.now() < deadline);
    throw new Error("Loom did not start on the current DOS drive.");
}

async function replaceInFreshWorker(original, bytes, saveOpening) {
    // Keep the current worker until the new one has a real frame. A restart also
    // commits the opening checkpoint before the old worker can be discarded.
    let candidate;
    const pausedAt = Date.now();
    original.pause();
    clearAudio();
    try {
        let saved, resumed;
        if (saveOpening) {
            candidate = await emulators.dosboxWorker(await freshLoomBundles(original));
            resumed = await waitForLoom(candidate);
            saved = {pickerMarker:loomBoot.pickerMarker, held:[], cursor:null, keys:candidate.keyMatrix,
                elapsed:Date.now() - candidate.startedAt, mounted:true};
        } else {
            candidate = await emulators.dosboxWorker([checkpointBootBundle.slice()]);
            const restored = await checkpointMessage(candidate, "restore", undefined, bytes);
            candidate.resume();
            const deadline = performance.now() + 6000;
            do {
                await delay(20);
                resumed = await checkpointMessage(candidate, "probe", undefined, undefined, 3000);
                if (resumed.count > restored.count) break;
                if (performance.now() >= deadline) throw new Error("The saved DOS session could not resume");
            } while (true);
            saved = restored.frontend;
        }
        const frame = await candidate.screenshot();
        if (saveOpening) {
            const opening = await checkpointMessage(candidate, "capture", saved);
            await saveOpening(opening.bytes);
        }
        bindEngine(candidate);
        if (backgroundPaused) {
            candidate.pause();
            backgroundPausedAt = Date.now();
        }
        pickerMarker = saved.pickerMarker;
        held.clear();
        for (const code of saved.held) held.add(code);
        pointer = null;
        loomCursor = saved.cursor;
        hasMountedArchive = saved.mounted;
        candidate.keyMatrix = saved.keys;
        candidate.startedAt = Date.now() - saved.elapsed;
        dos = candidate;
        candidate = null;
        original.transport.exit();
        shellInput = resumed.shell;
        if (activeProgram !== resumed.program && (activeProgram === "LOOM" || resumed.program === "LOOM")) {
            showDosControls(resumed.program !== "LOOM");
            if (resumed.program === "LOOM") window.DOSHost?.hideKeyboard?.();
        }
        activeProgram = resumed.program;
        sizeDisplay(frame.width, frame.height);
        display.putImageData(frame, 0, 0);
    } finally {
        candidate?.transport.exit();
        if (dos === original && !backgroundPaused) {
            original.startedAt += Date.now() - pausedAt;
            original.resume();
        }
    }
}
async function requestCheckpoint(op, bytes, saveOpening) {
    if (!dos || !window.dosCheckpointReady) throw new Error("DOS is still starting");
    if (checkpointBusy) throw new Error("Another DOS checkpoint is in progress");
    checkpointBusy = true;
    checkpointRestoring = op !== "capture";
    try {
        await Promise.all([typing, loomMouseEvents]);
        const engine = dos;
        if (op === "restore") return await replaceInFreshWorker(engine, bytes);
        if (op === "restart") return await replaceInFreshWorker(engine, undefined, saveOpening);
        const frontend = {pickerMarker, held:[...held], cursor:loomCursor, keys:engine.keyMatrix,
            elapsed:(backgroundPausedAt ?? Date.now()) - engine.startedAt, mounted:hasMountedArchive};
        return (await checkpointMessage(engine, "capture", frontend)).bytes;
    } finally { checkpointBusy = false; checkpointRestoring = false; }
}
window.restartDosLoom = saveOpening => requestCheckpoint("restart", undefined, saveOpening);
window.captureDosCheckpoint = () => requestCheckpoint("capture");
window.restoreDosCheckpoint = bytes => requestCheckpoint("restore", bytes);
let backgroundPausedAt;
window.pauseDosForBackground = () => {
    if (backgroundPaused) return;
    backgroundPaused = true;
    backgroundPausedAt = Date.now();
    clearAudio();
    dos?.pause();
};
window.resumeDosFromBackground = () => {
    if (!backgroundPaused) return;
    if (dos) dos.startedAt += Date.now() - backgroundPausedAt;
    backgroundPausedAt = undefined;
    backgroundPaused = false;
    dos?.resume();
};
boot().catch(error => status("DOS could not start: " + error.message));
