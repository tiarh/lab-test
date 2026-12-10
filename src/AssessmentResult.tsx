import type { LabState } from './engine';
import { revealDiagnosis } from './engine/assessment';

type Props = {
  result: { passed: boolean; detail: string };
  state: LabState;
  unnecessaryChanges: readonly string[];
};

export function AssessmentResult({ result, state, unnecessaryChanges }: Props) {
  return (
    <section className="assessment-result" aria-labelledby="assessment-discussion">
      <p className={result.passed ? 'assessment passed' : 'assessment failed'} role="status">{result.detail}</p>
      <h3 id="assessment-discussion">Pembahasan</h3>
      <p>{revealDiagnosis(state)}</p>
      {unnecessaryChanges.length > 0 && (
        <>
          <h3>Perubahan tidak diperlukan</h3>
          <ul>{unnecessaryChanges.map((label, index) => <li key={index}>{label}</li>)}</ul>
        </>
      )}
    </section>
  );
}
