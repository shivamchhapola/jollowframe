---
name: comments-decide-horror-comedy
description: Channel playbook for "Your Fault, Honestly" — serialized, comment-driven horror-comedy YouTube Shorts and IG Reels. Covers 3-second muted-first hooks, retention benchmarks, Rubber-Band horror-comedy timing, Rule-of-Three subversion, binary A/B cliffhangers, and Part 2+ continuity in story.json.
---

# Comments-Decide Serialized Horror-Comedy (`Your Fault, Honestly`)

Synthesized from creator retention telemetry, the shared GitHub frameworks in `global/engine/skills/` (`storytelling-and-narrative`, `short-form-video-script`, `video-hook-writer`, `scripting-and-storyboarding`, `reels-script`, `youtube-shorts`, `story-interactive-fiction`, `story-series-continuity`, `thumbnail-concept`), and `design-taste-frontend/references/copy-tells.md`.

## 1. Quantitative Retention Benchmarks (Target Thresholds)
- **0–3s Hook (`Viewed vs Swiped Away`):** ~50–60% of all drop-off occurs in the first 1.5–3s. Target **≥70% Viewed** (viral tier: 70–90%; <50% throttles distribution).
- **Muted Autoplay Baseline:** ~80–85% of vertical feed viewers start on mute. Burned-in, high-contrast captions from word 1 lift retention by ~15–25%. **Always test the script muted first.**
- **Watch-Through (`APV`):** Target **65–70%+ APV** under 30s, or **50–55%+ APV** for 30–55s serialized episodes. Visual/camera changes every **2–4s** prevent mid-video retention cliffs.
- **Loop Multiplier:** >20% replay rate triggers viral push. End Part 1+ with an open loop or seamless rhythmic return; remember stories are recalled ~22× better than bare facts and earn ~62% higher saves.

## 2. Three-Channel Hook Architecture (First 3 Seconds)
Never open with black frames, logo stings, slow zooms, or "Hey guys / In this story..." (`video-hook-writer` + `reels-script`). Frame 0 must fire all three tracks simultaneously:
1. **Visual Hook:** Most striking/uncanny PS1/PS2 frame already in motion (e.g., glowing eyes in fog, levitating demon by a mini-fridge, elevator dropping past `-13`).
2. **On-Screen Text Hook (3–6 words):** Immediate conflict or contrast (`"RENT WAS $400 FOR A REASON"`, `"NEVER LOOK AT HIS EYES"`).
3. **Verbal Hook:** Drop *in media res* at the collision of dread and annoyance—no setup preamble.

## 3. Horror-Comedy Narrative Engineering
Both horror and comedy use the exact same physiological loop (**Setup → Tension → Sudden Release**): horror releases with dread, comedy releases with surprise (`Rubber-Band Method`).
1. **Play the Horror Straight:** If the 3D environment, lighting, fog, and sound design aren't genuinely unsettling, the comedy loses contrast and turns into cheesy spoof.
2. **Mismatched Premise:** Pair mortal/supernatural peril with petty, modern, minimum-wage, or broke-adult problems (security deposits, Venmo, expired leftovers, broken card readers, hold music).
3. **Rule of Three Subversion:**
   - *Beat 1 (Setup):* Establish the scary rule or pattern (e.g., *"Rule 1: Never make eye contact."*).
   - *Beat 2 (Reinforce):* Prove the threat is real in the 3D world.
   - *Beat 3 (Subvert):* Break expectations via absurdly normal/petty escalation (*"Do I get the loyalty discount?"*).
4. **Visual Setup → Visual Punchline:** Use sudden PS2 camera cuts (e.g., scary silhouette → deadpan close-up holding shredded mozzarella) so gags land even on mute.

## 4. Anti-Slop Dialogue & Voice Rules (`copy-tells.md` + `voice-style`)
- **Zero AI Tells:** Ban *"Meanwhile...", "Little did they know...", "Unleash", "Realm", "Testament", "Here's the thing", "Let that sink in"*, and generic AI names (`Priya`, `Marcus`, `Lena`, `Elara`, `Acme`, `Northwind`).
- **Distinct Character Voices:** Never let the protagonist and monster sound like the same snarky narrator. Give each character a concrete vocal register, pacing, and status tag in `story.json`.
- **Every Line Earns the Next:** Target ~95–130 words for a 35–45s episode (~150 WPM). Cut every adjective that can be replaced by a specific prop (`"garlic powder"` > `"cheap spice"`, `"2019 roller hot dog"` > `"old food"`).

## 5. Interactive "Comments Decide" Mechanics & Continuity
Follow `story-interactive-fiction` + `story-series-continuity` (`story.json` Bible):
- **Two Equally Disastrous Options (`A` vs `B`):** Both choices must be funny, chaotic, and tempting—never an obvious "smart vs. dumb" choice.
- **Explicit Vote Prompt:** Show bold `A` and `B` PS2 choice cards for the final 4–6 seconds with clear verbal + text callout (`"Comment A or B — Top comment decides Part 2"`). Immediately pin a starter vote comment on upload.
- **Episode `N+1` Continuity Receipt:** Open Part 2+ with a 1.5s visual receipt of the winning choice (*"You voted B — so we asked him for rent..."*), and strictly track `characters` (alive/annoyed/banished), `props/inventory`, and `consequences` in `stories/<arc-id>/story.json`.

## 6. Scene-by-Scene Approval Workflow (Mandatory for Ep 2+)
Build episodes **one scene at a time** — never render the full episode upfront without checking each scene:
1. Build Scene `k`: audio clip(s) + 3D blocking + camera + lighting + dialogue box.
2. Render/preview Scene `k` clip/stills and wait for user approval.
3. Move to Scene `k+1` only after approval.
4. Stitch all approved scenes together with SFX/ambience into the final MP4.
5. **Respect Mystery Rules:** If a rule says *"never look at its eyes"*, keep the entity's eyes completely hidden until the viewer actually chooses to look! Keep PS1/PS2 lighting stable (no harsh vertex wobble or strobing lights).
