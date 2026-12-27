# Optional audio agent for Tabulate

This Node 22+ service handles full-file uploads under **Advanced audio service** in Smart fix. It runs separately from the app and requires an operator with an OpenAI API account. Installing Tabulate does not install or start this service.

Each authorized request sends the selected recording, instructions and any attached score to OpenAI. The model designs the sound or edits the performance. Tabulate renders the result on the device and saves a new WAV alongside the original in History. API charges and the operator's data controls apply. The relay requests `store: false` and does not write uploaded files, credentials, prompts or replies to disk or logs. Make sure any infrastructure in front of it also keeps that data out of logs.

## Configuration

Set these values through the server's environment or secret manager.

| Variable | Value |
| --- | --- |
| `OPENAI_API_KEY` | Operator's OpenAI API key with access to `gpt-audio-1.5`. Keep this on the server. |
| `TABULATE_AGENT_TOKEN` | A separate random token for authorized app users. Generate 32 random bytes and encode them as hex. Rotate it if exposed. |
| `TABULATE_TLS_CERT` | Path to a PEM certificate chain for the public hostname. |
| `TABULATE_TLS_KEY` | Path to its private key in PEM format. |
| `TABULATE_HOST` | Interface address. Defaults to `127.0.0.1`. Choose a reachable interface if accepting connections directly. |
| `PORT` | HTTPS port. Defaults to `8443`. |
| `TABULATE_WEB_ORIGIN` | Optional single HTTPS browser origin without a path or trailing slash. Native apps can omit Origin. Browser uploads are disabled by default. |

From the Tabulate native directory, run `node tests/agent.cjs` for offline checks and `node agent/server.cjs` to start the service. Deployment needs only `server.cjs` and `plan.cjs` together. There are no npm dependencies. A missing credential or invalid TLS configuration prevents startup. The service is silent during normal operation.

Use a publicly trusted HTTPS hostname with a public network address. The native apps reject private addresses and redirects. Restrict access and set usage limits before making it reachable. At most two requests run concurrently in each process.

In **Smart fix**, tap the gear, expand **Advanced audio service**, select **Send this recording to my service** and enter the full endpoint, for example `https://audio.example.org:8443/edit`. The access token field takes the agent token without the word `Bearer`. Never enter the operator's OpenAI key. Confirm the destination and recording before sending.

## Request and response

Send `POST /edit` with an Authorization bearer token and multipart form data. Both fields are required.

- `audio` is a WAV or MP3 file up to 24 MiB. Export a WAV copy before using another format.
- `instructions` is text up to 74,000 characters. Tabulate includes the requested change, edit schema and score information.

The only upstream endpoint is [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create). The relay uses [GPT-Audio-1.5](https://developers.openai.com/api/docs/models/gpt-audio-1.5) with an audio input and a text response. The relay validates a response up to 32,000 bytes before forwarding it. The app checks the plan again against the recording.

An instrument substitution may return `{"sample":"Tuba","repeat":3}`. The app resolves the name against local instruments and performs the edit on the device. Optional `seconds` sets a total duration in place of a repeat count.

For a new sound, the model creates up to 24 layers in `voices`. Each layer can follow detected notes or attacks, run continuously or play a new sequence. The model specifies harmonics, noise, pitch, envelopes and modulation numerically. The `title` can name any sound. A `duration` up to 300 seconds can extend or shorten a clip, so a short tapping pattern can become a 20-second rhythm. Sound quality depends on the recording and the model's design. For an effect on the recording alone, the model can leave `voices` empty and apply changes such as echo, filtering, fades or reverb. The relay also accepts conventional repairs and validates legacy edits from earlier versions.

A 401 indicates an invalid or missing agent token. A 403 indicates a disallowed browser origin. A 413 or 415 indicates a size or format issue. A 429 indicates capacity or provider limits. A 502 or 504 indicates an unusable response or timeout. Provider error bodies are discarded.

## Services returning a finished recording

A separate audio rendering service can return a complete PCM WAV. Select
**Ask for a finished WAV** to send just the two multipart fields, with the
user’s words verbatim in `instructions`. This mode expects HTTP 200 with
`Content-Type: audio/wav`, up to 8 MiB, one or two channels and up to five
minutes of audio. The relay above returns designs. Leave this option off
when using the relay.
