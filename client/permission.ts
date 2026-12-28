// What to send back for a permission request or a question, in the shape Paseo's own cards use.

export type Question = {
  header: string;
  question: string;
  options: { label: string; description?: string }[];
  multiSelect?: boolean;
};

export type Choice = { picked: number[]; other: string };

export function questionsOf(input: unknown): Question[] {
  const list = (input as { questions?: unknown } | undefined)?.questions;
  return Array.isArray(list)
    ? list.filter((q) => q && typeof q.question === "string").map((q) => ({ ...q, options: q.options ?? [] }))
    : [];
}

/** Answers keyed by header and by question. Own text wins over a single pick. */
export function answersOf(questions: Question[], choices: (Choice | undefined)[]): Record<string, string> {
  const answers: Record<string, string> = {};
  questions.forEach((q, i) => {
    const picked = (choices[i]?.picked ?? []).map((n) => q.options[n]?.label).filter(Boolean) as string[];
    const other = choices[i]?.other.trim() ?? "";
    const value = other ? (q.multiSelect ? [...picked, other] : [other]) : picked;
    if (!value.length) return;
    answers[q.header] = value.join(", ");
    answers[q.question] = value.join(", ");
  });
  return answers;
}

export const allAnswered = (questions: Question[], choices: (Choice | undefined)[]) =>
  questions.every((q) => answersOf(questions, choices)[q.question] !== undefined);

/** What a request is about, for the person deciding. */
export function subjectOf(request: { detail?: any; input?: any; description?: string }): string {
  const detail = request.detail ?? {};
  const input = request.input ?? {};
  return (
    [detail.command, detail.filePath, input.command, input.file_path, input.plan, request.description].find(
      (text) => typeof text === "string" && text,
    ) ?? (Object.keys(input).length ? JSON.stringify(input, null, 2) : "")
  );
}
