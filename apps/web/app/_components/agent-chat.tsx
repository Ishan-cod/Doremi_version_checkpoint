"use client";

import { SessionNotActiveError, type MessagePart } from "eve/client";
import {
  activeTurn,
  activity,
  failure,
  interaction,
  interactions,
  turns,
  type Activity,
} from "eve/events";
import { useEveAgent } from "eve/react";
import {
  AlertCircleIcon,
  BrainIcon,
  FileIcon,
  MenuIcon,
  MessageSquarePlusIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SparklesIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
  ConversationTopFade,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputButton,
  type PromptInputMessage,
  PromptInputSubmit,
  PromptInputTextarea,
  usePromptInputAttachments,
} from "@/components/ai-elements/prompt-input";
import { Button } from "@/components/ui/button";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { cn } from "@/lib/utils";
import { AgentMessage } from "./agent-message";
import { WEB_CHAT_AGENT } from "@/app/eve-agent";

const DEFAULT_AGENT_NAME = "Doremi";
const AGENT_NAME = WEB_CHAT_AGENT ?? DEFAULT_AGENT_NAME;

export function AgentChat({
  sessionId,
  sessionless = false,
}: {
  readonly sessionId?: string;
  readonly sessionless?: boolean;
}) {
  const [cancellationError, setCancellationError] = useState<string>();
  const [endedSessionId, setEndedSessionId] = useState<string>();
  const [hasInputText, setHasInputText] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [recentSessions, setRecentSessions] = useState<RecentSession[]>([]);
  const [recentSessionsLoaded, setRecentSessionsLoaded] = useState(false);
  const hasSubmittedMessage = useRef(false);
  const replaceSessionRoute = (nextSessionId: string) => {
    if (sessionId !== undefined) return;
    const pathname = `/s/${encodeURIComponent(nextSessionId)}`;
    if (window.location.pathname === pathname) return;
    // Framework routers (Next.js, TanStack Router) patch window.history; navigating
    // through them would remount this route and detach the active stream.
    History.prototype.replaceState.call(window.history, window.history.state, "", pathname);
  };
  const agent = useEveAgent({
    agent: WEB_CHAT_AGENT,
    prewarm: hasInputText,
    initialSession:
      sessionId === undefined
        ? undefined
        : {
            sessionId,
            streamIndex: 0,
          },
    resume: sessionId !== undefined,
    onSessionChange(session) {
      if (hasSubmittedMessage.current && session !== undefined) {
        replaceSessionRoute(session.sessionId);
      }
    },
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("doremi:recent-sessions");
      if (saved) setRecentSessions(JSON.parse(saved) as RecentSession[]);
    } catch {
      // The chat still works when browser storage is disabled or unavailable.
    }
    setRecentSessionsLoaded(true);
  }, []);

  useEffect(() => {
    if (window.matchMedia("(max-width: 1023px)").matches) setSidebarOpen(false);
  }, []);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        window.location.assign("/s");
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  useEffect(() => {
    if (!recentSessionsLoaded) return;
    try {
      window.localStorage.setItem("doremi:recent-sessions", JSON.stringify(recentSessions));
    } catch {
      // Session navigation continues to work even if this browser cannot save history.
    }
  }, [recentSessions, recentSessionsLoaded]);

  const isBusy = agent.status === "busy";
  // A turn waiting on a person is open while the store is idle; it still takes steering and Stop.
  const turnOpen = activeTurn(agent.view) !== undefined;
  const isResuming = agent.status === "resuming";
  const isEmpty = agent.messages.length === 0;
  const lastMessage = agent.messages.at(-1);
  const isPendingAssistantShell =
    lastMessage?.role === "assistant" && lastMessage.parts.length === 0;
  const now = activity(agent.view);
  // Show what the agent is doing until its message has something to show, unless it waits on you.
  const showPendingThinking =
    isBusy &&
    now.kind !== "waiting-on-interaction" &&
    (lastMessage?.role !== "assistant" || isPendingAssistantShell);
  const failed =
    isBusy || isResuming ? undefined : failure(agent.view, turns(agent.view).at(-1)?.turnId);
  const turnFailure =
    failed?.code === "MODEL_CALL_FAILED"
      ? failed.hint !== undefined
        ? `${failed.message} ${failed.hint}`
        : "The model is temporarily unavailable. Please try again."
      : failed?.message;
  const errorMessage = cancellationError ?? agent.error?.message ?? turnFailure;
  const hasConversationContent = sessionless || !isEmpty || errorMessage !== undefined;
  const showConversationLayout = isResuming || hasConversationContent;
  const activeSessionId = sessionId ?? agent.session?.sessionId;
  useEffect(() => {
    if (!activeSessionId) return;
    const firstUserMessage = agent.messages.find((message) => message.role === "user");
    const title = firstUserMessage?.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join(" ")
      .trim()
      .slice(0, 64);
    setRecentSessions((sessions) => [
      {
        id: activeSessionId,
        title: title || "New conversation",
        updatedAt: Date.now(),
      },
      ...sessions.filter((session) => session.id !== activeSessionId),
    ].slice(0, 12));
  }, [activeSessionId, agent.messages]);
  // A session that ended outside eve never settles its requests, so they stay open, yet it
  // accepts no answer. Once the server says so, stop offering them.
  const sessionEnded =
    (endedSessionId !== undefined && endedSessionId === (activeSessionId ?? "")) ||
    (SessionNotActiveError.is(agent.error) && agent.error.code === "session_not_active");
  // Answers are accepted while work runs; the server's settlement closes each request.
  const canRespond = (interactionId: string) =>
    !isResuming && !sessionEnded && interaction(agent.view, interactionId)?.status === "open";
  // A tool call can ask several questions at once, and its message part holds only the latest.
  const questionsFor = (callId: string) =>
    interactions(agent.view).filter(
      (input) => input.request.kind === "question" && input.call?.callId === callId,
    );

  const requestCancellation = () => {
    setCancellationError(undefined);
    void agent.cancel().catch((error: unknown) => {
      setCancellationError(toErrorMessage(error));
    });
  };

  const handleSubmit = async (message: PromptInputMessage) => {
    const text = message.text.trim();
    if ((text.length === 0 && message.files.length === 0) || isResuming) return;

    setHasInputText(false);
    setDraftText("");
    setCancellationError(undefined);
    hasSubmittedMessage.current = true;
    if (agent.session !== undefined) replaceSessionRoute(agent.session.sessionId);
    const options = turnOpen ? { turnPolicy: "steer" as const } : undefined;

    if (message.files.length === 0) {
      await agent.send(text, options);
      return;
    }

    const parts: MessagePart[] = [];
    if (text.length > 0) {
      parts.push({ text, type: "text" });
    }
    for (const file of message.files) {
      parts.push({
        data: file.url,
        filename: file.filename,
        mediaType: file.mediaType,
        type: "file",
      });
    }

    await agent.send(parts, options);
  };

  const composer = (
    <PromptInput className="doremi-composer" onSubmit={handleSubmit}>
      <ComposerAttachments />
      <PromptInputTextarea
        disabled={isResuming}
        onChange={(event) => {
          setDraftText(event.currentTarget.value);
          setHasInputText(event.currentTarget.value.trim().length > 0);
        }}
        placeholder="Ask about this week's product changes…"
        value={draftText}
      />
      <ComposerAction
        hasInputText={hasInputText}
        canCancel={turnOpen}
        isResuming={isResuming}
        onCancel={requestCancellation}
      />
    </PromptInput>
  );

  return (
    <main className="flex h-dvh overflow-hidden bg-background text-foreground">
      {sidebarOpen ? (
        <>
          <button
            aria-label="Close sidebar"
            className="fixed inset-0 z-30 bg-black/25 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            type="button"
          />
          <aside className="doremi-sidebar fixed inset-y-0 left-0 z-40 flex w-[272px] shrink-0 flex-col lg:relative lg:z-20">
            <div className="flex h-16 items-center justify-between px-5">
              <a className="flex items-center gap-2.5 font-semibold tracking-tight" href="/s">
                <span className="grid size-8 place-items-center rounded-xl bg-[#d97757] text-white">
                  <SparklesIcon className="size-4" />
                </span>
                <span>Doremi</span>
              </a>
              <button
                aria-label="Close sidebar"
                className="doremi-icon-button hidden lg:grid"
                onClick={() => setSidebarOpen(false)}
                type="button"
              >
                <PanelLeftCloseIcon className="size-4" />
              </button>
              <button
                aria-label="Close sidebar"
                className="doremi-icon-button lg:hidden"
                onClick={() => setSidebarOpen(false)}
                type="button"
              >
                <XIcon className="size-4" />
              </button>
            </div>

            <div className="px-3 pt-3">
              <button className="doremi-new-chat" onClick={() => window.location.assign("/s")} type="button">
                <MessageSquarePlusIcon className="size-4" />
                <span>New chat</span>
                <span className="ml-auto text-xs text-muted-foreground">⌘ K</span>
              </button>
            </div>

            <div className="px-5 pb-2 pt-8 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Recent
            </div>
            <nav aria-label="Recent conversations" className="min-h-0 flex-1 overflow-y-auto px-3">
              {recentSessions.length ? recentSessions.map((session) => (
                <a
                  aria-current={activeSessionId === session.id ? "page" : undefined}
                  className="doremi-history-item"
                  href={`/s/${encodeURIComponent(session.id)}`}
                  key={session.id}
                  title={session.title}
                >
                  <MessageSquarePlusIcon className="size-4 shrink-0 opacity-55" />
                  <span className="truncate">{session.title}</span>
                </a>
              )) : (
                <p className="px-3 py-2 text-xs leading-5 text-muted-foreground">Your conversations will show up here.</p>
              )}
            </nav>

            <div className="border-t border-border/70 p-3">
              <div className="flex items-center gap-3 rounded-xl px-2 py-2">
                <div className="grid size-8 place-items-center rounded-full bg-[#e9e3d9] text-xs font-semibold text-[#574f46]">D</div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">Release workspace</p>
                  <p className="text-xs text-muted-foreground">Evidence stays reviewable</p>
                </div>
              </div>
            </div>
          </aside>
        </>
      ) : null}

      <section className="relative flex min-w-0 flex-1 flex-col">
        <ChatHeader
          canStartNewChat={activeSessionId !== undefined}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
        />

        {showConversationLayout ? (
          <Conversation
            className="min-h-0 flex-1"
            initial={sessionId === undefined ? undefined : false}
            resize={activeSessionId === undefined ? "smooth" : "instant"}
            scrollRestorationKey={
              isEmpty || activeSessionId === undefined
                ? undefined
                : `eve:web-chat-scroll:${activeSessionId}`
            }
          >
            <ConversationTopFade className="top-14" />
            <ConversationContent className="mx-auto w-full max-w-3xl gap-6 px-5 pt-20 pb-44 sm:px-8">
              {agent.messages.map((message) =>
                showPendingThinking &&
                isPendingAssistantShell &&
                message.id === lastMessage.id ? null : (
                  <AgentMessage
                    canRespond={canRespond}
                    key={message.id}
                    message={message}
                    questionsFor={questionsFor}
                    view={agent.view}
                    onAnswers={async (answers) => {
                      setCancellationError(undefined);
                      await agent.respond(answers).catch((cause: unknown) => {
                        if (SessionNotActiveError.is(cause) && cause.code === "session_not_active") {
                          setEndedSessionId(activeSessionId ?? "");
                        }
                        setCancellationError(
                          cause instanceof Error ? cause.message : "Unable to submit the answer.",
                        );
                      });
                    }}
                  />
                ),
              )}
              {showPendingThinking ? <PendingActivity activity={now} /> : null}
              {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>
        ) : (
          <WelcomeScreen onPrompt={(prompt) => {
            setDraftText(prompt);
            setHasInputText(true);
            document.querySelector<HTMLTextAreaElement>('textarea[name="message"]')?.focus();
          }} />
        )}

        <div className="doremi-composer-dock">
          <div className="mx-auto w-full max-w-3xl px-4 sm:px-8">{composer}</div>
          <p className="mt-2 hidden text-center text-[11px] text-muted-foreground sm:block">
            Doremi can make mistakes. Check source evidence before sharing release information.
          </p>
        </div>
      </section>
    </main>
  );
}

type RecentSession = { id: string; title: string; updatedAt: number };

function WelcomeScreen({ onPrompt }: { readonly onPrompt: (prompt: string) => void }) {
  const prompts = [
    "Review this week's release changes",
    "What changed in invoice printing?",
    "Draft customer notes from the latest evidence",
  ];
  return (
    <div className="doremi-welcome">
      <div className="mb-5 grid size-12 place-items-center rounded-2xl bg-[#f1e7dd] text-[#b75e43]">
        <SparklesIcon className="size-5" />
      </div>
      <p className="mb-2 text-sm font-medium text-[#a15d46]">Your release desk</p>
      <h1 className="max-w-xl text-center text-3xl font-medium tracking-[-0.035em] sm:text-4xl">
        What changed for your customers?
      </h1>
      <p className="mt-3 max-w-lg text-center text-sm leading-6 text-muted-foreground">
        Doremi checks the last seven days of configured project evidence and helps turn it into clear, reviewable release notes.
      </p>
      <div className="mt-8 flex max-w-2xl flex-wrap justify-center gap-2">
        {prompts.map((prompt) => (
          <button className="doremi-suggestion" key={prompt} onClick={() => onPrompt(prompt)} type="button">
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}

function ComposerAttachments() {
  const attachments = usePromptInputAttachments();
  if (!attachments.files.length) return null;
  return (
    <div className="flex flex-wrap gap-2 px-4 pt-3">
      {attachments.files.map((file) => (
        <div className="doremi-attachment" key={file.id}>
          <FileIcon className="size-3.5 shrink-0" />
          <span className="max-w-40 truncate">{file.filename}</span>
          <button aria-label={`Remove ${file.filename}`} onClick={() => attachments.remove(file.id)} type="button">
            <XIcon className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
}

function ComposerAction({
  hasInputText,
  canCancel,
  isResuming,
  onCancel,
}: {
  readonly hasInputText: boolean;
  readonly canCancel: boolean;
  readonly isResuming: boolean;
  readonly onCancel: () => void;
}) {
  const attachments = usePromptInputAttachments();
  const canSubmit = hasInputText || attachments.files.length > 0;

  if (!canCancel || canSubmit) {
    return (
      <div className="doremi-composer-toolbar">
        <PromptInputButton
          aria-label="Attach a file"
          onClick={(event) => {
            event.currentTarget.closest("form")?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
          }}
        >
          <PlusIcon className="size-4" />
          <span className="hidden sm:inline">Attach</span>
        </PromptInputButton>
        <span className="hidden text-[11px] text-muted-foreground sm:inline">Enter to send · Shift + Enter for a new line</span>
        <PromptInputSubmit aria-label="Send message" disabled={isResuming} />
      </div>
    );
  }

  return (
    <div className="doremi-composer-toolbar">
      <PromptInputButton
        aria-label="Attach a file"
        onClick={(event) => {
          event.currentTarget.closest("form")?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
        }}
      >
        <PlusIcon className="size-4" />
        <span className="hidden sm:inline">Attach</span>
      </PromptInputButton>
      <span className="hidden text-[11px] text-muted-foreground sm:inline">Doremi is working</span>
      <PromptInputButton aria-label="Stop" className="ml-auto" onClick={onCancel} variant="outline">
        <SquareIcon className="size-3 fill-current" />
      </PromptInputButton>
    </div>
  );
}

function ErrorMessage({ message }: { readonly message: string }) {
  return (
    <Message className="max-w-full" from="assistant">
      <MessageContent>
        <div
          className="flex w-full items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm"
          role="alert"
        >
          <AlertCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">Request failed</p>
            <p className="mt-0.5 text-muted-foreground">{message}</p>
          </div>
        </div>
      </MessageContent>
    </Message>
  );
}

function ChatHeader({
  canStartNewChat,
  sidebarOpen,
  onToggleSidebar,
}: {
  readonly canStartNewChat: boolean;
  readonly sidebarOpen: boolean;
  readonly onToggleSidebar: () => void;
}) {
  return (
    <header className="doremi-topbar">
      <div className="flex h-full w-full items-center gap-3 px-4 sm:px-6">
        {!sidebarOpen ? (
          <button aria-label="Open sidebar" className="doremi-icon-button" onClick={onToggleSidebar} type="button">
            <PanelLeftOpenIcon className="size-4" />
          </button>
        ) : null}
        <button aria-label="Open sidebar" className="doremi-icon-button lg:hidden" onClick={onToggleSidebar} type="button">
          <MenuIcon className="size-4" />
        </button>
        <span className="truncate text-sm font-medium">{AGENT_NAME}</span>
        <span className="hidden text-xs text-muted-foreground sm:inline">· Last 7 days</span>
        {canStartNewChat ? (
          <Button
            aria-label="Start a new chat"
            className="ml-auto rounded-full px-3 font-normal"
            onClick={() => window.location.assign("/s")}
            size="sm"
            type="button"
            variant="ghost"
          >
            <PlusIcon className="size-4" />
            <span className="font-normal text-sm">New chat</span>
          </Button>
        ) : null}
      </div>
    </header>
  );
}

function PendingActivity({ activity }: { readonly activity: Activity }) {
  return (
    <Message aria-live="polite" from="assistant">
      <MessageContent>
        <Trace>
          <TraceLine status="running">
            <TraceIcon>
              <BrainIcon />
            </TraceIcon>
            <TraceTitle>{activityLabel(activity)}</TraceTitle>
          </TraceLine>
        </Trace>
      </MessageContent>
    </Message>
  );
}

function activityLabel(activity: Activity): string {
  switch (activity.kind) {
    case "calling":
      return activity.names.join(", ");
    case "waiting-on-tasks":
      return `Waiting on ${activity.tasks.map((task) => task.name).join(", ")}`;
    case "compacting":
      return "Compacting the conversation";
    default:
      return "Thinking";
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unable to cancel the response.";
}
