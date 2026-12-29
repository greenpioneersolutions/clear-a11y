import { render } from 'preact';
import { detachAllForPrint } from '../components/Mount.js';
import type { ReportAppData } from '../types.js';
import { App } from './App.js';

/**
 * Entry point of REPORT_APP_JS. Moves the server-rendered report into a hidden store, then
 * renders the app, which borrows nodes from the store. If anything fails before the app is up,
 * the plain report is put back exactly as it was.
 */
function start(): void {
  const dataEl = document.getElementById('ca-report-data');
  const wrap = document.querySelector('#main > .wrap');
  if (!dataEl || !wrap) return;
  const data = JSON.parse(dataEl.textContent ?? '') as ReportAppData;
  if (data.v !== 1) return;

  const store = document.createElement('div');
  store.className = 'ca-store';
  store.hidden = true;
  const host = document.createElement('div');
  host.className = 'ca-host';
  while (wrap.firstChild) store.appendChild(wrap.firstChild);
  wrap.append(host, store);

  const section = (id: string) => store.querySelector(`#${id}`) ?? undefined;
  const articles = new Map<number, Element>();
  store.querySelectorAll('article.finding').forEach((article) => {
    articles.set(Number(article.id.slice('finding-'.length)), article);
  });

  try {
    document.documentElement.classList.add('ca-js');
    render(
      <App
        data={data}
        sections={{
          summary: section('summary'),
          pages: section('pages'),
          review: section('review-queue'),
          sinceLast: section('since-last'),
          flows: section('flows'),
        }}
        articles={articles}
      />,
      host,
    );
  } catch (error) {
    try {
      render(null, host);
    } catch {
      // Unmounting a half-rendered app can fail too; the restore below must still run.
    }
    // If unmounting failed, borrowed nodes may still sit in the host; send them home first.
    detachAllForPrint();
    host.remove();
    while (store.firstChild) wrap.appendChild(store.firstChild);
    store.remove();
    document.documentElement.classList.remove('ca-js');
    throw error;
  }
}

try {
  start();
} catch (error) {
  console.error('Clear A11Y: the report app failed, so the plain report is shown.', error);
}
