// The plugin `vuejs-accessibility`, its rule about a field's label held to elements: it goes by the name whatever its
// case, and would take the kit's `<Select>`, whose props ask for its label, for a `<select>` without one.
import type { ESLint, Rule } from 'eslint';
import pluginAccessibility from 'eslint-plugin-vuejs-accessibility';

/** A rule about elements, which says nothing of a component */
const onlyOfElements = (rule: Rule.RuleModule): Rule.RuleModule => ({
  ...rule,
  create: (context) => {
    const report = (found: Rule.ReportDescriptor & { node?: { rawName?: string } }) => {
      if (!/^[A-Z]/.test(found.node?.rawName ?? '')) context.report(found);
    };
    return rule.create(Object.create(context, { report: { value: report } }));
  },
});

export const accessibility: ESLint.Plugin = {
  rules: {
    ...pluginAccessibility.rules,
    'form-control-has-label': onlyOfElements(pluginAccessibility.rules['form-control-has-label']),
  },
};
