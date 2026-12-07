import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { Note } from "../data/mockNotes";
import { apiFetch, clearToken, getToken } from "../api/client";
import "./VaultPage.css";

type PreviewKind = "image" | "pdf" | "text" | "other";

type FilePreview = {
  kind: PreviewKind;
  url: string | null;
  text: string | null;
  contentType: string;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function getPreviewKind(fileName: string, contentType: string): PreviewKind {
  const lower = fileName.toLowerCase();
  if (
    contentType.startsWith("image/") ||
    /\.(png|jpe?g|gif|webp)$/.test(lower)
  ) {
    return "image";
  }
  if (contentType.includes("pdf") || lower.endsWith(".pdf")) {
    return "pdf";
  }
  if (
    contentType.startsWith("text/") ||
    lower.endsWith(".txt") ||
    contentType.includes("json")
  ) {
    return "text";
  }
  return "other";
}

async function fetchAttachmentBlob(noteId: string): Promise<{
  blob: Blob;
  contentType: string;
}> {
  const token = getToken();
  const res = await fetch(
    `${import.meta.env.VITE_API_URL}/notes/${noteId}/attachment`,
    {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    },
  );

  if (!res.ok) {
    throw new Error("Could not load file");
  }

  const contentType = res.headers.get("content-type") ?? "application/octet-stream";
  const blob = await res.blob();
  return { blob, contentType };
}

export function VaultPage() {
  const navigate = useNavigate();
  const searchRef = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "files" | "text">("all");
  const [toast, setToast] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const selected = notes.find((note) => note.id === selectedId) ?? null;

  const visibleNotes = useMemo(() => {
    const query = search.trim().toLowerCase();

    return notes.filter((note) => {
      if (filter === "files" && !note.file_name) return false;
      if (filter === "text" && note.file_name) return false;

      if (!query) return true;

      const inText = (note.text ?? "").toLowerCase().includes(query);
      const inFile = (note.file_name ?? "").toLowerCase().includes(query);
      return inText || inFile;
    });
  }, [filter, notes, search]);

  useEffect(() => {
    if (!getToken()) {
      navigate("/");
      return;
    }

    async function loadNotes() {
      try {
        setLoading(true);
        const data = await apiFetch<Note[]>("/allNotes");
        setNotes(data);
        setSelectedId(data[0]?.id ?? null);
      } catch {
        clearToken();
        navigate("/");
      } finally {
        setLoading(false);
      }
    }

    void loadNotes();
  }, [navigate]);

  useEffect(() => {
    if (!selectedId || !visibleNotes.some((note) => note.id === selectedId)) {
      setSelectedId(visibleNotes[0]?.id ?? null);
    }
  }, [selectedId, visibleNotes]);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      const isFind =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (isFind) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (event.key === "Escape" && search) {
        setSearch("");
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    async function loadPreview() {
      setPreview(null);
      setPreviewError(null);

      if (!selected?.id || !selected.file_name) {
        setPreviewLoading(false);
        return;
      }

      try {
        setPreviewLoading(true);
        const { blob, contentType } = await fetchAttachmentBlob(selected.id);
        if (cancelled) return;

        const kind = getPreviewKind(selected.file_name, contentType);

        if (kind === "text") {
          const text = await blob.text();
          if (cancelled) return;
          setPreview({ kind, url: null, text, contentType });
        } else if (kind === "image" || kind === "pdf") {
          objectUrl = URL.createObjectURL(blob);
          setPreview({ kind, url: objectUrl, text: null, contentType });
        } else {
          objectUrl = URL.createObjectURL(blob);
          setPreview({ kind: "other", url: objectUrl, text: null, contentType });
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(
            err instanceof Error ? err.message : "Could not preview file",
          );
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }

    void loadPreview();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selected?.id, selected?.file_name]);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  async function createNote() {
    if (!draft.trim() || saving) return;

    try {
      setSaving(true);
      const next = await apiFetch<Note>("/notes", {
        method: "POST",
        body: { text: draft.trim() },
      });
      setNotes((prev) => [next, ...prev]);
      setSelectedId(next.id);
      setSearch("");
      setFilter("all");
      setDraft("");
      showToast("Note saved");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save note");
    } finally {
      setSaving(false);
    }
  }

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    void createNote();
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void createNote();
    }
  }

  async function handleAttach(fileList: FileList | null) {
    if (!selected || !fileList?.[0]) return;
    const file = fileList[0];

    const formData = new FormData();
    formData.append("file", file);

    try {
      const updated = await apiFetch<Note>(
        `/notes/${selected.id}/attachment`,
        { method: "POST", formData },
      );
      setNotes((prev) =>
        prev.map((note) => (note.id === updated.id ? updated : note)),
      );
      showToast(`Attached ${updated.file_name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload failed");
    }
  }

  async function handleDownload() {
    if (!selected?.file_name) return;

    try {
      const { blob } = await fetchAttachmentBlob(selected.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = selected.file_name;
      link.click();
      URL.revokeObjectURL(url);
      showToast(`Downloaded ${selected.file_name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Download failed");
    }
  }

  async function handleRemoveAttachment() {
    if (!selected?.file_name) return;

    try {
      const updated = await apiFetch<Note>(
        `/notes/${selected.id}/attachment`,
        { method: "DELETE" },
      );
      setNotes((prev) =>
        prev.map((note) => (note.id === updated.id ? updated : note)),
      );
      showToast("Attachment removed");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not remove file");
    }
  }

  async function handleDeleteNote() {
    if (!selected) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    try {
      await apiFetch(`/notes/${selected.id}`, { method: "DELETE" });
      const remaining = notes.filter((note) => note.id !== selected.id);
      setNotes(remaining);
      setSelectedId(remaining[0]?.id ?? null);
      setConfirmDelete(false);
      showToast("Note deleted");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete note");
    }
  }

  function handleLogout() {
    clearToken();
    navigate("/");
  }

  const canSave = draft.trim().length > 0 && !saving;
  const hasActiveSearch = search.trim().length > 0;

  if (loading) {
    return (
      <div className="vault-shell">
        <div className="empty-detail">
          <h2>Loading your vault…</h2>
          <p>Fetching notes from the server.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="vault-shell">
      <header className="vault-top rise">
        <div>
          <p className="vault-kicker">Your private space</p>
          <h1 className="vault-brand">MyVault</h1>
        </div>
        <div className="vault-top-actions">
          <span className="note-count">{notes.length} notes</span>
          <button type="button" className="ghost-btn" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      <div className="vault-layout">
        <aside className="vault-sidebar rise rise-delay-1">
          <div className="search-block">
            <label htmlFor="note-search" className="sr-only">
              Search notes
            </label>
            <div className="search-field">
              <span className="search-icon" aria-hidden="true">
                ⌕
              </span>
              <input
                id="note-search"
                ref={searchRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes or file names"
                autoComplete="off"
              />
              {hasActiveSearch && (
                <button
                  type="button"
                  className="clear-search"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="search-hint">
              Press <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>K</kbd> to search
            </p>
          </div>

          <form className="composer" onSubmit={handleCreate}>
            <div className="composer-head">
              <label htmlFor="note-draft">New note</label>
              <span className="composer-tip">⌘/Ctrl + Enter to save</span>
            </div>
            <textarea
              id="note-draft"
              rows={3}
              placeholder="Write something to keep..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleComposerKeyDown}
            />
            <button type="submit" className="primary-btn" disabled={!canSave}>
              {saving ? "Saving…" : "Save note"}
            </button>
          </form>

          <div className="list-toolbar">
            <div className="filter-row" role="tablist" aria-label="Filter notes">
              <button
                type="button"
                className={filter === "all" ? "chip is-active" : "chip"}
                onClick={() => setFilter("all")}
              >
                All
              </button>
              <button
                type="button"
                className={filter === "files" ? "chip is-active" : "chip"}
                onClick={() => setFilter("files")}
              >
                With files
              </button>
              <button
                type="button"
                className={filter === "text" ? "chip is-active" : "chip"}
                onClick={() => setFilter("text")}
              >
                Text only
              </button>
            </div>
            <p className="result-count">
              {visibleNotes.length} shown
              {hasActiveSearch ? ` for “${search.trim()}”` : ""}
            </p>
          </div>

          <ul className="note-list">
            {visibleNotes.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  className={
                    note.id === selectedId ? "note-item is-active" : "note-item"
                  }
                  onClick={() => {
                    setSelectedId(note.id);
                    setConfirmDelete(false);
                  }}
                >
                  <span className="note-item-top">
                    <span className="note-item-text">
                      {note.text || "Untitled note"}
                    </span>
                    {note.file_name && <span className="file-badge">File</span>}
                  </span>
                  <span className="note-item-meta">
                    {formatDate(note.created_at)}
                    {note.file_name ? ` · ${note.file_name}` : ""}
                  </span>
                </button>
              </li>
            ))}

            {visibleNotes.length === 0 && (
              <li className="empty-list">
                {hasActiveSearch ? (
                  <>
                    <strong>No matches</strong>
                    <span>Try another word, or clear search.</span>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => setSearch("")}
                    >
                      Clear search
                    </button>
                  </>
                ) : filter !== "all" ? (
                  <>
                    <strong>Nothing in this filter</strong>
                    <span>Switch back to All to see every note.</span>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => setFilter("all")}
                    >
                      Show all notes
                    </button>
                  </>
                ) : (
                  <>
                    <strong>Your vault is empty</strong>
                    <span>Write your first note above to get started.</span>
                  </>
                )}
              </li>
            )}
          </ul>
        </aside>

        <section className="vault-detail rise rise-delay-2">
          {selected ? (
            <>
              <div className="detail-header">
                <div>
                  <p className="detail-label">Selected note</p>
                  <p className="note-body">{selected.text || "Untitled note"}</p>
                  <p className="detail-meta">{formatDate(selected.created_at)}</p>
                </div>
                <div className="detail-actions">
                  {confirmDelete ? (
                    <>
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => setConfirmDelete(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="danger-btn"
                        onClick={() => void handleDeleteNote()}
                      >
                        Confirm delete
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => void handleDeleteNote()}
                    >
                      Delete note
                    </button>
                  )}
                </div>
              </div>

              <div className="attachment-panel">
                <div className="attachment-copy">
                  <h3>Attachment</h3>
                  <p>
                    {selected.file_name
                      ? selected.file_name
                      : "No file yet. Attach a PDF, image, or text file when you need it."}
                  </p>
                </div>

                <div className="attachment-actions">
                  <label className="file-btn">
                    {selected.file_name ? "Replace file" : "Attach file"}
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.txt"
                      onChange={(e) => {
                        void handleAttach(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={!selected.file_name}
                    onClick={() => void handleDownload()}
                  >
                    Download
                  </button>

                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={!selected.file_name}
                    onClick={() => void handleRemoveAttachment()}
                  >
                    Remove file
                  </button>
                </div>

                {selected.file_name && (
                  <div className="file-preview">
                    <div className="file-preview-head">
                      <h4>Preview</h4>
                      <span>View without downloading</span>
                    </div>

                    {previewLoading && (
                      <p className="file-preview-status">Loading preview…</p>
                    )}

                    {!previewLoading && previewError && (
                      <p className="file-preview-status is-error">{previewError}</p>
                    )}

                    {!previewLoading && !previewError && preview?.kind === "image" && preview.url && (
                      <img
                        className="file-preview-image"
                        src={preview.url}
                        alt={selected.file_name}
                      />
                    )}

                    {!previewLoading && !previewError && preview?.kind === "pdf" && preview.url && (
                      <iframe
                        className="file-preview-frame"
                        title={selected.file_name}
                        src={preview.url}
                      />
                    )}

                    {!previewLoading && !previewError && preview?.kind === "text" && (
                      <pre className="file-preview-text">{preview.text}</pre>
                    )}

                    {!previewLoading && !previewError && preview?.kind === "other" && (
                      <p className="file-preview-status">
                        Inline preview isn’t available for this file type. Use Download
                        to open it.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="quick-help">
                <h3>Quick tips</h3>
                <ul>
                  <li>Search by note text or file name anytime.</li>
                  <li>Open a note with a file to preview it here instantly.</li>
                  <li>
                    Delete asks for confirmation so nothing disappears by accident.
                  </li>
                </ul>
              </div>
            </>
          ) : (
            <div className="empty-detail">
              <h2>Nothing selected</h2>
              <p>
                Create a note on the left, or clear search to see your vault again.
              </p>
              {hasActiveSearch && (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setSearch("")}
                >
                  Clear search
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
