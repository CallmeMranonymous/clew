# Clew: demo video

**Working title:** *Follow the thread*
**Main cut: 2:00.** That's what the brief asks for; check the submission form's limit once it's out.
**Extended cut: about 3:00**, for the README and for judges who want more (see the end of this file).
**Look:** the app's own design system: ivory paper, ink, one gold thread. Every motion graphic is built
in the same tokens, so the film and the product look like one thing.

Every number, quote, date and question below comes from the committed eval run
(`api/eval/results/test/`), a logged run, or the live app. Nothing is staged.

---

## The idea

A *clew* is a ball of thread. Ariadne gave Theseus one so he could find his way back out of the
labyrinth. The English word *clue* comes from it.

The news is the labyrinth: the fact you need is split across two articles, weeks apart, from different
publishers. Vector RAG ranks passages by how similar they look and hopes the right two come back.
Clew knows each article's publisher, date and the entities it mentions, so it can go and get the other
one, and every answer is a thread back to the sentence that supports it.

One visual motif: **a single gold line.** It's a loose thread in the cold open, the route the planner
takes in Act 3, the underline under the quoted sentence, and the Clew bar in the chart. That gold is
the product's own colour for "a claim", so it isn't decoration.

---

# Main cut (2:00)

## 1. Cold open: *the wrong room* (0:00–0:20)

Ink on ivory, no logo. Near-silence, then one low tone.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 0:00 | A question types itself out on an ivory page. | ON SCREEN: *"Did the Sporting News report on FC Cincinnati's achievement before The Roar \| Sports Writers Blog mentioned Aston Villa's victory over Fulham?"* Caption: *MultiHop-RAG · test split · q0272* |
| 0:05 | **The stack.** Passage cards fall into a pile, the way vector search retrieves them. Each one lands stamped `Sporting News · 7 Oct 2023`. The counter runs 1…20. | VO: "A real question from a public benchmark. Vector search fetched twenty passages. All twenty came from the same article." |
| 0:13 | The stack fades. One line in ink: **Insufficient information.** Small grey: *RAG, k=10 and k=20. Same text, same model.* | VO: "So it gave up. The other article was in the corpus all along: a Premier League round-up headlined about Chelsea, with Villa's win inside it." |
| 0:19 | A loose gold thread enters from the left and stops. | (tone resolves) |

## 2. Title (0:20–0:25)

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 0:20 | The thread winds into the Clew glyph, then the name. | ON SCREEN: **Clew** · *Every answer is a thread back to the sentence that supports it.* VO: "A clew is a ball of thread. It's how you get out of a labyrinth." |

## 3. The same question, in Clew (0:25–1:05)

Screen capture of the live app, MultiHop-RAG workspace. Scripted cursor, 1080p.

**Timing rule:** the hero take is the first, uncached run on the live site, so the wait and the receipt
are real. The wait is compressed in the edit and captioned with the real time from that run's receipt.
If we ever have to film a cached retake, the receipt shows the cache (≈0 s, $0), so we don't show that
receipt. We caption the logged real run instead.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 0:25 | The question is picked from **Try · MultiHop-RAG test questions** → "Follow the thread ↵". | VO: "Same question, same text, same model." |
| 0:28 | "Waiting for the planner…", sped up. Caption, bottom right: ***real time 14 s · shown faster*** (use the receipt's exact figure). | VO: "Before any question, every article went into a graph: its publisher, its date, the entities it mentions, and the facts it states, each tied to its sentence." |
| 0:34 | **The route (the graph doing the work).** Answer lands. Cut to the planner steps the app lists under it, with the gold thread drawing down through the ones that found each source: *search articles "FC Cincinnati achievement" · publisher The Sporting News* → *search articles "Aston Villa Fulham victory" · publisher The Roar* → *list articles · mentioning FC Cincinnati* → *verify 3/3 claims*. | VO: "Clew didn't search for text that looks like the question. It asked the graph for Sporting News on Cincinnati, then The Roar on Villa, bounded by date, then for every article that mentions FC Cincinnati. Vector search can only ask one thing: what looks similar." |
| 0:44 | The answer and its **ANSWERED** badge, the two dates highlighted. | VO: "Both sources, both dates: Sporting News on the seventh of October, The Roar on the twelfth of November. So, yes." |
| 0:50 | Click a claim marker → the evidence panel slides in → **Read in context →** → the source page scrolls to the sentence, underlined in gold. | VO: "Every claim opens the passage it rests on, and every passage opens the original article at that exact sentence." |
| 1:00 | The verification line *3 of 3 claims verified* and the receipt: cost, time, model calls. | VO: "A verification pass checks each claim against its quote before you see it. The receipt shows the cost." |

The steps on screen are the real ones from a logged run of q0272. Before filming, check that the live
run lists the same kinds of steps (publisher-scoped searches, an entity mention list). Use whatever the
filmed run actually shows, and change the VO to match.

## 4. When to stop (1:05–1:20)

A small table, same tokens. The point is precision, not just that Clew refuses less.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 1:05 | Two rows. **Truly unanswerable (279 null questions): correctly refused.** Clew 98.9% · RAG k=20 98.9% · RAG k=10 99.3%. | VO: "When the benchmark has no answer, Clew says so: 99% of the time, the same as RAG." |
| 1:11 | **Wrongly refused answerable questions.** Clew 13.3% · RAG k=20 27.5% · RAG k=10 39.0%. Small grey line underneath: *Refusal precision: Clew 50%, RAG k=20 32%.* | VO: "When there is an answer, it gives up half as often. It still refuses too much: half its refusals had an answer. We'd rather it say 'I can't find it' than guess." |

## 5. The numbers (1:20–1:45)

The full table, every type, including the ones we don't win. The gold line draws the Clew column.

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 1:20 | Strict accuracy, 2,380 test questions: **Clew 75.4%** · RAG k=20 68.2% · RAG k=10 59.1%. | VO: "On the whole test split, with the same text and the same model: 75.4% against 68.2%." |
| 1:26 | By type, all four rows, held long enough to read (Clew · RAG k=20 · RAG k=10): **Inference** 88.7 · 88.7 · 85.8 · **Comparison** 65.1 · 53.1 · 38.2 · **Temporal** 59.5 · 45.2 · 31.0 · **Null** 98.9 · 98.9 · 99.3. | VO: "On simple lookups it's a tie. On no-answer questions, a tie. The gain is all in comparisons and timelines, which is what questions about the news are." |
| 1:36 | Cost and latency, plainly: **$0.0042 vs $0.0010 a question · 10.2 s vs 1.7 s median.** | VO: "It costs four times as much and takes six times as long: under half a cent and ten seconds for an answer you can check." |
| 1:42 | Terminal: `make eval`. | VO: "Every number reruns with one command." |

## 6. Who pays, and the close (1:45–2:00)

| Time | Picture | Voice-over / on screen |
|---|---|---|
| 1:45 | Quick cuts: the **as_of / known_at** switch, the timeline scrubbing. | VO: "Clew is for teams who are paid to be right about who did what, and when. We'll sell it per seat plus ingestion volume, starting with adverse-media screening for KYC and sanctions, where a missed link is a fine." |
| 1:55 | The gold thread runs from the answer back to the underlined sentence. End card: **Clew** · clew-intel.vercel.app · github.com/CallmeMranonymous/clew · *Built on HydraDB and SelfGraph.* | ON SCREEN: *Follow the thread.* |

---

# Extended cut (about 3:00): what it adds

Insert these after Act 3. All three use the **fictional sample workspace** (Corvane; every entity and
publisher is invented) and are captioned *fictional sample data* on screen. They show capabilities;
they aren't benchmark results.

1. **A real graph path (≈20 s).** Connection finder: Mira Kesselring → Brightwater Maritime. The proven
   path draws in gold, hop by hop, each edge opening its quote. VO: "When the answer is a chain, Clew
   draws the chain." Check the path on the live site before filming.
2. **Stopping mid-chain (≈20 s).** "Which funds invested in Corvane Holdings before 2023?" comes back
   PARTIAL, with the missing hop drawn as a gap. **Check before filming:** in sample-data mode the app
   gives exactly this. On the live site the sample workspace goes through the real model, so run it there
   first. If it doesn't come back PARTIAL with the gap, film this on a local sample-data build.
3. **Two kinds of date (≈20 s).** The same question with `as_of` (what was true on a date) and
   `known_at` (what had been reported by a date).

Don't put the path shot in the main cut as if it explained the benchmark win. On MultiHop-RAG most
of Clew's gain comes from scoped retrieval over the graph's article/publisher/date/entity structure. A
drawn multi-hop path was rarely what decided the answer (see below).

---

## How the video gets made

| Piece | How | Who |
|---|---|---|
| App footage | Playwright drives the live site with a scripted, eased cursor and records at 1920×1080. The hero take of Act 3 is the first uncached run. | Me |
| Motion graphics (the card stack, thread to wordmark, refusal table, results table, end card) | Small HTML pages in the app's own CSS tokens, animated, recorded with the same pipeline. | Me |
| Edit | ffmpeg: cuts to the timings above, crossfades, burned-in captions (judges often watch muted), and the "shown faster" caption wherever time is compressed. | Me |
| Voice-over | Your voice. Record each act's lines as separate takes on a phone in a quiet room, and I'll fit the cuts to them. | You |
| Music | Optional, royalty-free, your pick. The cold open works in near-silence. | You |

---

## Facts to keep straight on camera

**q0272 (cold open and Act 3)**
- RAG k=10 retrieved 10 passages and RAG k=20 retrieved 20, all from `mh:881a92b82b71` (Sporting News,
  7 Oct 2023). Both returned exactly `Insufficient information`.
- The Roar's article (12 Nov 2023) is titled "City old boy has final say for Chelsea in eight-goal
  thriller, supreme Salah leads Liverpool surge".
- In the committed eval Clew answered Yes in 14.0 s for $0.0059, with 3/3 claims verified. A logged
  uncached rerun on 15 Dec answered the same way in 14.3 s for $0.0074, with 10 planner steps and no
  drawn path. Answer wording varies between runs, so the VO doesn't quote it word for word.

**Planner steps don't stream on the live site.** The API returns them with the answer. During the
wait the screen shows "Waiting for the planner…". Don't show steps ticking in live.

**Refusals (Act 4)**
- 279 null questions: correctly refused, Clew 276 (98.9%), RAG k=20 276 (98.9%), RAG k=10 277 (99.3%).
- Answerable questions wrongly refused: Clew 13.3%, RAG k=20 27.5%, RAG k=10 39.0%.
- Refusal precision (share of refusals that were truly unanswerable): Clew 49.7%, RAG k=20 32.3%,
  RAG k=10 25.3%.

**Where the gain comes from**
- 2,259 of Clew's 2,380 answers drew no multi-hop path. Only 2 questions were won with a path of two
  or more hops where RAG k=20 failed, and neither reproduced cleanly when rerun. So don't say "the
  graph path beat RAG". Say Clew retrieves through the graph's structure: publisher, date, entity
  mentions and extracted facts.
- The RAG baseline did see title, publisher and date in every passage header. The difference is that
  it can't *retrieve by* them.
- Likely judge question: "Couldn't a vector store with metadata filters do the same?" Partly, for
  publisher and date. The entity mentions and the facts come from SelfGraph's extraction of the text,
  and that's what lets Clew ask for "every article that mentions FC Cincinnati" and cite the exact
  sentence. Say that plainly; don't overclaim.

**Overall:** strict accuracy 75.4% / 68.2% / 59.1%; official metric 76.3% / 68.3% / 59.6%. Cost $0.0042 /
$0.0010 / $0.0006 per question; p50 latency 10.2 s / 1.7 s / 1.6 s.

Clew isn't perfect, and the film doesn't claim it is: 59.5% on temporal questions, and a tie on
inference and null. Don't say "solves" or "always".
