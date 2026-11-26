import { useEffect, useState } from 'react';
import type { MissionType } from '@ogamex/game-core';
import {
  Bookmark,
  Bot,
  Crosshair,
  Eye,
  NotebookPen,
  Plus,
  Search,
  Star,
  Trash2,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useGameStore } from '../store';
import { fmtNum } from './format';

interface NoteItem {
  id: number;
  title: string;
  body: string;
  priority: 'normal' | 'important' | 'urgent';
  updated_at: number;
}

interface BookmarkItem {
  id: number;
  label: string;
  galaxy: number;
  system: number;
  position: number;
  note: string;
  created_at: number;
}

interface SearchResults {
  players: {
    id: number;
    username: string;
    is_bot: number;
    bot_personality: string | null;
    score_total: number;
    galaxy: number;
    system: number;
    position: number;
    planet_name: string;
  }[];
  planets: {
    id: number;
    name: string;
    galaxy: number;
    system: number;
    position: number;
    username: string;
    is_bot: number;
    score_total: number;
  }[];
  alliances: {
    id: number;
    tag: string;
    name: string;
    member_count: number;
  }[];
}

export function UtilitiesView() {
  const { setFleetPrefill, setActiveTab, pushToast } = useGameStore();
  const [subTab, setSubTab] = useState<'search' | 'bookmarks' | 'notes'>('search');

  // Search state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);

  // Bookmarks state
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [bmLabel, setBmLabel] = useState('');
  const [bmCoords, setBmCoords] = useState({ galaxy: 1, system: 4, position: 6 });
  const [bmNote, setBmNote] = useState('');

  // Notes state
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [notePrio, setNotePrio] = useState<'normal' | 'important' | 'urgent'>('normal');

  async function loadBookmarks() {
    const list = await apiFetch<BookmarkItem[]>('/api/bookmarks');
    setBookmarks(list);
  }

  async function loadNotes() {
    const list = await apiFetch<NoteItem[]>('/api/notes');
    setNotes(list);
  }

  useEffect(() => {
    loadBookmarks().catch(() => {});
    loadNotes().catch(() => {});
  }, []);

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await apiFetch<SearchResults>(`/api/search?q=${encodeURIComponent(query.trim())}`);
    setResults(res);
  }

  function dispatchTo(galaxy: number, system: number, position: number, missionType: MissionType) {
    setFleetPrefill({ target: { galaxy, system, position }, missionType });
    setActiveTab('fleet');
  }

  async function quickBookmark(label: string, galaxy: number, system: number, position: number) {
    await apiFetch('/api/bookmarks', {
      method: 'POST',
      body: { label, galaxy, system, position, note: '' },
    });
    pushToast(`Bookmarked ${label} [${galaxy}:${system}:${position}]`, 'success');
    loadBookmarks();
  }

  async function addBookmark(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/bookmarks', {
      method: 'POST',
      body: { label: bmLabel, ...bmCoords, note: bmNote },
    });
    setBmLabel('');
    setBmNote('');
    pushToast('Target bookmark saved.', 'success');
    loadBookmarks();
  }

  async function deleteBookmark(id: number) {
    await apiFetch(`/api/bookmarks/${id}`, { method: 'DELETE' });
    setBookmarks((b) => b.filter((x) => x.id !== id));
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    await apiFetch('/api/notes', {
      method: 'POST',
      body: { title: noteTitle, body: noteBody, priority: notePrio },
    });
    setNoteTitle('');
    setNoteBody('');
    pushToast('Note saved.', 'success');
    loadNotes();
  }

  async function deleteNote(id: number) {
    await apiFetch(`/api/notes/${id}`, { method: 'DELETE' });
    setNotes((n) => n.filter((x) => x.id !== id));
  }

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['search', 'Universe Search', Search],
            ['bookmarks', `Target Bookmarks (${bookmarks.length})`, Bookmark],
            ['notes', `Commander Notes (${notes.length})`, NotebookPen],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              subTab === id
                ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/50'
                : 'bg-slate-900/80 text-slate-400 hover:text-white'
            }`}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {/* UNIVERSE SEARCH */}
      {subTab === 'search' && (
        <div className="space-y-4">
          <form
            onSubmit={runSearch}
            className="flex gap-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-4"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search commanders, AI empires, planets, or alliance tags..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pr-3 pl-9 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-cyan-600 px-5 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
            >
              Scan Universe
            </button>
          </form>

          {results && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
                <h3 className="mb-3 font-semibold text-cyan-300">
                  Planets &amp; Colonies ({results.planets.length})
                </h3>
                {results.planets.length === 0 ? (
                  <div className="text-slate-500">No matching planets found.</div>
                ) : (
                  <div className="space-y-2">
                    {results.planets.map((p) => (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/70 px-3 py-2"
                      >
                        <div>
                          <div className="font-semibold text-white">
                            {p.name}{' '}
                            <span className="font-mono text-cyan-300">
                              [{p.galaxy}:{p.system}:{p.position}]
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span>{p.username}</span>
                            {p.is_bot === 1 && <Bot className="h-3 w-3 text-amber-300" />}
                            <span>({fmtNum(p.score_total)} pts)</span>
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => dispatchTo(p.galaxy, p.system, p.position, 'espionage')}
                            className="rounded-lg bg-cyan-500/15 px-2 py-1 text-[11px] text-cyan-300 hover:bg-cyan-500/25"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => dispatchTo(p.galaxy, p.system, p.position, 'attack')}
                            className="rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/25"
                          >
                            <Crosshair className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              quickBookmark(`${p.username} (${p.name})`, p.galaxy, p.system, p.position)
                            }
                            className="rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-500/25"
                            title="Save Bookmark"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
                  <h3 className="mb-3 font-semibold text-indigo-300">
                    Alliances ({results.alliances.length})
                  </h3>
                  {results.alliances.length === 0 ? (
                    <div className="text-slate-500">No matching alliances found.</div>
                  ) : (
                    <div className="space-y-2">
                      {results.alliances.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2"
                        >
                          <span>
                            <strong className="font-mono text-cyan-300">[{a.tag}]</strong> {a.name}
                          </span>
                          <span className="text-slate-400">{a.member_count} members</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TARGET BOOKMARKS */}
      {subTab === 'bookmarks' && (
        <div className="space-y-4">
          <form
            onSubmit={addBookmark}
            className="grid gap-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-xs sm:grid-cols-7"
          >
            <input
              value={bmLabel}
              onChange={(e) => setBmLabel(e.target.value)}
              placeholder="Label (e.g. Rich AI Farm)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white sm:col-span-2"
            />
            {(['galaxy', 'system', 'position'] as const).map((k) => (
              <input
                key={k}
                type="number"
                min={1}
                value={bmCoords[k]}
                onChange={(e) =>
                  setBmCoords({ ...bmCoords, [k]: Math.max(1, Number(e.target.value) || 1) })
                }
                placeholder={k}
                className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-white"
              />
            ))}
            <input
              value={bmNote}
              onChange={(e) => setBmNote(e.target.value)}
              placeholder="Note (optional)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-amber-500 px-3 py-2 font-semibold text-slate-950 hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" /> Save
            </button>
          </form>

          <div className="grid gap-3 sm:grid-cols-2">
            {bookmarks.length === 0 ? (
              <div className="col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-xs text-slate-500">
                No target bookmarks saved yet. Star any planet in Galaxy View or Universe Search!
              </div>
            ) : (
              bookmarks.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">
                      {b.label}{' '}
                      <span className="font-mono text-cyan-300">
                        [{b.galaxy}:{b.system}:{b.position}]
                      </span>
                    </div>
                    {b.note && <div className="mt-1 text-[11px] text-slate-400">{b.note}</div>}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => dispatchTo(b.galaxy, b.system, b.position, 'espionage')}
                      className="rounded-lg bg-cyan-500/15 p-1.5 text-cyan-300 hover:bg-cyan-500/25"
                      title="Spy"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => dispatchTo(b.galaxy, b.system, b.position, 'attack')}
                      className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                      title="Attack"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => dispatchTo(b.galaxy, b.system, b.position, 'transport')}
                      className="rounded-lg bg-emerald-500/15 p-1.5 text-emerald-300 hover:bg-emerald-500/25"
                      title="Transport"
                    >
                      <Truck className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteBookmark(b.id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* COMMANDER NOTES */}
      {subTab === 'notes' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form
            onSubmit={addNote}
            className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-xs"
          >
            <h3 className="font-semibold text-white">New Strategy Note</h3>
            <input
              required
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Note title..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            />
            <select
              value={notePrio}
              onChange={(e) => setNotePrio(e.target.value as 'normal' | 'important' | 'urgent')}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              <option value="normal">Priority: Normal</option>
              <option value="important">Priority: Important</option>
              <option value="urgent">Priority: Urgent</option>
            </select>
            <textarea
              rows={5}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Write raid timings, fleet-save reminders, or colony plans..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-cyan-600 py-2 font-semibold text-white hover:bg-cyan-500"
            >
              Save Note
            </button>
          </form>

          <div className="space-y-3 lg:col-span-2">
            {notes.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-xs text-slate-500">
                No notes yet. Create one to track targets or upgrade goals.
              </div>
            ) : (
              notes.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-2xl border p-4 text-xs ${
                    n.priority === 'urgent'
                      ? 'border-rose-500/40 bg-rose-950/20'
                      : n.priority === 'important'
                        ? 'border-amber-500/40 bg-amber-950/15'
                        : 'border-slate-800 bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          n.priority === 'urgent'
                            ? 'bg-rose-500/20 text-rose-300'
                            : n.priority === 'important'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {n.priority}
                      </span>
                      <strong className="text-sm text-white">{n.title}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteNote(n.id)}
                      className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {n.body && (
                    <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-300">
                      {n.body}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
