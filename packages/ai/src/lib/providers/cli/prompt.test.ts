import { cliPromptText } from './prompt.js';

describe('cliPromptText', () => {
  it('joins system, prompt and schema in that order', () => {
    const text = cliPromptText({
      system: ' SYSTEM ',
      prompt: 'PROMPT <page_data nonce="abc123">{}</page_data>',
      jsonSchema: { type: 'object', required: ['verdict'] },
    });
    const [system, prompt, schema] = text.split('\n\n');
    expect(system).toBe('SYSTEM');
    expect(prompt).toBe('PROMPT <page_data nonce="abc123">{}</page_data>');
    expect(schema).toMatch(/^Answer with exactly one JSON object/);
    expect(text).toContain('{"type":"object","required":["verdict"]}');
  });

  it('leaves out the answer format when there is no schema', () => {
    expect(cliPromptText({ system: 'S', prompt: 'P' })).toBe('S\n\nP');
  });
});
