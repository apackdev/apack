import { executeTemplate, createTemplateResolver } from '@apackdev/sdk/templates';
import { repository } from '#generated/repository.ts';

export class PromptService {
  findByLabel(label: string) {
    return repository.promptQueries.byLabel(label);
  }

  /**
   * Execute a template with prompt context for accessing other prompts
   * @param templateFn - The template function body
   * @param templateParams - Parameters to pass to the template
   */
  private executeTemplate(
    templateFn: string, 
    templateParams: Record<string, unknown>
  ): string {
    const resolver = createTemplateResolver(executeTemplate, (label: string) => this.findByLabel(label));
    return executeTemplate(templateFn, templateParams, resolver);
  }

  /**
   * Get and execute a prompt by label
   * @param label - The prompt label
   * @param templateParams - Parameters to pass to the template
   */
  usePrompt(
    label: string, 
    templateParams: Record<string, unknown>
  ) {
    const prompt = this.findByLabel(label);
    if (!prompt) {
      return undefined;
    }
    return this.executeTemplate(prompt.templateFn, templateParams);
  }
}

export const promptService = new PromptService();