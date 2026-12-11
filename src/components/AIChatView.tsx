import React, { useEffect, useState } from 'react';
import { BookOpen, MessageSquarePlus, Send } from 'lucide-react';
import { api } from '../api/client';
import type { ChatCitation, ChatMessage, Conversation, DocumentRecord } from '../shared/types';

interface AIChatViewProps {
  workspaceId: string;
  onOpenChunkEvidence: (chunkId: string) => void;
  onOpenClaimEvidence: (claimId: string) => void;
  refreshTrigger?: number;
}

const SUGGESTED_PROMPTS = [
  'Summarize the system architecture and key constraints.',
  'What changed between document versions and which components might be affected?',
  'Which authentication decisions and security constraints exist?',
  'Which tests validate concurrent user capacity?',
  'What is our quantum orbital fusion propulsion policy?',
];

export const AIChatView: React.FC<AIChatViewProps> = ({
  workspaceId,
  onOpenChunkEvidence,
  onOpenClaimEvidence,
  refreshTrigger = 0,
}) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [filterDocId, setFilterDocId] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspaceChat = async () => {
    const [convRes, docRes] = await Promise.all([
      api.listConversations(workspaceId),
      api.listDocuments(workspaceId),
    ]);
    setDocuments(docRes.documents);

    let list = convRes.conversations;
    if (list.length === 0) {
      const created = await api.createConversation(workspaceId, 'Knowledge Intelligence Thread');
      list = [created.conversation];
    }
    setConversations(list);
    setActiveConvId(list[0].id);
  };

  useEffect(() => {
    setActiveConvId('');
    setMessages([]);
    loadWorkspaceChat();
  }, [workspaceId]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      api.listDocuments(workspaceId).then((res) => setDocuments(res.documents)).catch(() => {});
    }
  }, [workspaceId, refreshTrigger]);

  useEffect(() => {
    if (!activeConvId) return;
    api.listMessages(workspaceId, activeConvId).then((res) => setMessages(res.messages));
  }, [workspaceId, activeConvId]);

  const handleNewThread = async () => {
    const res = await api.createConversation(workspaceId, 'New Investigation Thread');
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConvId(res.conversation.id);
    setMessages([]);
  };

  const handleSend = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || !activeConvId || sending) return;
    setSending(true);
    setError(null);
    if (!questionText) setInput('');
    try {
      const res = await api.askQuestion(workspaceId, activeConvId, {
        question: q,
        documentId: filterDocId || undefined,
      });
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      const refreshed = await api.listConversations(workspaceId);
      setConversations(refreshed.conversations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to answer question');
    } finally {
      setSending(false);
    }
  };

  const renderCitationButton = (cit: ChatCitation, idx: number) => (
    <button
      key={`${cit.chunkId}-${idx}`}
      type="button"
      onClick={() => onOpenChunkEvidence(cit.chunkId)}
      className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/20"
    >
      <BookOpen className="h-3 w-3" />
      <span>
        {cit.documentTitle} · v{cit.versionNumber} · p.{cit.pageNumber} ({cit.sectionTitle})
      </span>
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Evidence-Backed Document Intelligence</h1>
          <p className="mt-1 text-sm text-[#8D96A5]">
            Hybrid vector + keyword retrieval grounded in document versions, claims, and clickable passage citations. Abstains when evidence is insufficient.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter chat scope by document"
            value={filterDocId}
            onChange={(e) => setFilterDocId(e.target.value)}
            className="rounded-md border border-[#262E3D] bg-[#11141B] px-3 py-2 text-xs text-[#E6E9EF]"
          >
            <option value="">All Workspace Documents</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleNewThread}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#262E3D] bg-[#171B24] px-3 py-2 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430] whitespace-nowrap"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New Thread
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Conversation History Sidebar */}
        <aside className="lg:col-span-3 space-y-1.5 rounded-lg border border-[#1F2632] bg-[#11141B] p-3">
          <div className="px-2 py-1 text-xs font-semibold text-[#8D96A5]">Workspace Threads</div>
          {conversations.map((conv) => (
            <button
              key={conv.id}
              type="button"
              onClick={() => setActiveConvId(conv.id)}
              className={`w-full rounded px-2.5 py-2 text-left text-xs transition-colors ${
                conv.id === activeConvId
                  ? 'bg-amber-500/15 text-amber-200 font-medium'
                  : 'text-[#A3ACBA] hover:bg-[#171B24]'
              }`}
            >
              <div className="truncate">{conv.title}</div>
            </button>
          ))}
        </aside>

        {/* Main Chat Area */}
        <div className="lg:col-span-9 flex flex-col rounded-lg border border-[#1F2632] bg-[#11141B] min-h-[540px]">
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {messages.length === 0 ? (
              <div className="space-y-4 py-8">
                <p className="text-sm text-[#A3ACBA]">
                  Ask a cross-document question or select a prompt below to test grounded retrieval and abstention:
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTED_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleSend(p)}
                      className="rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 text-left text-xs text-[#CBD2DE] hover:border-amber-500/50 hover:text-amber-200"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg border p-4 space-y-3 ${
                    msg.role === 'user'
                      ? 'border-[#262E3D] bg-[#171B24] ml-8'
                      : msg.abstained
                        ? 'border-amber-500/40 bg-amber-500/[0.06] mr-4'
                        : 'border-[#1F2632] bg-[#0D1016] mr-4'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-[#8D96A5]">
                    <span className="font-semibold text-[#E6E9EF]">
                      {msg.role === 'user' ? 'Engineer Query' : 'IMPACTMAP Grounded Response'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#E6E9EF]">
                    {msg.content}
                  </div>

                  {msg.uncertaintyNote && (
                    <div className="text-xs text-amber-300/90">
                      Uncertainty note: {msg.uncertaintyNote}
                    </div>
                  )}

                  {msg.citations.length > 0 && (
                    <div className="space-y-1.5 border-t border-[#1F2632] pt-3">
                      <div className="text-xs font-medium text-[#8D96A5]">
                        Verified Source Citations (click to inspect original passage):
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {msg.citations.map((c, idx) => renderCitationButton(c, idx))}
                      </div>
                    </div>
                  )}

                  {msg.referencedClaimIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#8D96A5]">
                      <span>Referenced claims:</span>
                      {msg.referencedClaimIds.map((cid, idx) => (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => onOpenClaimEvidence(cid)}
                          className="font-mono text-amber-400 underline hover:text-amber-300"
                        >
                          Claim #{idx + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="text-xs text-amber-300">
                Retrieving workspace chunks, checking claims, and validating citations...
              </div>
            )}
          </div>

          {error && (
            <div className="mx-5 mb-2 rounded border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2 border-t border-[#1F2632] p-4"
          >
            <input
              type="text"
              aria-label="Ask a question across workspace documents"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about requirements, architecture constraints, version changes, or potential impacts..."
              className="flex-1 rounded-md border border-[#262E3D] bg-[#0B0D10] px-3.5 py-2.5 text-sm text-[#E6E9EF] placeholder-[#5A6373] focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-4 py-2.5 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              Ask
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
