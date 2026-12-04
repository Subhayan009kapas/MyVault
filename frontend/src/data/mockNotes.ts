export type Note = {
  id: string;
  text: string | null;
  file_name: string | null;
  created_at: string;
};

export const mockNotes: Note[] = [
  {
    id: "1",
    text: "Project kickoff notes — API contracts and auth flow.",
    file_name: "kickoff.pdf",
    created_at: "2026-12-03T10:20:00Z",
  },
  {
    id: "2",
    text: "Grocery list for the weekend trip.",
    file_name: null,
    created_at: "2026-12-02T18:05:00Z",
  },
  {
    id: "3",
    text: "Screenshot reference for the vault landing layout.",
    file_name: "vault-wire.png",
    created_at: "2026-12-01T09:40:00Z",
  },
];
