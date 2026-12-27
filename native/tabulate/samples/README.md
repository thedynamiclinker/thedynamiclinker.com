# Instrument recordings

The app plays short extracts of 757 samples in 120 local banks. Each bank
loads on demand from the app bundle. The web service worker preloads the
packs for offline use. An instrument name never becomes an external URL.

## Sources and credits

- **vsco** · [VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/)
  by Versilian Studios / Sam Gossner and Ivy Audio / Simon Dalzell, with
  sample cutting by Elan Hickler / Soundemote. [Source revision](https://github.com/sgossner/VSCO-2-CE/tree/52ceb8232052f43e60090dbdccc6eff7d0252ac2).
  [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
- **vcsl** · [Versilian Community Sample Library](https://github.com/sgossner/VCSL/tree/7f9e4b50cf48d03092cbcb8091c77bc67cd81409)
  by Versilian Studios LLC. [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
- **fluid** · FluidR3 GM by Frank Wen, rendered and packaged by Benjamin
  Gleitzman in [MIDI.js Soundfonts](https://github.com/gleitz/midi-js-soundfonts/tree/044fab8e1456bfafc5776e86dfd6bb8697149aef/FluidR3_GM).
  These derived samples retain the [Creative Commons Attribution 3.0 US
  license](https://creativecommons.org/licenses/by/3.0/us/). The bank
  consists of selected, trimmed, normalized, downmixed, resampled and
  MP3-encoded excerpts. The soundfont contains both sampled and synthesized
  sounds.

The source list records the original paths, checksums, MIDI roots, type
and dynamic layer. The build trims tails, centers stereo pairs or folds to
mono, adjusts headroom and encodes at 32 kHz. For winds and strings the
builder estimates the actual pitch around the indicated note. The player
accounts for decoder priming and microphone attack at the playback rate.

## Rebuild

Place the upstream source checkouts or just the files listed in
`sources.json` under `vsco/`, `vcsl/` and `fluid/` inside a working
directory outside the repo. Install NumPy, SciPy and FFmpeg with libmp3lame.
Run `python3 samples/pack.py /path/to/working-directory` from native/tabulate.
Remove the working directory's .encoded cache before changing encoder
settings. The generated catalog and packs live beside the shared web code.

For a custom sound on a phone, use **Smart fix → Instruments → Add your own
instrument**. Import a clean isolated pitch or a single unpitched strike.
The app saves the sample separately from takes. Removing that sample leaves
previous WAVs playable.
