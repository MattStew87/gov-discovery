import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, writeFileSync } from 'node:fs';
import { Button } from './button';

const paths = {
  mark: 'M3 7 12 2l9 5-9 5z M3 12l9 5 9-5 M3 17l9 5 9-5',
  discover: 'M3 5h18v14H3z M3 13h5l2 3h4l2-3h5',
  forecasts: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h3 M8 17h6',
  closed: 'M21 12A9 9 0 1 1 3 12a9 9 0 0 1 18 0 M12 6v6l4 2',
  companies: 'M3 21V4h11v17M14 9h7v12H2M7 8h3M7 12h3M7 16h3M17 13h1M17 17h1',
  saved: 'M6 3h12v18l-6-4-6 4z',
  passed: 'M3 5h18v4H3zM5 9v11h14V9m-9 4h4',
  settings: 'M3 6h6m4 0h8M3 12h10m4 0h4M3 18h4m4 0h10M9 4v4m4 2v4m-6 2v4',
  search: 'M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
};
function Icon({ name }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
function Shell() {
  return (
    <>
      <aside className="fixed inset-y-0 left-0 flex w-56 flex-col border-r border-zinc-800 bg-zinc-950">
        <a
          href="#discover"
          data-view="discover"
          className="flex h-12 items-center gap-2 border-b border-zinc-800 px-4 text-sm font-semibold tracking-tight"
        >
          <Icon name="mark" />
          Gov Discovery
        </a>
        <Button
          variant="ghost"
          data-action="settings"
          className="workspace-name mx-2 mt-3 mb-4 h-auto justify-start py-2 text-left"
          aria-label="Edit company profile"
        >
          <span
            id="initials"
            className="grid size-8 shrink-0 place-items-center rounded-md border border-zinc-800 bg-zinc-900 text-xs font-medium"
          />
          <span className="min-w-0">
            <span className="block truncate text-xs font-medium" id="organization" />
            <span id="team" className="block font-mono text-[11px] text-zinc-500 tabular-nums" />
          </span>
        </Button>
        <nav className="grid gap-1 px-2" aria-label="Workspace">
          <div className="micro mb-1 px-2">Workspace</div>
          {['discover', 'companies', 'saved', 'passed', 'forecasts', 'closed'].map((name) => (
            <Button
              key={name}
              hidden={['forecasts', 'closed'].includes(name)}
              variant="ghost"
              className="justify-start text-sm"
              data-view={name}
            >
              <Icon name={name} />
              {name[0].toUpperCase() + name.slice(1)}
              <span
                className="counter ml-auto font-mono text-xs text-zinc-500 tabular-nums"
                id={'total-' + name}
              />
            </Button>
          ))}
        </nav>
        <div className="sidebar-bottom mt-auto grid gap-2 p-2">
          <div id="mode" className="px-2 text-xs text-zinc-400" />
          <Button variant="ghost" id="settings-open" data-action="settings" className="justify-start text-sm">
            <Icon name="settings" />
            Settings
          </Button>
        </div>
      </aside>
      <header className="sticky top-0 z-10 flex h-12 items-center gap-3 border-b border-zinc-800 bg-zinc-950 px-4">
        <span className="setup-brand hidden items-center gap-2 font-semibold tracking-tight">
          <Icon name="mark" />
          Gov Discovery
        </span>
        <span className="crumb text-xs text-zinc-500">Workspace</span>
        <span className="crumb text-zinc-700">/</span>
        <h1 id="view-title" tabIndex="-1" className="text-base font-semibold tracking-tight">
          Discover
        </h1>
        <select id="mobile-view" aria-label="Workspace view" />
        <Button aria-label="Search workspace" id="find" variant="outline" className="ml-auto">
          <Icon name="search" />
          <span>Search</span> <kbd className="font-mono text-[11px] text-zinc-500">Ctrl K</kbd>
        </Button>
        <Button id="mode-action" data-action="sync-open" variant="outline">
          <span className="source-dot" aria-hidden="true" />
          <span>Sources</span>
          <span className="source-label" aria-hidden="true" hidden />
        </Button>
        <Button
          id="mobile-settings"
          aria-label="Settings"
          data-action="settings"
          variant="outline"
          size="icon"
        >
          <Icon name="settings" />
        </Button>
      </header>
    </>
  );
}
const html = readFileSync('public/index.html', 'utf8');
writeFileSync('.work/index.html', html.replace('<!--shell-->', renderToStaticMarkup(<Shell />)));
