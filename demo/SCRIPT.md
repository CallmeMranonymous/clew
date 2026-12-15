# Clew: demo video

**Working title:** *Follow the thread*
**Length:** about 3:00. Each act is self-contained, so it trims to 2:00 by cutting Act 4 (marked).
**Look:** the app's own design system: ivory paper, ink, one gold thread. Every motion graphic is built
in the same tokens, so the film and the product look like one thing.

Every number, quote, date and question below comes from the committed eval run
(`api/eval/results/test/`) or the live app. Nothing is staged.

---

## The idea

A *clew* is a ball of thread. Ariadne gave Theseus one so he could find his way back out of the
labyrinth. The English word *clue* comes from it.

The news is the labyrinth: thousands of articles, and the fact you need is split across two of them,
weeks apart, from different publishers. Vector RAG drops you in the right room and hopes. Clew hands
you the thread: every answer is a path you can walk back to the sentence that supports it.

The film has one visual motif: **a single gold line.** It opens as a loose thread, becomes the proven
path in the graph, becomes the underline under a quoted sentence, and ends as the line in the benchmark
chart. That gold is the product's own colour for "a claim", so this isn't decoration.

---

## Act 1: Cold open, *the wrong room* (0:00–0:30)

Black-on-ivory type, no logo yet. Silence, then one low tone.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 0:00 | A question types itself out, one key at a time, centred on an ivory page. | ON SCREEN: *"Did the Sporting News report on FC Cincinnati's achievement before The Roar mentioned Aston Villa's victory over Fulham?"* |
| 0:06 | A small caption: *MultiHop-RAG · test split · q0272*. | VO: "This is a real question from a public benchmark. Two articles, two publishers, five weeks apart." |
| 0:11 | **The "20 cards" shot.** Twenty passage cards fall into a stack, the way vector search retrieves. Each card lands with the same stamp: `mh:881a92b82b71 · Sporting News`. The counter ticks 1…20. Every card is the same article. | VO: "Vector search fetched twenty passages. All twenty came from the same article." |
| 0:20 | The stack fades. One line in ink: **"Insufficient information."** Small grey: *RAG, k=10 and k=20.* | VO: "So it gave up. The other article was there all along, a Premier League round-up headlined about Chelsea, with Villa's 3–1 win over Fulham inside it." |
| 0:27 | A loose gold thread enters from the left edge and stops. | (tone resolves) |

## Act 2: Title (0:30–0:38)

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 0:30 | The thread winds into the Clew wordmark (the ball-of-thread glyph), then the name. | ON SCREEN: **Clew** · *Every answer is a thread back to the sentence that supports it.* |
| 0:35 | | VO: "A clew is a ball of thread. It's how you get out of a labyrinth." |

## Act 3: The same question, in Clew (0:38–1:35)

Screen capture of the live app (clew-intel.vercel.app), MultiHop-RAG workspace. Scripted cursor,
1080p, slow and deliberate. Ask the question once before recording, so the answer comes from the
cache and the take is stable.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 0:38 | Ask page. The question is picked from **Try · MultiHop-RAG test questions**. "Follow the thread ↵". | VO: "Same question, same text, same model." |
| 0:44 | The planner steps tick in as it works. | VO: "Clew doesn't search for passages. Its pipeline has already turned all 609 articles into a graph: entities, relationships, dates, each one tied to the sentence it came from. Now it walks that graph." |
| 0:55 | The answer lands with the **ANSWERED** badge and claim markers. Zoom to the answer. | ON SCREEN (highlight): *Sporting News, 7 Oct 2023 … The Roar, 12 Nov 2023 … about five weeks before.* VO: "Yes. Sporting News first, on the seventh of October. The Roar five weeks later." |
| 1:05 | Click the first claim marker. The **evidence panel** slides in: the quoted passage, publisher, date. | VO: "Every claim has a marker. Every marker opens the passage it rests on." |
| 1:15 | Click **Read in context →**. The source page scrolls to the cited sentence, underlined in gold. | VO: "And every passage opens in the original article, at the exact sentence. Not a summary of it. The sentence." |
| 1:25 | Back to the answer: the verification line *3 of 3 claims verified* and the receipt (cost, latency, model calls). | VO: "Before you see it, a separate verification pass checks each claim against its quote. The receipt shows what the answer cost and how long it took." |

## Act 4: When the thread runs out (1:35–2:00) *(cut here for a 2:00 version)*

Fictional sample workspace (Corvane, all invented). **Check before the shoot:** in sample-data mode the app
answers this question PARTIAL, with the missing hop drawn. On the live site the sample workspace goes through
the real model, so I'll run it there first. If it doesn't come back PARTIAL with the gap shown, we film this act
on a local sample-data build, still captioned *fictional sample data*.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 1:35 | Ask: *"Which funds invested in Corvane Holdings before 2023?"* The answer comes back **PARTIAL**, and the missing hop is drawn as a gap in the thread. | VO: "The hardest thing to teach a model is to stop. One fund is dated 2021. The other is called a backer, but no source dates it, so Clew won't put it before 2023." |
| 1:50 | Hold on the missing-hop panel. | VO: "It says what's missing, instead of guessing. And it doesn't hide behind that: on questions the benchmark says are answerable, vector RAG with twenty passages said 'insufficient' 27% of the time. Clew, 13%." |

## Act 5: The numbers (2:00–2:30)

A clean ivory chart in the product's tokens. The gold line from Act 1 draws the Clew bar.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 2:00 | Three bars, strict accuracy, MultiHop-RAG test split, 2,380 questions: **Clew 75.4%**, RAG k=20 68.2%, RAG k=10 59.1%. | VO: "On the whole test split, 2,380 questions, with the same text and the same model, Clew scores 75.4%. Vector RAG with twenty passages: 68.2%." |
| 2:10 | Split by question type. The gap lives where it should: **temporal 59.5% vs 45.2%** and **comparison 65.1% vs 53.1%** (strict, against RAG k=20). | VO: "The gap is in the questions that need two sources and a timeline. That's what news questions are." |
| 2:18 | Cost and latency row, stated plainly: **$0.0042 vs $0.0010 a question; 10.2 s vs 1.7 s median.** | VO: "It's about four times the cost and six times slower: under half a cent and ten seconds for an answer you can check. We report that, because the rules say to, and because an analyst would ask." |
| 2:26 | A terminal: `make eval`. | VO: "Every number here reruns with one command." |

## Act 6: Who it's for, and the close (2:30–3:00)

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 2:30 | Three quick cuts of the app: **Timeline** scrubbing through dates; **Graph** connection finder; the **as_of / known_at** switch. | VO: "Clew is for people who are paid to be right about what happened and when: diligence teams, investigative desks, risk and compliance analysts. It knows what was true on a date, and what was known on a date. Those are different questions." |
| 2:45 | Pull out from the app; the gold thread from the opening runs from the answer back through the graph to the underlined sentence, one continuous line. | VO: "Built on HydraDB and SelfGraph." |
| 2:52 | End card: **Clew** · clew-intel.vercel.app · github.com/CallmeMranonymous/clew | ON SCREEN: *Follow the thread.* |

---

## How the video gets made

What I can build here, and what needs you:

| Piece | How | Who |
|---|---|---|
| App footage (Acts 3, 4, 6) | Playwright drives the live site with a scripted, eased cursor and records at 1920×1080. It's repeatable: re-shoot any take in a minute, with no stray clicks or loading flicker. | Me |
| Motion graphics (the 20-card stack, thread to wordmark, chart, end card) | Small HTML pages in the app's own CSS tokens, animated, recorded with the same Playwright pipeline. Same fonts and colours as the product. | Me |
| Edit and assembly | ffmpeg: cut to the timings above, crossfades, burned-in captions (many judges watch muted). | Me |
| Voice-over | Your voice: it's your product and it reads as more credible. Record each act's lines as separate takes on a phone in a quiet room, and I'll fit the cuts to them. | You |
| Music | One quiet royalty-free bed. I can't fetch licensed music from here, so you pick it, or we go without (the cold open works in near-silence). | You |

Before recording, I ask the Act 3 and Act 4 questions once on the live site so the answers come from
the cache. The take is then identical every time, and no recording session spends budget.

### Facts to keep straight on camera

- Strict accuracy: Clew 75.4%, RAG k=20 68.2%, RAG k=10 59.1% (2,380 test questions). The official
  metric gives 76.3 / 68.3 / 59.6%.
- Said "insufficient" on answerable (non-null) questions: Clew 13.3%, RAG k=20 27.5%, RAG k=10 39.0%.
- The verifier is a separate call to the same model, not a different model. Say "verification pass".
- q0272: RAG k=20 retrieved 20 passages, all from `mh:881a92b82b71` (Sporting News, 7 Oct 2023).
  The Roar's article (12 Nov 2023) is titled "City old boy has final say for Chelsea in eight-goal
  thriller, supreme Salah leads Liverpool surge". Clew cited both, in 14.0 s, for $0.0059, with 3/3
  claims verified.
- Clew isn't perfect, and the film doesn't claim it is: it's 59.5% on temporal questions. Don't say
  "solves" or "always".
