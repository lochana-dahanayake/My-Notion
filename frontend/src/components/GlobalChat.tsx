import React from 'react';
import {
  ChevronRight,
  ChevronLeft,
  Loader2,
  Sparkles,
  X,
  Plus,
  Paperclip,
  Image as ImageIcon,
  Trash2,
  Menu,
  ArrowUp,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AppState, ChatMessage, ChatSession, TimetableEntry } from '../types';
import { v4 as uuidv4 } from 'uuid';
import Markdown from 'react-markdown';
import { apiFetch } from '../lib/api';
import { AI_MODELS, AIModelId, DEFAULT_AI_MODEL, readStoredAIModel, writeStoredAIModel } from '../lib/models';
import { useTheme } from '../context/ThemeContext';
import { isThemeId } from '../lib/themes/applyTheme';

import { Card } from './ui/Card';
import { Input } from './ui/Input';
import { Dropdown } from './ui/Dropdown';

interface GlobalChatProps {
  onClose: () => void;
  state: AppState;
  saveGlobalChatMessage: (message: ChatMessage) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  timetableEntries: TimetableEntry[];
  onAction: (action: { action: string; [key: string]: unknown }) => Promise<void> | void;
}

const LOCAL_CONV_KEY = 'myNotion.globalChats';
const LOCAL_ACTIVE_KEY = 'myNotion.globalChat.activeId';
const LOCAL_DRAWER_WIDTH_KEY = 'myNotion.globalChat.drawerWidth';
const LOCAL_MODEL_KEY = 'myNotion.globalChat.model';
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
let didSeedInitialChatThisLoad = false;

function readSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(LOCAL_CONV_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatSession[]) : [];
  } catch {
    return [];
  }
}

function writeSessions(sessions: ChatSession[]) {
  try {
    // Keep attachment names only: base64 file data would quickly fill localStorage
    // and make every later save fail.
    const slim = sessions.map((session) => ({
      ...session,
      history: (session.history || []).map((message) =>
        message.attachments
          ? { ...message, attachments: message.attachments.map((att) => ({ name: att.name, type: att.type, data: '' })) }
          : message
      ),
    }));
    localStorage.setItem(LOCAL_CONV_KEY, JSON.stringify(slim));
  } catch {
    // ignore storage failures
  }
}

function writeActiveSessionId(sessionId: string | null) {
  try {
    if (sessionId) {
      localStorage.setItem(LOCAL_ACTIVE_KEY, sessionId);
    } else {
      localStorage.removeItem(LOCAL_ACTIVE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

function createSession(title = 'New chat'): ChatSession {
  const now = new Date().toISOString();
  return {
    id: uuidv4(),
    title,
    history: [],
    createdAt: now,
    updatedAt: now,
  };
}

function summarizeTitle(text: string) {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'New chat';
  const words = trimmed.split(' ').slice(0, 6).join(' ');
  return words.length > 40 ? `${words.slice(0, 37)}...` : words;
}

export function GlobalChat({ onClose, state, saveGlobalChatMessage, refreshWorkspace, timetableEntries, onAction }: GlobalChatProps) {
  const DRAWER_MIN_WIDTH = 460;
  const DRAWER_DEFAULT_WIDTH = 560;
  const [input, setInput] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(false);
  const [model, setModel] = React.useState<AIModelId>(() => readStoredAIModel(LOCAL_MODEL_KEY, DEFAULT_AI_MODEL));
  const [attachments, setAttachments] = React.useState<{ name: string; type: string; data: string }[]>([]);
  const [isMobile, setIsMobile] = React.useState(() => typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  const [sidebarOpen, setSidebarOpen] = React.useState(() => typeof window !== 'undefined' ? window.innerWidth >= 768 : true);
  const [conversations, setConversations] = React.useState<ChatSession[]>(() => readSessions());
  const [activeConvId, setActiveConvId] = React.useState<string | null>(() => {
    try {
      return localStorage.getItem(LOCAL_ACTIVE_KEY);
    } catch {
      return null;
    }
  });
  const [drawerWidth, setDrawerWidth] = React.useState<number>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_DRAWER_WIDTH_KEY);
      const parsed = raw ? Number(raw) : NaN;
      return Number.isFinite(parsed) ? parsed : DRAWER_DEFAULT_WIDTH;
    } catch {
      return DRAWER_DEFAULT_WIDTH;
    }
  });
  const [activeHistory, setActiveHistory] = React.useState<ChatMessage[]>([]);
  const [attachmentError, setAttachmentError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  const { setTheme } = useTheme();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const drawerRef = React.useRef<HTMLDivElement>(null);
  const isResizingRef = React.useRef(false);
  const resizeStartXRef = React.useRef(0);
  const resizeStartWidthRef = React.useRef(DRAWER_DEFAULT_WIDTH);

  const clampDrawerWidth = React.useCallback((width: number) => {
    const viewportMax = Math.max(DRAWER_MIN_WIDTH, window.innerWidth - 32);
    return Math.min(Math.max(width, DRAWER_MIN_WIDTH), viewportMax);
  }, []);

  const modelOptions = AI_MODELS.map((m) => ({
    id: m.id,
    label: m.label,
    badge: m.badge,
  }));

  const activeConversation = React.useMemo(
    () => conversations.find((session) => session.id === activeConvId) ?? null,
    [conversations, activeConvId]
  );

  const persistConversations = React.useCallback((next: ChatSession[], nextActiveId?: string | null, nextHistory?: ChatMessage[]) => {
    setConversations(next);
    writeSessions(next);
    if (nextActiveId !== undefined) {
      setActiveConvId(nextActiveId);
      writeActiveSessionId(nextActiveId);
    }
    if (nextHistory !== undefined) {
      setActiveHistory(nextHistory);
    }
  }, []);

  const startFreshConversation = React.useCallback(() => {
    const existing = readSessions();
    // Reuse an empty chat at the top instead of piling up empty ones.
    if (existing[0] && (existing[0].history || []).length === 0) {
      persistConversations(existing, existing[0].id, []);
      return existing[0];
    }
    const fresh = createSession();
    persistConversations([fresh, ...existing], fresh.id, []);
    return fresh;
  }, [persistConversations]);

  React.useEffect(() => {
    const checkViewport = () => setIsMobile(window.innerWidth < 768);
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  React.useEffect(() => {
    setDrawerWidth((prev) => clampDrawerWidth(prev));
  }, [clampDrawerWidth, isMobile]);

  React.useEffect(() => {
    try {
      localStorage.setItem(LOCAL_DRAWER_WIDTH_KEY, String(drawerWidth));
    } catch {
      // ignore storage failures
    }
  }, [drawerWidth]);

  React.useEffect(() => {
    writeStoredAIModel(LOCAL_MODEL_KEY, model);
  }, [model]);

  React.useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      if (!isResizingRef.current || isMobile) return;
      const deltaX = event.clientX - resizeStartXRef.current;
      const next = clampDrawerWidth(resizeStartWidthRef.current - deltaX);
      // Write directly to the DOM during drag to avoid React re-render per pixel
      if (drawerRef.current) {
        drawerRef.current.style.width = `${next}px`;
      }
    };

    const handleMouseUp = () => {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      // Sync React state on mouseup only
      if (drawerRef.current) {
        const finalWidth = parseFloat(drawerRef.current.style.width);
        if (Number.isFinite(finalWidth)) {
          setDrawerWidth(finalWidth);
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [clampDrawerWidth, isMobile]);

  const handleResizeStart = React.useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (isMobile) return;
    event.preventDefault();
    isResizingRef.current = true;
    resizeStartXRef.current = event.clientX;
    resizeStartWidthRef.current = drawerWidth;
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
  }, [drawerWidth, isMobile]);

  React.useEffect(() => {
    if (didSeedInitialChatThisLoad) {
      const sessions = readSessions();
      const storedActiveId = localStorage.getItem(LOCAL_ACTIVE_KEY);
      const restored = sessions.find((session) => session.id === storedActiveId) ?? sessions[0] ?? null;
      setConversations(sessions);
      setActiveConvId(restored?.id ?? null);
      setActiveHistory(restored?.history ?? []);
      if (restored) {
        writeActiveSessionId(restored.id);
      }
      return;
    }

    didSeedInitialChatThisLoad = true;
    startFreshConversation();
  }, [startFreshConversation]);

  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeHistory]);

  const selectConversation = React.useCallback((session: ChatSession) => {
    setActiveConvId(session.id);
    setActiveHistory(session.history || []);
    writeActiveSessionId(session.id);
  }, []);

  const updateConversation = React.useCallback((sessionId: string, updater: (session: ChatSession) => ChatSession) => {
    setConversations((prev) => {
      const next = prev.map((session) => (session.id === sessionId ? updater(session) : session));
      writeSessions(next);
      return next;
    });
  }, []);

  const handleNewConversation = React.useCallback(() => {
    const fresh = createSession();
    setConversations((prev) => {
      const next = [fresh, ...prev.filter((session) => session.id !== fresh.id)];
      writeSessions(next);
      return next;
    });
    setActiveConvId(fresh.id);
    setActiveHistory([]);
    writeActiveSessionId(fresh.id);
  }, []);

  const handleDeleteConversation = React.useCallback((sessionId: string) => {
    const target = conversations.find((session) => session.id === sessionId);
    if (target && (target.history || []).length > 0 && !confirm(`Delete the chat "${target.title || 'New chat'}"?`)) return;
    setConversations((prev) => {
      const next = prev.filter((session) => session.id !== sessionId);
      writeSessions(next);

      if (activeConvId === sessionId) {
        const replacement = next[0] ?? createSession();
        const nextWithReplacement = next.length > 0 ? next : [replacement];
        writeSessions(nextWithReplacement);
        setActiveConvId(replacement.id);
        setActiveHistory(replacement.history || []);
        writeActiveSessionId(replacement.id);
        return nextWithReplacement;
      }

      return next;
    });
  }, [activeConvId, conversations]);

  const handleSend = async () => {
    if ((!input.trim() && attachments.length === 0) || isLoading) return;

    const userMessage: ChatMessage = {
      id: uuidv4(),
      role: 'user',
      text: input,
      timestamp: new Date().toISOString(),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
    };

    // Always send into a real conversation, creating one if none is selected.
    const conversationId = activeConversation ? activeConversation.id : startFreshConversation().id;

    const currentHistory = activeConversation ? activeHistory : [];
    const currentInput = input;
    const currentAttachments = [...attachments];

    setInput('');
    setAttachments([]);
    setIsLoading(true);

    const nextUserHistory = [...currentHistory, userMessage];
    setActiveHistory(nextUserHistory);
    {
      updateConversation(conversationId, (session) => ({
        ...session,
        title: session.title === 'New chat' ? summarizeTitle(currentInput || currentAttachments[0]?.name || '') : session.title,
        history: [...(session.history || []), userMessage],
        updatedAt: new Date().toISOString(),
      }));
    }

    try {
      await saveGlobalChatMessage(userMessage);

      const response = await apiFetch(`/api/chat/global`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: currentInput,
          history: currentHistory,
          model,
          attachments: currentAttachments,
          context: {
            localTime: new Date().toString(),
            tasks: state.tasks,
            events: state.events,
            modules: state.modules.map((module) => ({
                id: module.id,
              title: module.title,
              code: module.code,
                color: module.color,
              fileCount: module.files.length,
            })),
              timetableEntries: timetableEntries.map((entry) => ({
                ...entry,
                moduleTitle: state.modules.find((module) => module.id === entry.moduleId)?.title ?? null,
                moduleCode: state.modules.find((module) => module.id === entry.moduleId)?.code ?? null,
              })),
          },
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'The assistant could not answer. Try again.');
      }

      // One message can trigger several actions; older servers send only one.
      const actions = Array.isArray(data.actions) ? data.actions : data.action ? [data] : [];
      for (const action of actions) {
        if (action.action === 'switch_theme') {
          if (typeof action.theme === 'string' && isThemeId(action.theme)) setTheme(action.theme);
        } else if (onAction) {
          await onAction(action);
        } else {
          await refreshWorkspace();
        }
      }

      const modelMessage: ChatMessage = {
        id: uuidv4(),
        role: 'model',
        text: data.text || 'The assistant returned an empty answer. Try asking again.',
        timestamp: new Date().toISOString(),
      };

      await saveGlobalChatMessage(modelMessage);

      const nextHistory = [...nextUserHistory, modelMessage];
      setActiveHistory(nextHistory);
      updateConversation(conversationId, (session) => ({
        ...session,
        history: [...(session.history || []), modelMessage],
        updatedAt: new Date().toISOString(),
      }));

    } catch (error) {
      console.error(error);
      const text =
        error instanceof TypeError
          ? '⚠️ Could not reach the server. Check your connection and try again.'
          : `⚠️ ${error instanceof Error ? error.message : 'Something went wrong. Try again.'}`;
      const errorMessage: ChatMessage = { id: uuidv4(), role: 'model', text, timestamp: new Date().toISOString() };
      setActiveHistory([...nextUserHistory, errorMessage]);
      updateConversation(conversationId, (session) => ({
        ...session,
        history: [...(session.history || []), errorMessage],
        updatedAt: new Date().toISOString(),
      }));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90]">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        onClick={onClose}
        className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-[3px]"
      />

      <motion.div
        ref={drawerRef}
        initial={isMobile ? { y: '100%' } : { x: '100%' }}
        animate={isMobile ? { y: 0 } : { x: 0 }}
        exit={isMobile ? { y: '100%' } : { x: '100%' }}
        transition={{ type: 'tween', duration: 0.42, ease: [0.32, 0.72, 0, 1] }}
        className="workspace-chat-drawer z-[90] flex flex-col overflow-hidden border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--text)] shadow-[0_24px_64px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.05)]"
        style={!isMobile ? { width: `${drawerWidth}px` } : undefined}
      >
        {!isMobile && (
          <div
            role="separator"
            aria-label="Resize chat panel"
            onMouseDown={handleResizeStart}
            className="absolute left-0 top-0 z-30 h-full w-1.5 cursor-ew-resize bg-transparent hover:bg-[color:var(--accent)]/25"
          />
        )}
        <button
          onClick={onClose}
          className="icon-btn absolute right-2.5 top-2.5 z-20 h-9 w-9 text-[color:var(--muted)] hover:bg-[color:var(--surface-high)] hover:text-[color:var(--text)]"
          aria-label="Close global chat"
        >
          <X className="h-[18px] w-[18px]" />
        </button>

        <div className="flex shrink-0 items-center gap-2 border-b border-[color:var(--border)] px-2.5 py-2 pr-14">
          {isMobile && (
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="icon-btn h-9 w-9 shrink-0 text-[color:var(--muted)] hover:bg-[color:var(--surface-high)] hover:text-[color:var(--text)]"
              aria-label="Toggle chats sidebar"
            >
              <Menu className="h-[18px] w-[18px]" />
            </button>
          )}
          <div className="min-w-0 flex-1 sm:max-w-[260px]">
            <Dropdown
              options={modelOptions}
              selectedId={model}
              onSelect={(id) => setModel(id as AIModelId)}
              placeholder="Select assistant model"
            />
          </div>
        </div>

        <div className="relative flex min-h-0 flex-1">
          {isMobile && sidebarOpen && (
            <div
              className="absolute inset-0 z-10 bg-black/40 backdrop-blur-[2px]"
              onClick={() => setSidebarOpen(false)}
            />
          )}
          <aside className={`flex flex-col overflow-x-hidden border-r border-[color:var(--border)] bg-[color:var(--surface-low)]/40 shrink-0 transition-[width,transform,box-shadow] duration-200 ease-in-out max-md:absolute max-md:z-20 max-md:h-full max-md:bg-[color:var(--surface-med)] ${sidebarOpen ? 'w-60 max-md:w-64 max-md:translate-x-0 max-md:shadow-2xl' : 'w-12 max-md:w-64 max-md:-translate-x-full max-md:shadow-none max-md:border-r-0'}`}>
            <div className={`flex items-center justify-between gap-2 ${sidebarOpen ? 'border-b border-[color:var(--border)] px-2 py-2' : 'px-0 pt-3 pb-2 justify-center'}`}>
              {sidebarOpen ? (
                <>
                  <div className="eyebrow min-w-0 pl-1.5">Chats</div>
                  <button
                    type="button"
                    aria-label="Minimize chats sidebar"
                    onClick={() => setSidebarOpen(false)}
                    className="icon-btn h-7 w-7 shrink-0 rounded-md text-[color:var(--muted)] hover:bg-[color:var(--surface-high)] hover:text-[color:var(--text)]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  aria-label="Expand chats sidebar"
                  onClick={() => setSidebarOpen(true)}
                  className="icon-btn mx-auto h-8 w-8 shrink-0 rounded-md text-[color:var(--muted)] hover:bg-[color:var(--surface-high)] hover:text-[color:var(--text)]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className={`no-scrollbar flex-1 overflow-y-auto overflow-x-hidden ${sidebarOpen ? 'p-2' : 'pt-2'}`}>
              {sidebarOpen && conversations.map((session) => {
                const isActive = session.id === activeConvId;
                return (
                  <div
                    key={session.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => selectConversation(session)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        selectConversation(session);
                      }
                    }}
                    className={`group mb-0.5 flex w-full cursor-pointer items-center gap-2 rounded-lg py-2 pl-2.5 pr-1 text-left transition-colors duration-150 ${isActive ? 'bg-[color:color-mix(in_srgb,var(--accent)_14%,transparent)]' : 'hover:bg-[color:color-mix(in_srgb,var(--text)_5%,transparent)]'}`}
                    title={session.title}
                  >

                    {sidebarOpen && (
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-[color:var(--text)]">{session.title || 'New chat'}</div>
                        <div className="text-[11px] tabular-nums text-[color:var(--muted)]">
                          {new Date(session.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                        </div>
                      </div>
                    )}

                    {sidebarOpen && (
                      <button
                        type="button"
                        aria-label={`Delete chat ${session.title}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          handleDeleteConversation(session.id);
                        }}
                        className="icon-btn h-7 w-7 shrink-0 rounded-md text-[color:var(--muted)] opacity-0 transition-opacity hover:bg-rose-500/10 hover:text-[color:var(--danger-text)] focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}

              {!sidebarOpen && activeConversation && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => selectConversation(activeConversation)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      selectConversation(activeConversation);
                    }
                  }}
                  className="mx-auto mt-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-high)] text-xs font-semibold text-[color:var(--text)]"
                  title={activeConversation.title || 'Active chat'}
                >
                  {(activeConversation.title || 'N').trim().charAt(0).toUpperCase()}
                </div>
              )}
            </div>

            <div className={`${sidebarOpen ? 'border-t border-[color:var(--border)] p-2' : 'px-0 pb-3 pt-2'}`}>
              <button
                type="button"
                onClick={handleNewConversation}
                className={`btn-primary ${sidebarOpen ? 'h-9 w-full gap-2 px-3' : 'mx-auto h-8 w-8 px-0'}`}
                aria-label="New conversation"
                title="New conversation"
              >
                <Plus className="h-4 w-4" />
                {sidebarOpen && <span className="text-[13px] font-medium">New chat</span>}
              </button>
            </div>
          </aside>

          <section className="flex min-w-0 flex-1 flex-col min-h-0">
            <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-4 py-5 text-sm leading-relaxed">
              {(activeHistory || []).length === 0 && (
                <div className="mx-auto flex max-w-sm flex-col items-center pt-10 text-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-high)] text-[color:var(--accent)]">
                    <Sparkles className="h-[18px] w-[18px]" />
                  </span>
                  <p className="mt-3 text-[15px] font-medium text-[color:var(--text)]">How can I help?</p>
                  <p className="mt-1 text-[13px] text-[color:var(--muted)]">
                    Ask about your modules, tasks and calendar, or get a reading summarized.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {[
                      { label: 'Due this week', prompt: 'What do I need to finish this week?' },
                      { label: 'Module summary', prompt: 'Summarize my modules and file counts.' },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        onClick={() => setInput(chip.prompt)}
                        className="pressable rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-high)] px-3 py-1.5 text-xs text-[color:var(--muted)] transition-colors hover:text-[color:var(--text)]"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeHistory.map((message) => (
                <div key={message.id} className={`flex min-w-0 gap-3 ${message.role === 'user' ? 'justify-end' : ''}`}>
                  {message.role !== 'user' && (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-high)] text-[color:var(--accent)]">
                      <Sparkles className="h-3.5 w-3.5" />
                    </div>
                  )}
                  <div
                    className={`min-w-0 overflow-hidden text-[color:var(--text)] ${
                      message.role === 'user'
                        ? 'max-w-[80%] rounded-2xl rounded-br-md bg-[color:color-mix(in_srgb,var(--accent)_20%,var(--surface-high))] px-3.5 py-2'
                        : 'max-w-[calc(100%-2.5rem)] pt-0.5'
                    }`}
                  >
                    {message.attachments && message.attachments.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2">
                        {message.attachments.map((att, index) => (
                          <div key={index} className="flex items-center gap-1.5 rounded-md border border-[color:var(--border)] bg-[color:var(--surface-low)] px-2 py-1 text-[11px] font-medium">
                            {att.type.startsWith('image/') ? <ImageIcon className="h-3 w-3" /> : <Paperclip className="h-3 w-3" />}
                            <span className="max-w-[100px] truncate">{att.name}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="prose prose-sm max-w-none break-words dark:prose-invert text-sm [&_p]:break-words [&_li]:break-words [&_pre]:max-w-full [&_pre]:whitespace-pre-wrap [&_pre]:break-words [&_code]:break-words">
                      <Markdown>{message.text}</Markdown>
                    </div>
                  </div>
                </div>
              ))}

              {isLoading && (
                <div className="flex gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-high)] text-[color:var(--accent)]">
                    <Sparkles className="h-3.5 w-3.5" />
                  </div>
                  <div className="flex items-center pt-0.5 text-sm text-[color:var(--muted)]" role="status">
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Thinking…
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1">
              {attachmentError && (
                <p role="alert" className="mb-2 rounded-[10px] border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[13px] text-[color:var(--danger-text)]">
                  {attachmentError}
                </p>
              )}
              {attachments.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-2 px-1">
                  {attachments.map((att, index) => (
                    <div key={index} className="group relative flex items-center gap-2 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-high)] px-2.5 py-1.5 text-xs">
                      {att.type.startsWith('image/') ? <ImageIcon className="h-3.5 w-3.5 text-[color:var(--accent)]" /> : <Paperclip className="h-3.5 w-3.5 text-[color:var(--accent)]" />}
                      <span className="max-w-[120px] truncate font-medium text-xs">{att.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${att.name}`}
                        onClick={() => setAttachments((prev) => prev.filter((_, currentIndex) => currentIndex !== index))}
                        className="ml-1 rounded-full p-0.5 text-[color:var(--muted)] transition duration-150 ease-out hover:bg-[color:var(--surface-med)] hover:text-[color:var(--text)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={(event) => { event.preventDefault(); handleSend(); }} className="flex items-center gap-1.5 rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-low)] p-1.5 transition-[border-color,box-shadow] duration-150 focus-within:border-[color:var(--accent)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_16%,transparent)]">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={(event) => {
                    const files = event.target.files;
                    if (!files) return;
                    setAttachmentError(null);
                    Array.from(files).forEach((file) => {
                      if (file.size > MAX_ATTACHMENT_BYTES) {
                        setAttachmentError(`"${file.name}" is larger than 8 MB.`);
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = (loadEvent) => {
                        const base64 = loadEvent.target?.result as string;
                        setAttachments((current) => [...current, {
                          name: file.name,
                          type: file.type,
                          data: base64,
                        }]);
                      };
                      reader.readAsDataURL(file);
                    });
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="hidden"
                  multiple
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="icon-btn h-9 w-9 shrink-0 rounded-lg text-[color:var(--muted)] hover:bg-[color:var(--surface-high)] hover:text-[color:var(--text)]"
                  title="Attach images or slides"
                  aria-label="Attach files"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <input
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    placeholder="Ask about tasks, calendar, or modules…"
                    aria-label="Message"
                    className="h-9 min-w-0 flex-1 bg-transparent px-1 text-sm text-[color:var(--text)] outline-none placeholder:text-[color:var(--muted)] focus-visible:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={isLoading || (!input.trim() && attachments.length === 0)}
                    className="btn-primary h-9 w-9 shrink-0 px-0 disabled:pointer-events-none disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      </motion.div>
    </div>
  );
}
