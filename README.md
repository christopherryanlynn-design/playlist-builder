# Playlist Builder

Builds playlists that land on an exact time, section by section. Give each section a song, a vibe or both and it finds songs to match, or use your own playlists. It chooses whole songs so class ends within 1 second of the target and each section ends on a song change, within 30 seconds of plan and usually closer. An exit song starts as class time is up, long enough to cover 2 more minutes if class runs over; a checkbox turns it off.

A section is set by number of songs, by time, or both, and either can be a range, like 3 to 4 songs or 1:30 to 2 minutes: press **or a range** for the second box. Class still ends on time. A section of more than one song can be told which song to end on.

**Each section is folded** to its name, how many songs or minutes it has, where its songs come from, and its vibe, which can be changed there. Press its name for the rest. A new setup starts with the first section unfolded.

**Build playlist** and **Build with new songs** stay at the bottom of the screen while the setup is on it. Beside them is the class length the songs will fill, or what's wrong with the setup.

**Each section chooses where its songs come from**, and no section gets songs from another's choice.

- **Song or vibe:** fill in either, both or neither. With neither, songs are picked to suit the section's name, so pressing Enter in the first box builds the whole class. To name a song, type it, and choose it from the list that appears if it's there. The list comes from [MusicBrainz](https://musicbrainz.org), an open song database, not Spotify, because the song goes to an AI model and Spotify's policy doesn't allow its content there. An AI model on the household server suggests songs that suit the section and the page looks them up on Spotify. It repeats nothing from the playlists you tick, and if there aren't enough songs, other ones by those playlists' artists fill in. These aren't the songs in Spotify's own Radio, which Spotify doesn't let apps read.
- **My playlist:** any of yours. The section uses only its songs. If the playlist is gone from Spotify, the page asks for another before it builds.

**Vibe** is what a section should feel like, like "slowly builds in pace and energy". An AI model picks songs for it, and they play in the order it gave them. **Save this vibe** keeps it as that section's usual one for the class type, in that browser only: type something else for one class, and **Use saved vibe** brings the usual one back. A section on your own playlist has no vibe, because its songs can't be put into an AI model.

**It learns what suits each section.** When you save a class, the page remembers which of the AI model's suggestions you kept in each section and which you swapped out, and tells the model next time. It keeps the last 8 of each in that browser, and only in the model's own words, never songs read from Spotify. **What shapes your playlist** lists them, with a button to forget them. Spotify doesn't give this app a song's BPM, so pace is the model's judgement.

Each **class type** (Signature, Reset, Sculpt, or one you add) keeps its own length, sections, songs, playlists and past classes. A new type starts as a copy of Signature.

**Extra songs** go after the exit song, in case a section needs one more. They come from the sections' songs or a playlist you choose, and never repeat a song from the class.

**Sections are numbered** in the setup, the timeline and the class, so colour is never the only way to tell them apart. Under the timeline, each is listed with its name and when it starts. The six section colours avoid red and green. The exit and extra songs are grey, because they aren’t part of a section.

**If you change the setup after building**, the class says so and offers **Build again**, and the save button reads **Save the older class**. Changing the setup back clears it. **Swap** lists songs to use instead, a few at a time, with the ones that leave the rest of class alone first; each opens in Spotify, so you can hear it. **Pick for me** chooses one. Swap says whether other songs had to change to keep the timing, and marks the ones it brought in **New**.

**Lock** keeps a song where it is, through shuffles, swaps and new builds, even if its section now uses other songs. When you build again, the page says which locked songs it kept and why any couldn't stay: its section was removed, it no longer fits, or it's chosen somewhere else in class. Locks last until the class is saved. The next build is a new class, so it starts without them.

**When something goes wrong**, the message floats at the top of the screen wherever the page is scrolled, and stays until it's closed, fixed or the next try. If a box in the setup caused it, the same words show beside that box, which is outlined, until it's fixed. A problem with how the sections add up shows by the class length.

**↑ and ↓** move a song earlier or later in its section. Class stays exactly as long. Songs keep the order you gave them through swaps, until you shuffle or build again.

**Undo** takes back swaps, moves and shuffles one at a time, newest first, until the class is built again. A removed section leaves a line in its place with its own **Undo**, until the next build or a change of class type.

**The class you’re working on is kept** in that browser, for each class type, so reloading or closing the page doesn’t lose it. Undo starts afresh after a reload.

**How did class go?** is for after you’ve taught a class saved from the page. Mark each section as worked, too long, too short or wrong feel. Too long or too short shows beside that section in the setup, with a button that changes its time. Worked and wrong feel count for or against the AI model’s suggestions used there. It’s kept in that browser, and logged (see **What this page logs**).

**Skip songs Spotify marks explicit** leaves them out of builds, swaps and searches. One you chose or locked yourself stays.

**Don't repeat songs from** lists the playlists whose songs every build and swap skips. Classes you've saved here or counted, and playlists named for the class type, like "Signature 3", are ticked to start with. It goes by title and artist, so another version of a song counts as a repeat. A song Spotify no longer plays, or a local file, isn't checked. A ticked playlist that your setup picks from isn't skipped, or there'd be nothing to pick. Neither is a song you choose by name. The class says how many songs were skipped, and which sections ran short of unused ones.

**Build with new songs** makes a class that repeats nothing from the ticked playlists, including any your setup uses.

- **With no style**, it finds other songs by the artists in the ticked playlists. If you've marked where a class's sections start, each section uses the artists you've played in it.
- **With a style**, like "indie pop vibes", an AI model on the household server suggests songs for each section and the page looks them up on Spotify. If there aren't enough, artists from the ticked playlists fill in, and the result says where. The model gets only the style, songs and vibes as you typed or chose them, the class type, the section names and times, and its own earlier suggestions that you saved or swapped out: Spotify's policy doesn't allow its content to be put into an AI model.

**What shapes your playlist** lists the rules the page always follows, your settings as they are now, and what went into the class on show: locked and swapped-out songs, and, for songs the AI model suggested, the exact prompt the AI model was given. The server sends that prompt with its answer, so it isn't copied here.

**Edit a saved class** with **Copy or edit a past class**, then **Edit this class**. A class saved from the page already has its sections marked, in that browser; for any other playlist, mark where each starts first. Swap, lock, shuffle and undo work as usual and keep class about as long as it was. Songs to swap in come from that section's playlist, or, if it has none, from the artists already in that section, skipping the playlists you've ticked not to repeat. **Update playlist** changes the same playlist in Spotify and **Save as a new playlist** leaves it alone. The page won't update a playlist that changed in Spotify meanwhile, or one with entries it can't put back (repeats, podcasts, local files, or over 100 songs). A class you've just saved can be changed and updated the same way.

**Copy a past class**, in the same place with **Copy to setup**, lists the songs in one of your playlists. Mark where each section starts and the page copies the number of songs in each to your setup, with about how long each took, stretched to the class length you've picked. The exit song is one song, so the songs after it are marked as extra songs; both are counted and remembered but don't change your setup. Times you typed stay as they are. Do a few classes and the numbers become ranges. The page remembers each class you count, in that browser only: your marks and each section's totals, not the songs. The counting happens in the browser and nothing is sent anywhere.

For the songs in Spotify's own Radio, choose **My playlist** for a section and press **Copy a song’s Radio from Spotify**. Spotify doesn't let apps read Radio or get recommendations, so the page opens the song in Spotify and shows how to copy its Radio into your own playlist, then picks that playlist up when you come back, gives it to the section, and lists it as that song's Radio.

**If you play class with Spotify's Mix on**, choose **Spotify’s Mix** under **Between songs**. The page then plans for each song losing a few seconds. It starts with a guess of 5, learns the usual amount from playlists you’ve timed, and takes your own number if you type one. Mix cuts a different amount from every song, so that length is an estimate, not within 1 second. Build and save the class, set its transitions in Spotify, then check it with **Time a mixed playlist**.

**Time a mixed playlist** adds up a playlist played with Spotify's Mix on. Mix shortens each song by a different amount, and Spotify doesn't give apps the shortened times, so the page reads them off the screen. **Read times from Spotify** asks you to share the Spotify window, then picks up each time as you scroll through the playlist, names the last few it still needs, and chimes when it has them all (computers only, no screenshots needed). Or paste, drop or choose screenshots of it, on any device. The reading happens in the browser and pictures aren't sent anywhere. Any time can be typed or corrected, and after three the rest are estimated. The page keeps a running clock, says how far class is from its length, and lets you pick the song class ends on. In a class whose exit song is marked, it ends on the song before that. When a few times are in and class is 5 seconds or more off, **Find a swap to fix the length** lists single swaps that bring it nearer, skipping songs in the playlists ticked under **Don't repeat songs from**. Choosing one puts the new song in that spot in Spotify and leaves the other songs alone, with an Undo. The new song’s time is estimated until you read it. If you reorder the playlist, press **Reload songs from Spotify** and it marks only the times whose neighbouring songs changed. Times are kept in that browser only, with Spotify's IDs for the playlist and songs.

**Use this setup on another device**, at the bottom of the page, saves everything the browser remembers to a file, and loads it in another browser in place of what’s there. It’s also a backup. It never has the Spotify sign-in, feedback, or a class that isn’t saved yet. Later changes don’t follow by themselves.

**What this page logs**, at the bottom of the page, says what goes to the household server by itself. After each build, swap, save, problem and **How did class go?** answer, the page sends a record: the setup as typed, the AI model's suggestions kept and swapped out, how long each section is, and the buttons pressed since the last record. Every song, artist and playlist name read from Spotify is left out first, because Claude reads the log, and Spotify's terms keep its content out of AI models and lasting stores. If the server can't be reached, the last 20 records wait in that browser and go later. Nothing on the page waits for them. Made-up songs aren't logged. The server side is `rosie/playlistlog.py` in the private household-bot repo.

## Use it

Open https://christopherryanlynn-design.github.io/playlist-builder/ on any phone or computer. Every push to `main` republishes it, with a new address for each script so a browser never mixes two releases. Spotify only lets in people added under User Management in the app's Spotify dashboard.

## Run it on your own computer

Needs Python 3. Nothing to install.

- **Windows:** double-click `start.cmd`.
- **Mac:** `python3 serve.py`

It opens at http://127.0.0.1:8888/. That exact address is registered with Spotify, so sign-in won't work on another port or on `localhost`.

## Tests

Run `python3 test.py` (`py test.py` on Windows). It opens the tests in a hidden Chrome, Edge or Chromium, lists any that fail, and stops. It needs nothing installed besides Python and one of those browsers, and the app can stay open. Add `--all` to list every test.

To see them in a browser instead, open http://127.0.0.1:8888/tests.html with the app running.

The ones whose names start with `page:` use the real page, pressing its buttons and typing in its boxes: build a class and save it, swap and undo, lock and build again, edit a saved class, and what shows when the sign-in has expired or Spotify has a problem. Spotify, MusicBrainz and the household server are pretended, with canned replies, so they need no sign-in and send nothing. They leave the sign-in and setups in your browser alone. If the page starts asking a server for something new, add its reply to `web/pretend.js`, or the test says what was asked for and fails.

GitHub runs them on every pull request, and again before a push to `main` is published. If one fails, the live site stays as it was.

## Roll back a release

To put the page back as it was before a release, undo that release's merge and push to `main`: `git revert -m 1 <merge commit>`. The tests run and the earlier page is published. Browsers can hold the old files for about 10 minutes.

That doesn't touch what's saved in each browser, so the earlier page has to be able to read whatever the newer one saved. `python3 rollback.py` checks that it can: it goes from the released page to the one here and back, with a full setup and made-up songs. It exits 1 if anything would be lost. `RELEASE` in it is the release to go back to.

Before a big release:

1. Run `python3 rollback.py`.
2. On each device that's used, open **Use this setup on another device** and press **Save setup to a file**. Loading that file puts the setup back as it was that day. It doesn't hold a class that isn't saved to Spotify yet.
3. Merge the release by itself, so undoing it undoes nothing else.

## Files

| File | What it does |
| --- | --- |
| `web/fit.js` | Chooses the songs. Knows nothing about Spotify, so another music service could use it. |
| `web/fresh.js` | Finds songs that haven't been used before. |
| `web/songs.js` | Lists matching songs from MusicBrainz as one is typed. |
| `web/mix.js` | Adds up a playlist played with Mix on, and finds swaps that fix its length. |
| `web/draft.js` | Keeps the class on show through a reload. |
| `web/went.js` | Works out what a section should be next time from how it went. |
| `web/move.js` | The setup file for another device. |
| `web/read.js` | Reads song times off pictures of a Spotify playlist. |
| `web/vendor/tesseract/` | [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 and its English data, the text reader `read.js` uses. Apache 2.0. Loaded only when a picture is read (about 7 MB). |
| `web/spotify.js` | Sign-in (PKCE, no client secret) and playlist calls. |
| `web/app.js` | The page. |
| `web/feedback.js` | The Feedback window. Sends messages to the household server, which logs them in Task Master. |
| `web/log.js` | Keeps the latest steps taken on the page, for the log and for feedback messages. |
| `web/names.js` | Leaves out names read from Spotify from anything logged. |
| `web/record.js` | Keeps log records until the household server has them. |
| `web/screenshot.js` | Draws a picture of the page for a feedback message. |
| `web/sample.js` | Made-up songs for trying it without an account. |
| `web/tests.js` | The tests. |
| `web/pagetests.js` | The tests that use the real page. |
| `web/pretend.js` | The pretend servers those use, and what opens the page with them. |
| `serve.py` | Local web server, reachable only from this computer. |
| `test.py` | Runs the tests in a hidden browser. |
| `rollback.py`, `rollback/` | Checks that the released page can be put back without losing a saved setup. |

## Design help

[Impeccable](https://impeccable.style) 4.13.21 (Apache 2.0) is a design skill for Claude Code, in `.claude/skills/impeccable` and `.claude/agents`. It isn't part of the app or the live site. In Claude Code, type `/impeccable critique` or `/impeccable audit` and the part of the page to look at. Its automatic check after each edit isn't installed. Its telemetry is off, in `.impeccable/config.json`. To update it, run `npx impeccable update`. It reads [PRODUCT.md](PRODUCT.md), which says who the app is for and what design work must keep.

## Feedback window

The **Feedback** button is always there. When you're not signed in, it says so and asks you to sign in with Spotify first. Send or Shift+Enter sends a message; Enter starts a new line. Each new message is logged as a ticket and answered with its number, sometimes with one question. Each ticket is its own thread, shown by a short name with its number in small print under it: open it from the list to add more to that ticket. The list shows whether each ticket is open or done, and any reply. Done ones are folded away under **Done** at the end, unless one has a reply that hasn't been read. It's read from Task Master each time, so it's the same in every browser. A comment on the ticket shows up as a reply only if it starts with `Reply:` or `Your turn:`. `Your turn:` is for a ticket that can't close until the person who sent it does something: it goes to the top of the list, marked **Your turn**, and the step shows there and above the message box until they write back. A question they haven't answered shows the same way, marked **Needs your answer**. Screenshots you sent show in the thread, under the message they came with; press one to see it full size. Along with a new message goes the class setup (section names and times, the timing result, any message showing) and the browser version, which an AI model on the server reads to name and sort the ticket. **Every message also carries the page's own record:** the setup, the class on show and the latest things pressed, chosen and shown, without any song, artist or playlist name read from Spotify. The server puts that on the ticket, where Claude reads it. The page keeps the last 300 steps in that browser. **Add a screenshot of the current page** (**Add a screenshot** on a phone) also attaches a picture of the page, which does show playlist and song names; it's shown before it's sent.

It proves who is writing by sending the Spotify sign-in to the household server, which checks it with Spotify and doesn't keep it. The server side is `rosie/playlistfeedback.py` in the private household-bot repo.

The address is `ENDPOINT` in `web/feedback.js`, and must match the one in `connect-src` in `web/index.html`. With `ENDPOINT` empty, the button stays hidden.

**Pin to side** keeps the window open down the right side, and the page moves over to make room. The browser remembers it. It needs a window at least 1100 pixels wide; in a narrower one the window floats in the corner.

## Know before you use it

- Spotify's [developer policy](https://developer.spotify.com/policy) says Spotify can't be played publicly from a business and names dance studios. Check what the studio is licensed for before using this in class.
- The same policy bars apps from mixing or overlapping songs, so this app never does. For blended transitions, turn on crossfade in Spotify itself and pick the same length here; the timing allows for the overlaps.
- Unless you chose **Spotify’s Mix**, crossfade in Spotify must match the setting used here, with Mix, Automix, Autoplay, shuffle and repeat off, or class won't end on time. Off is the most exact.
- The Spotify sign-in is kept in the browser's local storage. That is fine for a personal app on your own computer. An app for many users should keep it on a server.
