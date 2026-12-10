const NEXT_TAG = /<next>([\s\S]*?)<\/next>/g;

export function splitNextSteps(text: string): { body: string; steps: string[] } {
  const steps = [...text.matchAll(NEXT_TAG)].map((match) => match[1]!.trim()).filter(Boolean);
  const body = text.replace(NEXT_TAG, "").replace(/<next>[\s\S]*$|<(?:n(?:e(?:x(?:t)?)?)?)?$/, "").trimEnd();
  return { body, steps };
}

export function NextSteps({ steps, onPick }: { steps: readonly string[]; onPick: (request: string) => void }) {
  if (!steps.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {steps.map((step) => (
        <button
          key={step}
          type="button"
          data-next-step
          onClick={() => onPick(step)}
          className="border-line text-ink-2 hover:bg-panel-2 hover:text-ink max-w-full rounded-lg border px-2.5 py-1.5 text-left text-[12.5px] leading-snug transition-colors"
        >
          {step}
        </button>
      ))}
    </div>
  );
}
