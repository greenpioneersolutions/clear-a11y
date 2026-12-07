/**
 * The subset of `chrome.scripting` the service worker uses, so Solo and the overlay can be tested with
 * a fake. index.ts adapts the real API to it.
 */
export interface ScriptInjectionLike {
  target: { tabId: number };
  world?: 'ISOLATED' | 'MAIN';
  files?: string[];
  /**
   * Serialized by Chrome and run in the page: it must not use imports or closures. `never[]` lets any
   * function signature through; `args` carries its JSON-serializable arguments.
   */
  func?: (...args: never[]) => unknown;
  args?: unknown[];
}

export interface ScriptingLike {
  executeScript(injection: ScriptInjectionLike): Promise<Array<{ result?: unknown }>>;
}
