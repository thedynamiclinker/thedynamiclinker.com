# Optional audio agent for Tabulate

This Node 22+ service handles full-file uploads under **Advanced audio service** in Smart fix. It runs separately from the app and requires an operator with an OpenAI API account. Installing Tabulate does not install or start this service.

Each authorized request sends the selected recording and instructions, including any attached score, to OpenAI for a text edit plan. The app renders the sound on the device. API charges and the operator's data controls apply. The relay requests `store: false` and does not write uploaded files, credentials, prompts or replies to disk or logs. Make sure any infrastructure in front of it also keeps that data out of logs.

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

From the Tabulate native directory, run `node tests/agent.cjs` for offline checks and `node agent/server.cjs` to start the service. There are no npm dependencies. A missing credential or invalid TLS configuration prevents startup. The service is silent during normal operation.

Use a publicly trusted HTTPS hostname with a public network address. The native apps reject private addresses and redirects. Restrict access and set usage limits before making it reachable. At most two requests run concurrently in each process.

In **Smart fix**, tap the gear, expand **Advanced audio service**, select **Send this recording to my service** and enter the full endpoint, for example `https://audio.example.org:8443/edit`. The access token field takes the agent token without the word `Bearer`. Never enter the operator's OpenAI key. Confirm the destination and recording before sending.

## Request and response

Send `POST /edit` with an Authorization bearer token and multipart form data. Both fields are required.

- `audio` is a WAV or MP3 file up to 24 MiB. Export a WAV copy before using another format.
- `instructions` is text up to 74,000 characters. Tabulate includes the requested change, edit schema and score information.

The only upstream endpoint is [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create). The relay uses [GPT-Audio-1.5](https://developers.openai.com/api/docs/models/gpt-audio-1.5) with an audio input and a text response. It accepts a validated edit plan or a short unsupported-request reason up to 32,000 bytes total. The app checks the plan again against the recording before previewing it.

A 401 indicates an invalid or missing agent token. A 403 indicates a disallowed browser origin. A 413 or 415 indicates a size or format issue. A 429 indicates capacity or provider limits. A 502 or 504 indicates an unusable response or timeout. Provider error bodies are discarded.
