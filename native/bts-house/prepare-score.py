"""Seal a set of six trimmed recordings independently of the app release."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
TARGET = HERE.parents[1] / 'releases/android/bts-house/score-v1'
SLUGS = ('butter', 'dynamite', 'idol', 'boy-with-luv', 'blood-sweat-and-tears', 'permission-to-dance')
CHUNK = 3_072_000


def pack(source, dest):
    with tempfile.TemporaryDirectory() as tmp:
        plain = Path(tmp) / 'score'
        sealed = Path(tmp) / 'score.cms'
        tracks = []
        with plain.open('wb') as output:
            for name in SLUGS:
                data = (source / (name + '.mp3')).read_bytes()
                if not data.startswith(b'ID3') or not 1_000_000 < len(data) < 20_000_000:
                    raise ValueError(name)
                tracks.append(dict(name=name, size=len(data), sha256=sha256(data).hexdigest()))
                output.write(data)
        subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-aes256', '-in', plain,
                        '-outform', 'DER', '-out', sealed, '-recip', HERE / 'transport.pem',
                        '-keyopt', 'rsa_padding_mode:oaep', '-keyopt', 'rsa_oaep_md:sha256'], check=True)
        data = sealed.read_bytes()
        dest.mkdir(exist_ok=False)
        for i, start in enumerate(range(0, len(data), CHUNK)):
            (dest / f'part-{i:03d}.cms').write_bytes(data[start:start+CHUNK])
        plan = dict(envelope=sha256(data).hexdigest(), tracks=tracks)
        (dest / 'score.json').write_text(json.dumps(plan, indent=2) + '\n')


if __name__ == '__main__':
    pack(Path(sys.argv[1]), TARGET)
