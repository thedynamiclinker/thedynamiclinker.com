"""Copy the shared game scripts and art into the standalone APK, excluding song files."""
import json
import os
from pathlib import Path
from shutil import copyfile
import sys
import zipfile

SITE = Path(__file__).resolve().parents[3] / 'site'
BASE = 'yhwh/ios/ancestral'
GAMES = Path(os.environ.get('ANCESTRAL_ASSETS', SITE / BASE))
SNAPSHOT = Path(sys.argv[1])


def copy(src, name):
    dest = SNAPSHOT / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    copyfile(src, dest)


def snapshot():
    for path in sorted((SITE / 'bts-house').iterdir()):
        if path.is_file() and path.suffix in {'.html', '.png', '.svg', '.webmanifest', '.js', '.css'} and path.name != 'sw.js':
            copy(path, path.relative_to(SITE))
    for name in ['shell.css', 'catalog.js']:
        copy(SITE / 'abc-house' / name, 'abc-house/' + name)
    files = []
    for pattern in ['farm-age.js', 'farm-art.js', 'avatar.js', 'abc-*.css', 'abc-*.js',
                    'art/abc-*.webp', 'art/pup-*.webp', 'fonts/*.woff', 'fonts/*.ttf', 'fonts/OFL*.txt']:
        for path in sorted(GAMES.glob(pattern)):
            name = path.relative_to(GAMES).as_posix()
            copy(path, BASE + '/' + name)
            files.append(name)
    for name in ['abc-house.css', 'abc-house.js', 'abc-band.js', 'abc-sudoku.css', 'abc-sudoku-engine.js', 'abc-sudoku.js', 'abc-matter.js',
                 'abc-angry-engine.js', 'abc-angry.css', 'abc-angry.js', 'art/abc-angry.webp']:
        if name not in files:
            raise RuntimeError('Missing game file ' + name)

    # Report every bundled game to launch() so the optional modules also start offline.
    startup = (SITE / 'abc-house/start.js').read_text()
    original = '[...styles,...scripts].map(key=>[key,true])'
    if startup.count(original) != 1:
        raise RuntimeError('Updated Android snapshot loader needs review')
    startup = startup.replace(original, json.dumps(files) + '.map(key=>[key,true])')
    startup = startup.replace('Check your connection and try again.', 'Please try again.')
    (SNAPSHOT / 'abc-house/start.js').write_text(startup)

    print('Bundled', len(files), 'game files')


def verify(apk):
    with zipfile.ZipFile(apk) as archive:
        if archive.testzip() is not None:
            raise RuntimeError('Corrupt APK')
        expected = {'assets/' + path.relative_to(SNAPSHOT).as_posix() for path in SNAPSHOT.rglob('*') if path.is_file()}
        packaged = {name for name in archive.namelist() if name.startswith('assets/')}
        if packaged != expected:
            raise RuntimeError('Unexpected APK contents: ' + str(expected ^ packaged))
        for entry in expected:
            if archive.read(entry) != (SNAPSHOT.parent / entry).read_bytes():
                raise RuntimeError('Modified APK entry: ' + entry)
        if any(name.lower().endswith('.mp3') or '/bts-score/' in name for name in archive.namelist()):
            raise RuntimeError('Keep the concert recordings out of the APK')
    print('Verified packaged game files and absence of MP3s')


if __name__ == '__main__':
    if len(sys.argv) == 2:
        snapshot()
    else:
        verify(sys.argv[2])
