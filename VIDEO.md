**Submitted video (public):** https://www.youtube.com/watch?v=VV8ALToC-tY (2:49). The shot list below was the planned script; the submitted cut follows the real footage and does not include a finished cloud re-teach report.

# Demo video plan (target 2:45, hard limit 3:00)

Record on **your laptop in desktop Chrome**, where Gemini Nano runs. Use 1080p screen capture with the cursor visible. Show no real pupils' names or faces and no third-party logos.
The rules require English (or English subtitles). Upload to YouTube as **Public** and paste the link on Devpost.

**Before recording**
- Open the hosted app (or `npm run dev`) **without** `?mock=1`. Check that the status bar shows **🔒 Gemini Nano ready**. If it shows "Get Gemini Nano", click it and wait for the download.
- Click **Try the demo class** once beforehand. **Mark all 8 scripts in advance** so the review and report shots have data. Nano on CPU took about 113 seconds per script on a 27 Nov 2026 run; budget two minutes each, and mark all 8 in advance.
- Then create a **second** demo class (click **Try the demo class** again) to use for the one live mark on camera.
- If the cloud is connected, make sure one cloud call works (Build checks) before you record.
- To show offline, have the Wi-Fi/airplane toggle ready in the system tray.

| Time | Shot | Voice-over (suggested) |
|---|---|---|
| 0:00–0:15 | A stack of answer sheets, or a title card: "112 scripts. One teacher. One weekend." | "Teachers in Nigeria often mark for classes of 60 to 100 or more. One test can take a whole weekend, so feedback comes weeks late." |
| 0:15–0:25 | RedBiro welcome screen and the four-step strip (☁ Rubric · 🔒 Mark · You · ☁ Re-teach) | "RedBiro marks handwritten scripts on the teacher's own laptop with Gemini Nano, and uses the cloud only where no pupil data is involved." |
| 0:25–0:50 | **Rubric** tab: question and marking guide → **Build checks with Gemini**. The **☁ Cloud** badge appears, and so do 6 one-point checks that sum to 6. Edit one check. | "The cloud does the heavy thinking once per test: it turns my marking guide into one-point checks that must add up to the max mark. I can edit any of them." |
| 0:50–0:58 | **Turn Wi-Fi off** on camera. The status chip changes to "Cloud: offline". The **Privacy lock** chip is visible. | "Now I go offline. The privacy lock means scripts can only be marked on this laptop." |
| 0:58–1:35 | **Scripts** tab: add photos (or **📷 Use camera** on a printed sample), then **Mark on this laptop 🔒**. Show the progress box and timer. **Cut or speed up** the wait and caption the real time (on 27 Nov 2026 it was about 113 s per script on CPU). The result appears with **🔒 On this laptop**. | "Nano first reads the handwriting, then answers yes or no for every check against that text. RedBiro adds up the ticks itself. On my CPU-only laptop that takes a minute or two per script, with no internet and no cost per script." |
| 1:35–2:00 | **Review** tab: open a flagged script (**Needs your check**). Expand "What Gemini Nano read". Click one ✗ to make it ✓. The total updates and **Teacher changed** appears. | "I stay in charge. Low-confidence scripts are flagged, I can see what Nano read, and one click overrides any tick." |
| 2:00–2:05 | Footer close-up: "8 marked on this laptop · 0 KB of student work uploaded" | "Zero bytes of pupils' work uploaded." |
| 2:05–2:35 | **Wi-Fi back on.** **Class report** tab: distribution and per-check bars. Scroll the **exact JSON payload** (no names). Click **Write re-teach report with Gemini**. The **☁ Cloud** badge appears with common mistakes, a 10-minute re-teach plan and practice questions. | "Back online, only anonymised counts per check go to Gemini in the cloud. Here's exactly what's sent. Back comes what to re-teach tomorrow morning." |
| 2:35–2:45 | Optional: turn the privacy lock off → "Cloud fallback allowed" (for laptops without Nano). End card: the GitHub URL, the live URL, "Built with Firebase AI Logic hybrid inference". | "On laptops without Nano, the teacher can choose cloud fallback, so it works on any device. RedBiro: mark a whole class on your laptop." |

If no script is flagged **Needs your check**, use the **All** filter and pick the script whose ticks you disagree with.

**Honesty notes for the voice-over:** the demo scripts are synthetic (say so once, or add a small caption). Don't claim accuracy or time-saved numbers; we haven't measured them on real scripts yet.
If you speed up the marking wait, add a caption such as "sped up 4×".
