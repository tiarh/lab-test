import { revealDiagnosis, type LabState } from './engine';

type Props = {
  result: { passed: boolean; detail: string };
  state: LabState;
};

export function AssessmentResult({ result, state }: Props) {
  return (
    <section className="assessment-result" aria-labelledby="assessment-discussion">
      <p className={result.passed ? 'assessment passed' : 'assessment failed'} role="status">{result.detail}</p>
      <h3 id="assessment-discussion">Pembahasan</h3>
      <p>{revealDiagnosis(state)}</p>
    </section>
  );
}
