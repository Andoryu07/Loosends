# Loosends

You release a project, use it for a week, notice five things you'd change, and forget all of them by the time you open the next one. Loosends keeps those loose ends and sends them to the Claude session that built the project.

**[Download for Windows and Android](https://github.com/Andoryu07/Loosends/releases/latest)**

![A board of projects drawn as cords, and one project with its open notes](docs/pictures/project.png)

Every project is a cord. Each open note is a strand that has come loose from it, and the cord hangs lower the longer you leave the project alone. One look tells you what's fraying and what you've forgotten.

## What it does

**Write it down the moment you see it.** On the phone, in the app, or from anywhere in Windows with `Ctrl+Alt+N`. Pick a project or sort it out later. You can also share text to Loosends from any Android app.

**Remember where you were.** Loosends finds your Claude Code sessions by itself. Each project shows how Claude left things and what it was waiting for you to do.

**Send a few, not all of them.** With a long list, Loosends suggests three to start with, broken things first.

**Never type your rules again.** Every message opens with an introduction and carries your rules: main branch only, small commits, the right commit email, no AI credits, when to publish a release, how to report back. Edit them, add your own, and switch them per project.

**See it happen.** Claude works in the background, in the same conversation as before. You get its answer on the PC and on the phone, and decide note by note what's done.

| Your projects | Open notes | Sending |
| :---: | :---: | :---: |
| <img src="docs/pictures/phone-board.png" width="250" alt="The board on a phone"> | <img src="docs/pictures/phone-project.png" width="250" alt="A project with five open notes"> | <img src="docs/pictures/phone-send.png" width="250" alt="Choosing which notes to send"> |

![The message to Claude next to the notes and rules it's made from](docs/pictures/send.png)

## Install

**Windows 10 or 11.** Run `Loosends-Setup-x.y.z.exe` from [Releases](https://github.com/Andoryu07/Loosends/releases/latest). Windows may warn you, because the file isn't signed with a paid certificate: choose **More info**, then **Run anyway**. To send messages in the background you also need [Claude Code](https://code.claude.com/docs), signed in to your account.

**Android 8 or newer.** Open `Loosends-x.y.z.apk` from the same page on your phone, and allow your browser to install apps when asked.

**Connect them.** Open **Phones** on the PC, tap **Not connected to a PC yet** on the phone and scan the code. Both have to be on the same network. If it doesn't connect, check that Windows Firewall allows Loosends on private networks.

The phone works without the PC too. Notes and messages wait on it and go over once the PC is in reach. Turn on **Start with Windows** in Settings to make that happen without thinking about it.

## Privacy

No account, no tracking and no server in between. Notes stay on your devices and travel encrypted between them. What you send to Claude goes through your own Claude account. [How it works](docs/how-it-works.md) has the details.

## Build it yourself

With Node 24:

```
npm install
npm start          # the desktop app
npm run dev        # the interface in a browser, with made-up projects
npm test
npm run setup      # the Windows installer, in release/
```

For the phone app, with JDK 21 and the Android SDK:

```
npm run android
cd android
./gradlew assembleDebug
```

Electron, Capacitor, React and TypeScript. The typeface is [Familjen Grotesk](https://github.com/Familjen-Sthlm/Familjen-Grotesk) (SIL Open Font License 1.1).

Loosends is an independent project and not affiliated with Anthropic. MIT licensed.
