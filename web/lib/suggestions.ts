import { SAMPLE_QUESTIONS } from "@/mocks";

/**
 * Questions offered on the Ask page, per workspace.
 * multihoprag: questions from the MultiHop-RAG test split (inference, temporal, comparison) that Clew
 * answered correctly in the committed eval run (api/eval/results/test) and in 3 of 3 further runs
 * with the model cache off. They are the benchmark's own wording, not ours. Live answers can still
 * vary between runs; Clew refuses rather than guesses when its verifier is not satisfied.
 */
const BY_WORKSPACE: Record<string, string[]> = {
  multihoprag: [
    "Who is the Silicon Valley prodigy mentioned in a Fortune article who has also been the subject of speculation in a TechCrunch piece regarding his truthfulness with the board?",
    "What company, recently covered by TechCrunch for both its financial performance in the third quarter and its criticized safety measures, is known for its ride-sharing services?",
    "Did the Sporting News report on FC Cincinnati's achievement before The Roar | Sports Writers Blog mentioned Aston Villa's victory over Fulham?",
    "Did the Sporting News article report a higher batting average for Jung Hoo Lee in 2022 than Yardbarker reported for Juan Soto in the year referenced?",
  ],
};

export function suggestedQuestions(workspace: string | undefined, mocks: boolean): { label: string; questions: string[] } {
  if (!mocks && workspace && BY_WORKSPACE[workspace]) return { label: "Try · MultiHop-RAG test questions", questions: BY_WORKSPACE[workspace] };
  return { label: mocks ? "Sample questions · fictional data" : "Try · fictional sample data", questions: SAMPLE_QUESTIONS };
}
