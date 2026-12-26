# How it works

## Notes

Every device keeps a full copy of everything. Each field of each record remembers when it was last written and by which device, so edits made offline on both sides are merged field by field. If both changed the same field, the later edit wins. See [store.ts](../src/core/store.ts).

On the PC the notes are in `%APPDATA%\Loosends\notes.json`.

## Finding sessions

Loosends reads, and never writes:

- the Claude desktop app's session list in `%APPDATA%\Claude\claude-code-sessions`
- transcripts of terminal sessions in `~/.claude/projects`
- `~/.claude/sessions`, which says what is open right now

These files are not a public interface, so a Claude update can change them. If sessions stop showing up, that's the first place to look: [sessions.ts](../src/desktop/sessions.ts).

## Sending

**In the background.** Loosends runs the official Claude Code program, as you could in a terminal:

```
claude -p --resume <session> --permission-mode <mode>
```

The message goes in through standard input. It uses your own Claude account and counts toward its limits.

A session that is open in Claude is left alone. Two programs writing to one conversation would split it, so the message waits until the session is closed. You can also continue in a copy of the session, or have the message copied and paste it in yourself.

**By hand.** Loosends copies the message and opens the session in the Claude app. You paste and send it.

Nobody is there to answer questions during a background message, so you choose beforehand what Claude may do: decide by itself, only edit files and use git, or only make a plan. There is deliberately no option to skip every check.

## Phone and PC

The PC app runs a small server on port 47615. The QR code holds its addresses and a fresh 256-bit key, valid for ten minutes and for one phone. Every request and answer is encrypted with that key using AES-GCM. Requests are numbered, so a recorded one can't be used again. Without a key, the server answers nothing. See [wire.ts](../src/core/wire.ts) and [server.ts](../src/desktop/server.ts).

There is no account and no server in between. The phone reaches the PC on the same network, or through a private network such as Tailscale if you add that address in the phone's settings.

A connected phone can make Claude work in your projects. If you lose the phone, disconnect it under Phones on the PC.
