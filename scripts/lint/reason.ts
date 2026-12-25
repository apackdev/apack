// The lint rule `apack/reason`: where a rule of ours is switched off, the comment says why, after `--`.
import type { Rule } from 'eslint';

export const reason: Rule.RuleModule = {
  meta: { type: 'problem', schema: [], messages: { none: 'Say why this code may: `-- <reason>` at the end of the comment' } },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        const switchedOff = /^\s*(?:ox|es)lint-disable\S*\s[^\n]*\bapack\//.test(comment.value);
        if (switchedOff && !/\s--\s+\S/.test(comment.value)) context.report({ loc: comment.loc!, messageId: 'none' });
      }
    },
  }),
};
