# Paseo Orbit

A [Paseo](https://paseo.sh) plugin that shows your agents as an orbit: a wireframe figure in the middle, your sessions circling it, their subagents and background tasks circling them. Desktop, web and phone.

![Sessions orbiting the figure, one waiting for a session it started](docs/screenshot.png)

*Made-up data.*

## Credit

**The visualization idea is not mine.** The wireframe figure with its crew in orbit comes from [Infinitary](https://github.com/infinitary-labs/infinitary-apps) by Infinitary Labs, Inc., and this plugin reuses its drawing code (MIT, see [THIRD_PARTY_LICENSE](THIRD_PARTY_LICENSE)). What this repository adds is the Paseo side: the tree across hosts, the links between sessions, the sidebar and phone views. It is not affiliated with or endorsed by Infinitary or Paseo.

## Install

Needs Paseo 0.22.4 or later, on the daemon and the app.

1. In Paseo, turn on **Settings > Plugins > Enable plugins**. Plugins are trusted code without a sandbox, so read what you install.
2. On the daemon's machine:

   ```sh
   paseo plugin install git:gianlucapargaetzi/paseo-orbit
   ```

3. Open the orbit from the sidebar.

Update with `paseo plugin update paseo-orbit`, remove with `paseo plugin remove paseo-orbit`.

## What it reads

Titles, states and usage figures of the agents on your connected hosts, the last 200 timeline entries of loaded sessions (to find subagents and the director's messages), the labels and pending questions of sessions, and, for this host, the pull requests of the GitHub repositories in this host's workspaces, through your `gh` login. To ask the local daemon it reads the listen address from `config.json` and uses `PASEO_PASSWORD` if set. For the phone it reads from this host's `~/.paseo` whether `push-tokens.json` holds a registration (no token leaves the plugin's server) and the push lines at the end of `daemon.log`, and asks the daemon for its AFK switch. It sends nothing to any other service.

## What it shows

- **All**: the sessions of every connected host circle the figure, grouped only by workspace and project, under the sidebar name. A workspace with one session is that session.
- **Inside a node**: its child sessions, or its subagents. Smaller solids around a body are its children: tetrahedra for subagents, diamonds for workflow steps, balls for background tasks (shells, monitors).
- **Leads**: a session with sessions under it has them circling it. No session has its name written: names show under the pointer, and what needs you blinks.
- **Plain builds**: a `Build #<n>` session without workflow steps, and the only session of its issue, is one shard, like a workflow step, close to its lead while it works, waits for you or has failed (inside the lead: close to the figure). Its subagents and tasks circle it; its pull requests circle the lead. With rings round the lead the shard is outside them. Once it is done, only the diamond is left there (so is any build with a pull request, see Issue builds); merged, it stays for **Keep merged pull requests for**. With no pull request to show, it keeps an empty ring as below. A second step turns it into a ring: workflow steps, or a second session of the issue, titled `Build #<n>` or `Review #<n>`. Which builds had steps is read from the session's metadata, so one whose machine runs no helper plugin counts as plain.
- **Issue builds**: a session that a `project-lead` started under the title `Build #<n>` (more text may follow), and that is not a plain one, is no shape of its own but a ring round its lead, one per issue, in the order of the numbers. Its workflow agents sit on it as diamonds, or as dots with **Summarise workflow subagents** on; a click or tap on the ring or on one of them opens the build, never looks inside it, and pointing there shows its card. Between two rings the nearer one counts. A retry or a review of an issue shares the ring, which then stands for the newest session; each of its sessions without steps of its own sits on it as a diamond. Each ring is a tilted orbit in the colour of its issue, and turns round its lead like a gyroscope (the tilt comes and goes; not with reduced motion); what is on it circles at a third of that pace. The ring is red while that session waits for your permission (flashing) or has failed, and green while it has an unread answer. While you are in the chat of a build, or of a session it started, its ring flashes slowly, also when red or green; a request for permission keeps its own flashing. Other sessions of the lead, and sessions a build started, stay shapes. What else a build has rides on its ring too, in one row after the agents: subagents and background tasks, the services it is calling, and, while the workflow runs, its pull requests with their numbers. A retry's ring carries what every attempt still has. Once every session of the issue is done (idle, no workflow running) and there is a pull request, the ring unwinds: its agents run into the pull request, which then circles the lead alone, an unread answer or not. The build's chat is then no longer in the orbit. Without a pull request Orbit can see, or with **Pull requests** off, the ring stays: with an open one until it is merged, whatever **Hide when idle for** says, else by that setting; a merged one is taken off. It does not come back: this device remembers it, and a merge from before Orbit was opened is found among a repository's latest 100 closed pull requests. So a ring can stay while GitHub does not answer. A build started after the merge is a new ring.
- **Follow-ups**: a session titled `Review #<n>`, `Repair #<n>`, `Fix #<n>` or `After #<n>` (`PR #<n>` too, more text may follow), in the same repository, where `<n>` is the number of a pull request or of the issue it closes, circles that pull request as a small moon once it is off its ring: orange at work, red (with a light when waiting) where it needs you, grey when done. Point at it for its card, click it to open it. A merged pull request stays past its time while one is at work; after that they are ordinary sessions again. A follow-up with a workflow or sessions of its own stays a shape.
- **What cannot be read**, so it is never drawn: a review's verdict or "changes asked" (GitHub holds no review of a pull request made and reviewed by one account, and the review writes none Orbit could rely on), what a session is for unless its title says so, a fix or docs step run inside a session under another title, cleanup run by a script, and sessions that are archived or on a host that is not connected.
- **Order of the orbits**: circles of workflows are the innermost around a session: first those of its own runs, then a lead's issue rings. All that is on none of them goes round one circle clearly outside them: its subagents and background tasks, plain builds, summaries, services and pull requests; sessions under it are further out still. What a build has stays on its ring, and what a plain build has circles its shard. Without a ring everything stays close. This holds in the sidebar, on the full screen, inside a session and with sessions grouped by machine.
- **Places**: sessions and workspaces keep their order, however busy they are. One that appears or leaves moves the others up, and none swaps. A session's pull requests circle it by number; every open one is shown, and merged or closed ones only while there are fewer than four.
- **Workflows** (in full): each run has its own tilted ring in its own colour round its session, turning like a build's ring; the rows of N workflows round one shape are 360/N apart. Each ring is there from its first step on, also inside the session and with sessions grouped by machine. Steps appear on it one by one; when the run is over they fly back and the circle unwinds.
- **Room**: every body gets as much of the orbit as what circles it, so shapes do not overlap on the full screen, except that a tilted ring passes behind and in front of the shape it circles and its row draws together when the ring is seen edge-on; equal sessions are drawn at the same size under any lead, and no family reaches the figure. So one crowded lead shrinks everyone's sessions. Before they get small, no room is kept for the numbers of pull requests, and those on build rings are smaller diamonds. Where one family does not fit even when small, all are small and it reaches towards the edge. The sidebar draws shapes larger (sessions a little less than what circles them), so in busy scenes they may touch, and its last pixels fade out on every side.
- **Summaries**: subagents (with background tasks), tool usage and workflow subagents are each drawn in full or as one small ring (a dot per member, an arc per step), from the first one on, on one circle with the pull requests, which always stay single with their number. On a build's ring the symbols and the single ones, services included, ride on the ring itself; its workflow agents are never one symbol, the workflow setting only picks diamonds or dots. Settings decide, never the size of the view; all three start off, so everything is drawn in full. The update that made this so also switched off the ones a device had stored as on, once. Point at the session for the counts. Inside a session the rings circle the figure.
- **Workspaces and projects**: a group has no body and no circle of its own. A project with a `project-lead` has its sessions, from all its workspaces, circle the lead; the lead's project is the one its `lead.scope` names, else that of its workspace. A project has one lead in the drawing, a live one before a closed one, then the newest, across all hosts: what hung under a replaced lead (build rings included) hangs under it, and the director's messages and questions go to it. The replaced lead is not drawn once it is closed, unless it waits for you or has an unread answer; until then, and while it is open, it circles the new lead as an ordinary session. Without a lead, a workspace's sessions keep together in their places as one group, which circles the figure. With sessions grouped by machine, they are next to each other on their machine's circle.
- **Roles**: a session labelled `orbit.role` `director` or `project-lead` is gold with a soft glow, also when idle (red and green still win).
- **Director and project leads**: each stands on its own, never in a workspace's group. No session circles a `director`, whatever the labels say, only its own subagents and tasks. The director does not show as waiting for its project leads; for other sessions attached to it, it does. A lead's builds still circle their lead.
- **Messages and questions**: a message the director sends to a project lead flies to it as three small moons, round the figure, and bursts into dust there, with a short flash and a ring at the lead. A question the director asks you for a lead flies from the lead to the director; a thin line then stays between them until you answer, and dissolves from the director to the lead. That is all an answer shows: the first message the director sends that lead within five minutes of it does not fly. The line stays on both ends while the shapes move, and swings over smoothly when it has wound nearly once round. Moons, dust and line are in the lead's colour (six colours, dealt by repository name). Where the director and every lead that asks are drawn, the director does not turn red for such a question, however deep it sits. Where one of them is not drawn, it stays red, and it does for any other request. Which lead a question is for is read from its words: the first lead whose repository, project or session name (`Lead <name>`) stands in its header, else in its text, so a question that only mentions a lead counts for it. Messages are the `send_agent_prompt` calls in the director's history, so only those of a loaded director show, and not ones sent with the `paseo` command. The sidebar draws them too, smaller.
- **Phone**: while a phone is registered with this host for push notices and has them on, a tiny phone sits on a ring round the figure, as a moon: parked in front and dim while AFK mode is off or unknown, circling with a short trail while it is on (a daemon that has the switch; Paseo 0.22.4 has none). While sessions wait for your answer or approval it stops in front and turns red, with their number from two on. A push flies from the figure's head into it and lends it its colour: green for finished, red for a permission or an error, blue for plugins and the rest. The trail is all that shows of its ring. Sessions, pull requests and tethers keep off it, as do the rings' radii (a tilted ring passes behind or in front of it), so with a phone they leave the figure a little more room. Where your system asks for reduced motion it stays parked. Not shown: whether you are away (more than 3 minutes without input), whether the phone is reachable, and whether a push arrived. Pushes of other hosts are not seen.
- **Projects**: a faint colour cloud lies behind each family, one colour per Paseo project. With more than six projects some share a colour.
- **Context**: a light inside each session grows as its context fills, and pulses white above 85%.
- **Waiting**: the figure turns to the session waiting for you, an issue build on its ring included, one after another when there are several.
- **Today's stars**: on the night sky behind both views, each session that finishes a task while Paseo is open leaves a small gold star until the day ends.
- **External tools**: while a session calls a connector or MCP server, or searches or reads the web, a violet satellite curls out of it, with points running from the session to it, and curls back a few seconds after. Paseo's own tools and command line programs are not shown, nor are calls made by subagents or workflow steps. State is read every 2.5 seconds, so it can show that late.
- **Idle**: a session idle for an hour (Settings, "Hide when idle for") leaves the orbit and comes back once it works again, as after your next message. Ones with an unread answer, a role title, or something running under them stay, as do issue builds with an open pull request (see Issue builds).
- **Orange** working, **green** an unread answer, **red** waiting for your permission or failed, **blue** idle, faint not active.
- **Click** looks inside, or opens the session when there is nothing inside. **Open** or a click on the figure opens the current one.

Archived sessions and workspaces are left out. A finished subagent stays for a few seconds, then collapses and flies into its session.

## Sidebar overview

A small orbit sits at the bottom of the sidebar, on a night sky, with what is active now; drag the bar above it to resize it. Green shapes have an answer you have not read yet; they turn blue once you open them. Red ones wait for your permission (blinking, with a light) or failed. What waits for you or failed is shown here also when it sits deeper or was left out; an issue build whose project lead is shown, however deep, stays its ring and is no shape besides. A click on a waiting one goes to its chat. The chat you are in flashes slowly; on a host without the plugin, a workspace with several chat tabs flashes as a whole. Orange sessions work. A click opens it, or looks inside on the full screen. Hide it under Settings > Sidebar ("Orbit overview").

## Effects and settings

Settings > Plugins > paseo-orbit:

- **One orbit per machine**: a cluster per host instead of one orbit.
- **Event sparks**: a spark out when a session starts working, back when it finishes, a burst when it needs you; arrivals appear where their spark lands, departures dissolve.
- **Activity flicker**: a soft flash when a session's activity or context changes.
- **Pull requests**: a diamond with the number. While open its colour says whether it can be merged: red failed checks; else orange while checks or its issue's workflow run; else grey for a draft, and green otherwise (checks passed or none). A workflow counts if it runs in the session that opened it, has its branch checked out, or is named after it or its issue; so one that opened it and now builds something else turns it orange too. Purple is merged, red closed. It circles the session that opened it (for an issue build, it rides on the build's ring; for a plain one, it circles the lead; a finished build's circles the lead too), on its workflow's ring while that runs, unless the session has issue rings, which its own pull requests keep outside (seen in what it, its subagents or its workflow ran), else the one with the branch (or its issue's `wip/` branch) or the issue's build (the issue its branch names, else one it closes), else the project lead whose `lead.scope` is its repository; only a repository without such a lead has it swirl on its own between the shapes (repository and title on hover). It bursts when it merges. A click on a diamond opens it on GitHub. Merged and closed ones stay for an hour, then dissolve (Settings, "Keep merged pull requests for"; "Only the animation" takes them off right after the burst).  A merge made while the orbit was closed or reloaded bursts when it is back, as long as the merged one is still kept and the view had drawn it open before (on the phone app a reload may forget that). A merge Paseo already knows of, as after its "Merge PR" button, is asked for again after a few seconds instead of half a minute. Also box builds, as long as this host has a checkout of the repository.
- **Shown on hover**: model, context used, time since start, time since your last message, cost.

## Phone

A tap on an agent does not open its chat. A small panel drops in at the top and the orbit glides down to re-centre below it. It holds the session name (tap it for the full chat), a button for the last message, a close button and a one-line input that grows as you type. The keyboard never covers it.

- A message to a running session is queued, not interrupting.
- Permission requests and questions are answered in the panel.
- There is no mic button, as a plugin cannot record: dictate with the keyboard's own mic key.
- A workspace with no session shows a note with an open button.
- Model picker and attachments are in the full chat.
- The same happens in any narrow (compact) window. The strip Paseo leaves above the home indicator is measured and drawn over (`client/phone.ts`).

A session with a started session still at work shows as waiting for it, not idle. The started session circles it, with no line between them.

## Workflow steps

A Claude Code workflow runs each step as its own agent, which Paseo does not report. Install the helper on the machine that runs the workflows (not needed where Orbit itself is installed, unless workflows run there too):

```sh
paseo plugin install git:gianlucapargaetzi/paseo-orbit:helper
```

Until a run's steps arrive, the run shows as one more subagent; it then moves onto its circle and splits into them. Each step then shows as a diamond under its session, on the run's circle: orange while it runs, red if it failed, dimmed when it finished, and gone a few seconds after the whole run ends. The helper reads Claude Code's workflow files under `~/.claude/projects` and writes step names and states to the session's metadata. It watches a session from its next turn on. A run that ends while the helper is not loaded (during a plugin update or reload) keeps showing as running until any agent on that machine starts or ends a turn, is closed or is archived: the helper then reads the sessions left with a running step again. Pull requests a session already holds stay beside those read. Where none of its workflow files can be read, the helper writes nothing, so a step left running there goes on showing as running. Those files are Claude Code's internal format, so an update may stop the steps from showing. Up to 30 steps are kept per session and 12 shown round it. A run cut off by a restart of the daemon leaves no end record, so its steps may show as running again when the session is reopened.

## Company hierarchy

The tree comes from agent labels, so it works across hosts:

| Label | Value |
|---|---|
| `paseo.parent-agent-id` | the parent's agent id |
| `paseo.parent-server-id` | the parent's host, when it is another one |
| `orbit.parent-agent-id`, `orbit.parent-server-id` | the same, for an agent that starts workers: Paseo refuses the `paseo.*` ones from an agent |
| `orbit.role` | `director`, `project-lead`, `issue-lead`, `engineer` |

A session is a square antiprism, a subagent a tetrahedron, a workflow step a diamond, a background task a ball; a role picks another solid.

Paseo does **not** set the parent labels on a worker started on another host (tested with 0.22.4), so whoever starts it passes them:

```sh
paseo run --host <box> \
  --label paseo.parent-agent-id="$PASEO_AGENT_ID" \
  --label paseo.parent-server-id="$(paseo daemon status --json | jq -r .serverId)" \
  --label orbit.role=project-lead \
  "..."
```

## Which workers appear

Any Paseo daemon that is added as a host in the app. A sandbox needs its own daemon, added once (relay pairing link), on each app that should show it. A stopped sandbox is listed as unreachable. A sandbox without a daemon does not appear.

## Develop

Needs Node 24.

```sh
git clone https://github.com/gianlucapargaetzi/paseo-orbit && cd paseo-orbit
npm install
paseo plugin install "$PWD"
npm test && npm run typecheck
paseo plugin reload paseo-orbit
```

`client/model.ts` builds the tree, `client/useHostData.ts` reads the hosts, `client/engine.web.ts` draws, `client/gyro.ts` is the geometry of the tilted rings, `client/mail.ts` and `client/mail.web.ts` time and draw the director's messages and questions, `client/mobile.ts` and `client/mobile.web.ts` the phone, which `server/mobile.ts` reads.
`client/vendor/scene.js` is generated from [infinitary-apps](https://github.com/infinitary-labs/infinitary-apps) (MIT, `THIRD_PARTY_LICENSE`). Rebuild it with `npm run vendor -- /path/to/infinitary-apps`; the commit used is in the file's first line.

## Limits

- The phone app runs the same drawing inside Paseo's web frame, on the Orbit screen only (no sidebar view). `client/vendor/frame.js` is generated: run `npm run frame` after changing the drawing.
- A question written in plain text is not told apart from other answers: it shows green.
- Subagents of this host are asked from the daemon (no daemon password). The next two points apply to other hosts.
- Background subagents: Paseo 0.22.4 reports them completed to plugins while they run. When a session is idle but its workspace is still running, the ones started since its last message are shown as live. This needs the workspace to hold one session.
- Subagents are read from the last 200 timeline entries of each loaded session; a session that is not loaded shows none.

## License

[MIT](LICENSE). The vendored drawing code is MIT, copyright Infinitary Labs, Inc.
