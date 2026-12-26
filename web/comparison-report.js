const rules = {
  mae: ['Mean absolute error', 'lower', 'Average absolute difference between predicted and actual values, in target units.'],
  mse: ['Mean squared error', 'lower', 'Average squared prediction error. Large errors receive more weight.'],
  rmse: ['Root mean squared error', 'lower', 'Square root of mean squared error, in target units.'],
  r2: ['R-squared', 'higher', 'Measures explained variation relative to a mean prediction baseline. It can be negative.'],
  accuracy: ['Accuracy', 'higher', 'Fraction of predictions that are correct.'],
  precision: ['Precision', 'higher', 'Fraction of predicted positives that are actually positive.'],
  recall: ['Recall', 'higher', 'Fraction of actual positives found by the model.'],
  f1: ['F1 score', 'higher', 'Harmonic mean of precision and recall.']
};
const normalize = s => String(s || '').trim().toLowerCase().replace(/²/g,'2').replace(/[^a-z0-9]/g,'');
const sameText = values => values.every(v => String(v || '').trim().toLowerCase() === String(values[0] || '').trim().toLowerCase());
const number = n => Number(n.toPrecision(7)).toString();

export function buildComparisonReport(runs) {
  const sameDataset = sameText(runs.map(r => r.dataset));
  const sameEvaluation = runs.every(r => String(r.evaluation || '').trim()) && sameText(runs.map(r => r.evaluation));
  const comparable = sameDataset && sameEvaluation;
  const profiles = runs.map((r,i) => ({
    label: 'Run ' + String.fromCharCode(65+i), name:r.name, model:r.model, dataset:r.dataset,
    features:r.features?.length ? r.features.join(', ') : 'Not recorded',
    evaluation:r.evaluation || 'Not recorded',
    parameters:Object.keys(r.parameters || {}).length ? JSON.stringify(r.parameters) : 'Not recorded',
    notes:r.notes || 'Not recorded'
  }));
  const keys = [...new Set(runs.flatMap(r => Object.keys(r.metrics || {}).map(normalize)))];
  const metrics = keys.map(key => {
    const rule = rules[key];
    const values = runs.map(r => {
      const entry = Object.entries(r.metrics || {}).find(([k,v]) => normalize(k) === key && typeof v === 'number' && Number.isFinite(v));
      return entry ? entry[1] : null;
    });
    let observation = 'A shared numeric value is not recorded for every run.';
    if (values.every(v => v !== null)) {
      const gap = values[1] - values[0];
      observation = 'Run B minus Run A: ' + (gap > 0 ? '+' : '') + number(gap) + '.';
      if (!rule) observation += ' Metric direction is unknown.';
      else if (!comparable) {
        if (runs.length === 2 && gap !== 0) {
          const preferred = (rule[1] === 'lower' ? gap < 0 : gap > 0) ? 'Run B' : 'Run A';
          observation += ' ' + preferred + ' has the preferred numeric value if the test conditions and metric definitions match.';
        }
        observation += ' A better run cannot be established from these records.';
      }
      else {
        const best = rule[1] === 'lower' ? Math.min(...values) : Math.max(...values);
        const winners = values.flatMap((v,i) => v === best ? [profiles[i].label] : []);
        observation += winners.length === values.length ? ' All recorded values are tied.' :
          ' Best recorded value: ' + winners.join(', ') + ' (' + number(best) + '). Verify the shared test split.';
      }
    }
    return {key:key.toUpperCase(), name:rule?.[0] || key.toUpperCase(), direction:rule?.[1] || 'unknown',
      meaning:rule?.[2] || 'Metric definition was not recorded.', values, observation};
  });
  const observations = [];
  const models = [...new Set(runs.map(r => r.model))];
  observations.push(models.length === 1 ? 'All runs use the same named model (' + models[0] + '). Differences may come from inputs, settings or evaluation.' :
    'The recorded model names differ: ' + models.join(', ') + '.');
  if (runs.every(r => r.features?.length)) {
    const featureSets = runs.map(r => [...r.features].map(f => f.toLowerCase()).sort().join('|'));
    observations.push(sameText(featureSets) ? 'The recorded input features are the same.' : 'The recorded input features differ. This is a comparison of full experiment setups, so a change cannot be attributed to the model alone.');
    if (runs.length === 2) {
      const difference = (a,b) => a.filter(f => !b.some(g => g.toLowerCase() === f.toLowerCase()));
      const added = difference(runs[1].features,runs[0].features);
      const removed = difference(runs[0].features,runs[1].features);
      if (added.length) observations.push('Run B adds these inputs relative to Run A: ' + added.join(', ') + '.');
      if (removed.length) observations.push('Run B omits these inputs from Run A: ' + removed.join(', ') + '.');
    }
  } else observations.push('Input features are missing for one or more runs.');
  observations.push(comparable ? 'Dataset names and evaluation descriptions match. Confirm that the actual test rows, target and metric definitions are identical.' :
    'Dataset names or evaluation descriptions differ or are missing. Numeric differences are descriptive and do not establish which model generalizes better.');
  const limitations = [
    'Only recorded results are analyzed. This report does not train models, verify datasets or independently reproduce scores.',
    'Matching dataset names and evaluation descriptions do not prove identical test rows, preprocessing, target units or metric definitions.',
    ...(runs.some(r => !r.evaluation) ? ['At least one evaluation setup is missing. Record the test split and random seed.'] : []),
    ...(runs.some(r => !r.features?.length) ? ['At least one run has no recorded input features.'] : []),
    ...(!metrics.length ? ['No numeric metrics were recorded.'] : [])
  ];
  const nextSteps = [
    'Evaluate each run on the same held-out test rows with the same target, units and metric definitions.',
    'Record the dataset version, split, random seed, input features and model parameters.',
    'Change one factor at a time when testing why performance differs. Repeat the evaluation where practical.'
  ];
  return {version:1, profiles, metrics, observations, limitations, nextSteps, comparable};
}
