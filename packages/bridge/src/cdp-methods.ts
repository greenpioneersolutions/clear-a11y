// Browser-safe: no imports. The bridge's relay and the extension's debugger relay both use this list.

/**
 * The only CDP commands the relay forwards to the user's tab (and to its frames and workers), from
 * Playwright and the engines that run in place (ADR 0027). Everything else is refused, first by the
 * bridge's relay and again by the extension. Recorded from Local scans with Playwright 1.61
 * (`connectOverCDP`) running the static, voice and AI engines; when a Playwright upgrade sends a new
 * method, Local scans fail with "Not available through the Clear A11Y extension relay: <method>" and
 * the method is reviewed before it is added here.
 */
export const RELAY_CDP_METHODS: ReadonlySet<string> = new Set([
  // Playwright attaching to the page, its frames and its workers.
  'Page.enable',
  'Page.getFrameTree',
  'Page.setLifecycleEventsEnabled',
  'Page.createIsolatedWorld',
  'Page.addScriptToEvaluateOnNewDocument',
  'Page.setFontFamilies',
  'Runtime.enable',
  'Runtime.runIfWaitingForDebugger',
  'Network.enable',
  'Log.enable',
  'Emulation.setFocusEmulationEnabled',
  'Emulation.setEmulatedMedia',
  'Target.setAutoAttach',
  // Detaching a frame or worker session only reduces access.
  'Target.detachFromTarget',
  // Reading the page: page.evaluate, locators and element handles.
  'Runtime.evaluate',
  'Runtime.callFunctionOn',
  'Runtime.releaseObject',
  'DOM.describeNode',
  'DOM.resolveNode',
  'DOM.getBoxModel',
  // The voice engine's own CDP session (context.newCDPSession): the accessibility tree, and which
  // elements have click listeners. DOM.enable and DOM.getDocument only start DOM tracking for it.
  'DOM.enable',
  'DOM.getDocument',
  'Accessibility.getFullAXTree',
  'DOMDebugger.getEventListeners',
  'Runtime.getProperties',
  'Runtime.releaseObjectGroup',
  // Element screenshots, which only the AI judges take on the live tab (only with a provider configured).
  'DOM.scrollIntoViewIfNeeded',
  'Page.getLayoutMetrics',
  'Page.captureScreenshot',
]);
