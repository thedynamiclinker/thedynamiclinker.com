"""Run the packaged ABC House with only the URLs available in Android's WebView."""
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

assets = Path(sys.argv[1]).resolve()
origin = 'https://appassets.androidplatform.net/'
errors = []


def respond(route):
    url = route.request.url
    path = (assets / urlsplit(url).path.lstrip('/')).resolve()
    if url.startswith(origin) and path.is_relative_to(assets) and path.is_file():
        route.fulfill(path=path)
    else:
        errors.append(url)
        route.abort()


def back():
    assert page.evaluate('handleBack()')


def wait_for_audio(check, arg=None):
    # Keep the app's script-src policy in effect while audio is decoded.
    for _ in range(150):
        if page.evaluate(check, arg):
            return
        page.wait_for_timeout(50)
    raise AssertionError(f'Missing offline audio for {arg or "welcome"}')


with sync_playwright() as pw:
    with pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                            args=['--autoplay-policy=no-user-gesture-required']) as browser:
        page = browser.new_page(viewport={'width': 1280, 'height': 800}, is_mobile=True, has_touch=True)
        page.set_default_timeout(10000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.route('**/*', respond)
        page.goto(origin + 'abc-house/index.html')
        yard = page.locator('#abc-yard')
        expect(yard).to_be_visible()
        settings = page.locator('#abc-settings')
        option = page.locator('#abc-parent-voices')
        settings.tap()
        expect(option).to_be_checked()
        expect(page.get_by_role('button', name='Import voices')).to_be_visible()
        page.locator('[data-family-pack]').dispatch_event('cancel', {'bubbles': True, 'cancelable': False})
        expect(option).to_be_visible()
        expect(option).to_be_checked()
        page.evaluate('''() => { window.spoken = [];
            window.AncestralNative = {speakQuest: (id, line) => spoken.push([id, line])};
            const decode = AudioContext.prototype.decodeAudioData, buffers = new WeakMap();
            const start = AudioBufferSourceNode.prototype.start;
            AudioContext.prototype.decodeAudioData = async function(bytes, ...args) {
                const clip = btoa(Array.from(new Uint8Array(bytes), b => String.fromCharCode(b)).join(''));
                const buffer = await decode.call(this, bytes, ...args);
                buffers.set(buffer, clip);
                return buffer;
            };
            window.played = new Set();
            AudioBufferSourceNode.prototype.start = function(...args) {
                start.apply(this, args);
                if (buffers.has(this.buffer)) played.add(buffers.get(this.buffer));
            };
        }''')
        for who, name in [('jason', 'Daddy'), ('mei', 'Mommy')]:
            page.tap(f'[data-voice-person={who}]')
            wait_for_audio('([id,line]) => played.has(ABCSounds.parents?.[id][line])',
                           [who, name + ' is home.'])
            assert page.evaluate('id => Object.keys(ABCSounds.parents[id]).length', who) == 25
        page.tap('[data-voice-person=ramya]')
        assert page.evaluate('spoken.at(-1)') == ['abcRamya', 'Ramya is home.']
        option.uncheck()
        page.tap('[data-voice-person=jason]')
        assert page.evaluate('spoken.at(-1)') == ['abc', 'Daddy is home.']
        back()
        page.reload()
        settings.tap()
        expect(option).not_to_be_checked()
        option.check()
        page.tap('#abc-settings-done')
        page.tap('#abc-hello')
        wait_for_audio('!!ABCSounds.everly?.welcome')
        for age in (3, 4):
            page.tap(f'button[data-age="{age}"]')
            page.tap('[data-visit=count]')
            quiz = page.locator('#abc-math')
            expect(quiz.locator('[data-operation=quiz]')).to_have_attribute('aria-pressed', 'true')
            expect(quiz.locator('.an-eq > b')).to_have_text('+')
            quiz.locator('[data-choice="2"]').tap()
            quiz.locator('[data-more]').tap()
            expect(quiz.locator('.an-product [data-unit]')).to_have_count(4)
            quiz.locator('[data-operation=plus]').tap()
            expect(quiz.locator('.an-eq > b')).to_have_text('+')
            quiz.locator('[data-operation=times]').tap()
            grid = quiz.locator('.an-product')
            for square, total in [(1, 1), (2, 2), (4, 3), (1, 3), (3, 4)]:
                grid.locator(f'[data-unit="{square}"]').tap()
                expect(grid.locator('text')).to_have_text(str(total))
                expect(grid.locator('.an-counted')).to_have_count(total)
                expect(grid.locator(f'[data-unit="{square}"].an-counted')).to_have_count(1)
            quiz.locator('[data-choice="4"]').tap()
            expect(quiz.locator('[data-result="4"]')).to_be_visible()
            back()
            expect(yard).to_be_visible()

        page.tap('[data-visit=dress]')
        expect(page.locator('.dress-clue')).to_have_text('Match an outfit')
        page.tap('.dress-tabs [aria-label=Extras]')
        page.tap('.dress-items [aria-label="Cat ears"]')
        expect(page.locator('.dress-target')).to_have_count(0)
        page.tap('.dress-clue')
        expect(page.locator('.dress-target')).to_have_accessible_name('Astronaut')
        page.tap('.dress-target')
        expect(page.locator('.dress-target')).to_have_accessible_name('Stars')
        page.tap('.dress-target')
        expect(page.locator('.dress-clue')).to_have_text('Next outfit')
        page.tap('.dress-stop')
        page.tap('.dress-actions [aria-label=Done]')
        expect(yard).to_be_visible()
        page.tap('[data-visit=trace]')
        page.tap('#abc-cards')
        back()
        expect(page.locator('#abc-ink')).to_be_visible()
        back()
        expect(yard).to_be_visible()

        page.tap('[data-abc-page="2"]')
        page.tap('[data-visit=cats]')
        expect(page.locator('#abc-cats')).to_be_visible()
        back()
        # A fresh install and a returning late-game player share the same offline assets.
        page.evaluate('''() => {
            const s = ABCCatEngine.create(88);
            for(let i=0;i<5;i++){
                const h = ABCCatEngine.hint(s);
                ABCCatEngine.move(s,h.from,h.to);
            }
            const book = FarmLife.get('abcHouseFour',{});
            book.kittens = {board:ABCCatEngine.save(s), fish:379};
            FarmLife.set('abcHouseFour',book);
        }''')
        page.reload()
        expect(yard).to_be_visible()
        page.tap('[data-abc-page="2"]')
        page.tap('[data-visit=cats]')
        cats = page.locator('#abc-cats')
        expect(cats.locator('.cs-shelves [data-perch]')).to_have_count(16)
        expect(cats.locator('.cs-asleep')).to_have_count(4)
        expect(cats.locator('.cs-chairs [data-coat="7"]')).to_have_count(1)
        cats.locator('[data-cat=extra]').tap()
        expect(cats.locator('[data-cat=buy]')).to_be_disabled()
        back()
        back()
        page.tap('[data-visit=sudoku]')
        expect(page.locator('#abc-sudoku [data-cell]')).to_have_count(81)
        switch = page.locator('#abc-sudoku [data-sud=symbols]')
        keys = page.locator('#abc-sudoku [data-color]')
        for mode in ('color', 'plain', 'cats'):
            switch.tap()
            expect(page.locator('#abc-sudoku')).to_have_attribute('data-symbols', mode)
            if mode == 'cats':
                expect(keys.locator('.sud-face')).to_have_count(9)
            else:
                expect(keys.locator('.sud-digit')).to_have_text(list('123456789'))
                expect(keys.locator('.sud-color')).to_have_count(9 if mode == 'color' else 0)
        back()
        page.tap('[data-visit=fling]')
        expect(page.locator('#abc-angry[data-game=fling] .ab-canvas')).to_be_visible()
        page.tap('[data-ab=levels]')
        expect(page.locator('.ab-panel')).to_be_visible()
        back()
        expect(page.locator('.ab-panel')).to_be_hidden()
        back()
        expect(yard).to_be_visible()

        # A fresh JS context must recover the local save and handle Android Back.
        page.set_viewport_size({'width': 390, 'height': 844})
        page.reload()
        expect(page.locator('button[data-age="4"]')).to_have_attribute('aria-pressed', 'true')
        back()
        expect(page.locator('#resume')).to_be_visible()
        expect(page.locator('#ancestral')).to_be_hidden()
        update = page.locator('#abc-update a')
        status = page.locator('#abc-update p')
        progress = page.locator('#abc-update progress')
        expect(update).to_have_text('Checking for updates…')
        expect(update).to_have_attribute('href', '/abc-house/update')
        expect(update).to_have_attribute('aria-disabled', 'true')
        page.evaluate("abcUpdateStatus('current', '1.8.0', -1)")
        expect(update).to_have_text('Check for updates')
        expect(update).to_have_attribute('aria-disabled', 'false')
        expect(status).to_contain_text('up to date')
        page.evaluate("abcUpdateStatus('failed', '', -1)")
        expect(status).to_contain_text('Try again')
        expect(update).to_have_attribute('aria-disabled', 'false')
        page.evaluate("abcUpdateStatus('downloading', '1.8.1', -1)")
        expect(progress).to_be_visible()
        assert progress.get_attribute('value') is None
        page.evaluate("abcUpdateStatus('downloading', '1.8.1', 57)")
        expect(progress).to_have_attribute('value', '57')
        expect(status).to_contain_text('57%')
        update.tap(force=True)
        assert page.url == origin + 'abc-house/index.html'
        page.tap('#resume')
        page.evaluate("abcUpdateStatus('ready', '1.8.1', 100)")
        expect(yard).to_be_visible()
        expect(update).to_be_hidden()
        assert page.locator('#abc-exit').evaluate("b=>getComputedStyle(b,'::after').width") == '11px'
        page.tap('#abc-exit')
        expect(progress).to_be_hidden()
        expect(status).to_have_text('Version 1.8.1 is ready.')
        expect(update).to_have_text('Update ABC House')
        expect(update).to_have_attribute('aria-disabled', 'false')
        for width, height in [(320, 568), (740, 320)]:
            page.set_viewport_size({'width': width, 'height': height})
            expect(update).to_be_in_viewport(ratio=1)
            expect(page.locator('#resume')).to_be_in_viewport(ratio=1)
            expect(status).to_be_in_viewport(ratio=1)
        # The Android host consumes the local link, leaving the game in place.
        update.evaluate("""a => a.onclick = e => {
            e.preventDefault();
            window.updating = e.isTrusted && a.href;
        }""")
        update.tap()
        assert page.evaluate('updating') == origin + 'abc-house/update'
        page.evaluate("abcUpdateStatus('installing', '1.8.1', 100)")
        expect(update).to_have_attribute('aria-disabled', 'true')
        expect(update).to_have_text('Installing…')
        page.evaluate("abcUpdateStatus('ready', '1.8.1', 100)")
        expect(update).to_have_attribute('aria-disabled', 'false')
        assert not page.evaluate('handleBack()')
        page.tap('#resume')
        expect(yard).to_be_visible()
        expect(update).to_be_hidden()
        assert not errors, errors

print('PASS offline ABC House, arithmetic, Dress Luna, matching, voices, tracing, Cutie Sort, Cat Sudoku, Family Fling, saves, Back and background update states')
