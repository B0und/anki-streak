import { themes } from '../src/themes';
import { widgetLayout } from '../src/widgetLayout';
import { dailyGoals, studyPolicy } from '../src/studyPolicy';
import policy from '../crates/streak-core/policy.json';
import { widgetCatalog } from '../src/widgetCatalog';
import { agentPolicy, previewSample } from '../src/agentPolicy';

await Bun.write('desktop/build/catalog.json', JSON.stringify({
  ...widgetCatalog, agentPolicy, previewSample, policy, studyPolicy, characters: themes, widgetLayout, dailyGoals,
}));
