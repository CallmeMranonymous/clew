/**
 * SAMPLE DATA. Every entity, publisher, article and quote here is fictional.
 * Publishers use the reserved .example domain. No real outlet is quoted.
 *
 * Each fact's `quote` is one sentence of its article, and `phrase` is a
 * substring of that sentence; `assertWorld()` checks both at load.
 */
import type { EntityRef, Fact, SourceDoc } from "@/lib/types";

export const ENTITIES: (EntityRef & { aliases: string[]; summary: string })[] = [
  { id: "person:mira-kesselring", name: "Mira Kesselring", type: "person", aliases: ["Kesselring"], summary: "Chief executive of Corvane Holdings since June 2023." },
  { id: "person:tomas-adebayo-lind", name: "Tomas Adebayo-Lind", type: "person", aliases: ["Adebayo-Lind"], summary: "Former chief executive of Corvane Holdings." },
  { id: "person:ines-varga", name: "Ines Varga", type: "person", aliases: ["Varga"], summary: "Director at Petrel Analytics." },
  { id: "person:rafael-okonkwo-brandt", name: "Rafael Okonkwo-Brandt", type: "person", aliases: ["Okonkwo-Brandt"], summary: "Founder of Petrel Analytics." },
  { id: "person:hana-sorvik", name: "Hana Sorvik", type: "person", aliases: ["Sorvik"], summary: "Deputy chair of the Veldmark Port Authority." },
  { id: "organization:corvane-holdings", name: "Corvane Holdings", type: "organization", aliases: ["Corvane"], summary: "Freight group headquartered in Veldmark." },
  { id: "organization:halvard-logistics", name: "Halvard Logistics", type: "organization", aliases: ["Halvard"], summary: "Logistics operator; acquired by Corvane Holdings in January 2024." },
  { id: "organization:brightwater-maritime", name: "Brightwater Maritime", type: "organization", aliases: ["Brightwater"], summary: "Container shipping operator based in Calder Bay." },
  { id: "organization:petrel-analytics", name: "Petrel Analytics", type: "organization", aliases: ["Petrel"], summary: "Maker of the Petrel Tide vessel-tracking platform." },
  { id: "organization:veldmark-port-authority", name: "Veldmark Port Authority", type: "organization", aliases: ["VPA"], summary: "Port regulator for Veldmark and Calder Bay." },
  { id: "organization:osterlund-bank", name: "Osterlund Bank", type: "organization", aliases: ["Osterlund"], summary: "Bank with a shipping finance desk." },
  { id: "fund:lumen-ridge-capital", name: "Lumen Ridge Capital", type: "fund", aliases: ["Lumen Ridge"], summary: "Investor in Corvane Holdings." },
  { id: "fund:sable-point-partners", name: "Sable Point Partners", type: "fund", aliases: ["Sable Point"], summary: "Described as an existing backer of Corvane Holdings." },
  { id: "event:calder-bay-terminal-fire", name: "Calder Bay terminal fire", type: "event", aliases: [], summary: "February 2023 fire that halted loading at the Calder Bay container terminal." },
  { id: "location:calder-bay", name: "Calder Bay", type: "location", aliases: [], summary: "Container port." },
  { id: "location:veldmark", name: "Veldmark", type: "location", aliases: [], summary: "Port city." },
  { id: "product:petrel-tide", name: "Petrel Tide", type: "product", aliases: [], summary: "Vessel-tracking platform by Petrel Analytics." },
];

type Draft = Omit<SourceDoc, "body" | "facts" | "ingest_status"> & {
  sentences: string[];
  facts: (Omit<Fact, "source_id" | "quote" | "published_at" | "status" | "id"> & {
    id: string;
    s: number; // sentence index
    status?: Fact["status"];
  })[];
};

const DRAFTS: Draft[] = [
  {
    id: "src:nbr-2021-04-12-lumen-ridge-corvane",
    title: "Lumen Ridge leads new funding round in Corvane Holdings",
    publisher: "Northgate Business Review",
    published_at: "2021-04-12",
    url: "https://northgate-review.example/2021/04/lumen-ridge-corvane",
    sentences: [
      "Lumen Ridge Capital led a new funding round in Corvane Holdings, the Veldmark-based freight group.",
      "Corvane chief executive Tomas Adebayo-Lind said the capital would fund terminal expansion.",
      "Corvane Holdings is headquartered in Veldmark.",
    ],
    facts: [
      { id: "f:lumen-invested-corvane", s: 0, from: "fund:lumen-ridge-capital", rel: "INVESTED_IN", to: "organization:corvane-holdings", phrase: "led a new funding round in Corvane Holdings", valid_from: "2021-04-12" },
      { id: "f:tomas-ceo-corvane", s: 1, from: "person:tomas-adebayo-lind", rel: "CEO_OF", to: "organization:corvane-holdings", phrase: "Corvane chief executive Tomas Adebayo-Lind", valid_to: "2023-06-05", status: "retired", superseded_by: "f:mira-ceo-corvane" },
      { id: "f:corvane-located-veldmark", s: 2, from: "organization:corvane-holdings", rel: "LOCATED_IN", to: "location:veldmark", phrase: "headquartered in Veldmark" },
    ],
  },
  {
    id: "src:hw-2022-09-30-halvard-brightwater",
    title: "Halvard Logistics takes control of Brightwater Maritime",
    publisher: "Harbourline Wire",
    published_at: "2022-09-30",
    url: "https://harbourline.example/wire/2022-09-30-halvard-brightwater",
    sentences: [
      "Halvard Logistics has completed its purchase of a controlling stake in Brightwater Maritime.",
      "Brightwater operates four container vessels out of Calder Bay.",
      "Ines Varga, a director at Petrel Analytics, called the deal overdue consolidation.",
    ],
    facts: [
      { id: "f:halvard-owns-brightwater", s: 0, from: "organization:halvard-logistics", rel: "OWNS", to: "organization:brightwater-maritime", phrase: "completed its purchase of a controlling stake in Brightwater Maritime", valid_from: "2022-09-30" },
      { id: "f:brightwater-located-calder", s: 1, from: "organization:brightwater-maritime", rel: "LOCATED_IN", to: "location:calder-bay", phrase: "out of Calder Bay" },
      { id: "f:ines-board-petrel", s: 2, from: "person:ines-varga", rel: "BOARD_MEMBER_OF", to: "organization:petrel-analytics", phrase: "a director at Petrel Analytics" },
    ],
  },
  {
    id: "src:cbc-2023-02-21-terminal-fire",
    title: "Fire halts loading at Calder Bay terminal",
    publisher: "Calder Bay Courier",
    published_at: "2023-02-21",
    url: "https://calderbay-courier.example/news/terminal-fire",
    sentences: [
      "A fire at the Calder Bay container terminal halted loading for three days.",
      "Brightwater Maritime said two of its vessels were delayed.",
      "The Veldmark Port Authority opened an inquiry.",
    ],
    facts: [
      { id: "f:fire-located-calder", s: 0, from: "event:calder-bay-terminal-fire", rel: "LOCATED_IN", to: "location:calder-bay", phrase: "A fire at the Calder Bay container terminal", valid_from: "2023-02-21" },
      { id: "f:brightwater-affected-fire", s: 1, from: "organization:brightwater-maritime", rel: "AFFECTED_BY", to: "event:calder-bay-terminal-fire", phrase: "two of its vessels were delayed", valid_from: "2023-02-21" },
      { id: "f:vpa-investigated-fire", s: 2, from: "organization:veldmark-port-authority", rel: "INVESTIGATED", to: "event:calder-bay-terminal-fire", phrase: "opened an inquiry", valid_from: "2023-02-21" },
    ],
  },
  {
    id: "src:ml-2023-06-05-kesselring-ceo",
    title: "Corvane names Kesselring chief executive",
    publisher: "The Meridian Ledger",
    published_at: "2023-06-05",
    url: "https://meridian-ledger.example/business/corvane-kesselring",
    sentences: [
      "Corvane Holdings has appointed Mira Kesselring as chief executive, replacing Tomas Adebayo-Lind, who steps down after six years.",
      "Kesselring previously ran operations at Osterlund Bank's shipping finance desk.",
    ],
    facts: [
      { id: "f:mira-ceo-corvane", s: 0, from: "person:mira-kesselring", rel: "CEO_OF", to: "organization:corvane-holdings", phrase: "appointed Mira Kesselring as chief executive", valid_from: "2023-06-05" },
      { id: "f:mira-worked-osterlund", s: 1, from: "person:mira-kesselring", rel: "WORKS_AT", to: "organization:osterlund-bank", phrase: "previously ran operations at Osterlund Bank", valid_to: "2023-06-05", status: "retired" },
    ],
  },
  {
    id: "src:nbr-2023-11-02-petrel-halvard",
    title: "Petrel Analytics signs three-year tracking deal with Halvard",
    publisher: "Northgate Business Review",
    published_at: "2023-11-02",
    url: "https://northgate-review.example/2023/11/petrel-halvard",
    sentences: [
      "Petrel Analytics will supply its Petrel Tide vessel-tracking platform to Halvard Logistics under a three-year partnership.",
      "Rafael Okonkwo-Brandt, Petrel's founder, said the deal covers the Brightwater fleet.",
    ],
    facts: [
      { id: "f:petrel-partnered-halvard", s: 0, from: "organization:petrel-analytics", rel: "PARTNERED_WITH", to: "organization:halvard-logistics", phrase: "under a three-year partnership", valid_from: "2023-11-02" },
      { id: "f:petrel-develops-tide", s: 0, from: "organization:petrel-analytics", rel: "DEVELOPS", to: "product:petrel-tide", phrase: "its Petrel Tide vessel-tracking platform" },
      { id: "f:rafael-founded-petrel", s: 1, from: "person:rafael-okonkwo-brandt", rel: "FOUNDED", to: "organization:petrel-analytics", phrase: "Petrel's founder" },
    ],
  },
  {
    id: "src:hw-2024-01-18-corvane-halvard",
    title: "Corvane completes Halvard acquisition",
    publisher: "Harbourline Wire",
    published_at: "2024-01-18",
    url: "https://harbourline.example/wire/2024-01-18-corvane-halvard",
    sentences: [
      "Corvane Holdings completed its acquisition of Halvard Logistics on Thursday, bringing Brightwater Maritime's fleet under the same group.",
      "Sable Point Partners, an existing Corvane backer, did not comment.",
    ],
    facts: [
      { id: "f:corvane-acquired-halvard", s: 0, from: "organization:corvane-holdings", rel: "ACQUIRED", to: "organization:halvard-logistics", phrase: "completed its acquisition of Halvard Logistics", valid_from: "2024-01-18" },
      { id: "f:sable-invested-corvane", s: 1, from: "fund:sable-point-partners", rel: "INVESTED_IN", to: "organization:corvane-holdings", phrase: "an existing Corvane backer" },
    ],
  },
  {
    id: "src:ml-2024-03-14-fire-inquiry",
    title: "Port inquiry clears Brightwater over terminal fire",
    publisher: "The Meridian Ledger",
    published_at: "2024-03-14",
    url: "https://meridian-ledger.example/business/fire-inquiry",
    sentences: [
      "Hana Sorvik, who chairs the Veldmark Port Authority, said the inquiry into the Calder Bay fire found no safety breach by Brightwater Maritime.",
    ],
    facts: [
      { id: "f:hana-chair-vpa", s: 0, from: "person:hana-sorvik", rel: "CHAIR_OF", to: "organization:veldmark-port-authority", phrase: "who chairs the Veldmark Port Authority", status: "retired", valid_to: "2024-03-20", superseded_by: "f:hana-deputy-vpa" },
    ],
  },
  {
    id: "src:ml-2024-03-20-correction",
    title: "Correction: Veldmark Port Authority",
    publisher: "The Meridian Ledger",
    published_at: "2024-03-20",
    url: "https://meridian-ledger.example/corrections/2024-03-20",
    sentences: [
      "Hana Sorvik is deputy chair of the Veldmark Port Authority, not its chair as previously reported.",
    ],
    facts: [
      { id: "f:hana-deputy-vpa", s: 0, from: "person:hana-sorvik", rel: "DEPUTY_CHAIR_OF", to: "organization:veldmark-port-authority", phrase: "deputy chair of the Veldmark Port Authority" },
    ],
  },
];

export const SOURCES: SourceDoc[] = DRAFTS.map((d) => ({
  id: d.id,
  title: d.title,
  publisher: d.publisher,
  published_at: d.published_at,
  url: d.url,
  body: d.sentences.join(" "),
  ingest_status: "done",
  facts: d.facts.map(({ s, status, ...f }) => ({
    ...f,
    status: status ?? "active",
    source_id: d.id,
    quote: d.sentences[s],
    published_at: d.published_at,
  })),
}));

export const FACTS: Fact[] = SOURCES.flatMap((s) => s.facts);

export const factById = (id: string) => FACTS.find((f) => f.id === id);
export const entityById = (id: string) => ENTITIES.find((e) => e.id === id);
export const sourceById = (id: string) => SOURCES.find((s) => s.id === id);

/** Fails loudly if any sample quote or phrase is not grounded in its article. */
export function assertWorld() {
  for (const s of SOURCES) {
    for (const f of s.facts) {
      if (!s.body.includes(f.quote)) throw new Error(`quote not in source: ${f.id}`);
      if (f.phrase && !f.quote.includes(f.phrase)) throw new Error(`phrase not in quote: ${f.id}`);
      if (!entityById(f.from) || !entityById(f.to)) throw new Error(`unknown entity in ${f.id}`);
      if (f.superseded_by && !factById(f.superseded_by)) throw new Error(`bad superseded_by in ${f.id}`);
    }
  }
}
assertWorld();
