import { SAMPLE_QUESTIONS } from "@/mocks";

/**
 * Questions offered on the Ask page, per workspace.
 * multihoprag: questions from the MultiHop-RAG test split (one per type) that Clew answers
 * correctly in the committed eval run (api/eval/results/test). They are the benchmark's own
 * wording, not ours.
 */
const BY_WORKSPACE: Record<string, string[]> = {
  multihoprag: [
    "What organization, founded in late 2015 and reported on by 'The Age', is also the subject of a 'TechCrunch' article discussing the launch of GPT-4 with vision and the GPT-4 Turbo API?",
    "Who is the Silicon Valley prodigy mentioned in a Fortune article who has also been the subject of speculation in a TechCrunch piece regarding his truthfulness with the board?",
    "Did TechCrunch report on Flipboard's integration of the ActivityPub protocol before The Verge discussed the structure of the ActivityPub protocol in social media contexts?",
    "Did the Sporting News article report a higher batting average for Jung Hoo Lee in 2022 than Yardbarker reported for Juan Soto in the year referenced?",
  ],
};

export function suggestedQuestions(workspace: string | undefined, mocks: boolean): { label: string; questions: string[] } {
  if (!mocks && workspace && BY_WORKSPACE[workspace]) return { label: "Try · MultiHop-RAG test questions", questions: BY_WORKSPACE[workspace] };
  return { label: mocks ? "Sample questions · fictional data" : "Try · fictional sample data", questions: SAMPLE_QUESTIONS };
}
