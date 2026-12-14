import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { sendDashboardCoachMessage } from "../../../features/dashboard/dashboard.api.js";

import "./DashboardCoach.css";

// SUGGESTED QUESTIONS

const QUICK_QUESTIONS = [
  "How am I doing financially this month?",
  "What should I focus on next?",
];

// RESPONSE HELPERS

function getAnswer(result) {
  const data = result?.data?.data ?? result?.data ?? result;

  const answer = data?.answer ?? data?.reply ?? data?.response;

  return typeof answer === "string" ? answer.trim() : "";
}

function getErrorMessage(error) {
  const message =
    error?.response?.data?.message ??
    error?.response?.data?.error ??
    error?.message;

  return typeof message === "string" && message.trim()
    ? message
    : "The AI Coach could not respond. Please try again.";
}

function formatTime(date) {
  return new Date(date).toLocaleTimeString("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// MESSAGE TEXT FORMATTING

function MessageText({ text }) {
  return String(text)
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, index) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={index}>{part}</span>
      ),
    );
}

// SEND ICON

function SendIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m4 12 16-8-6 16-2.8-7.2L4 12Z" />
      <path d="m11.2 12.8 4.6-4.5" />
    </svg>
  );
}

// DASHBOARD AI COACH

export default function DashboardCoach({
  displayName = "there",
  year,
  month,
  externalPrompt,
}) {
  // ====================================================
  // STATE
  // ====================================================

  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [showJump, setShowJump] = useState(false);

  // ====================================================
  // REFERENCES
  // ====================================================

  const messagesRef = useRef([]);
  const feedRef = useRef(null);
  const inputRef = useRef(null);

  const busyRef = useRef(false);
  const generationRef = useRef(0);
  const nextIdRef = useRef(0);

  const externalIdRef = useRef(null);
  const previousPeriodRef = useRef(`${year}-${month}`);

  // ====================================================
  // INTRODUCTION
  // ====================================================

  const intro = useMemo(() => {
    const firstName = String(displayName || "there")
      .trim()
      .split(/\s+/)[0];

    return (
      `Hi ${firstName}! ` +
      "Ask me about your spending, budget, debts, bills or goals."
    );
  }, [displayName]);

  // ====================================================
  // APPEND MESSAGE
  // ====================================================

  const appendMessage = useCallback((message) => {
    const next = [...messagesRef.current, message];

    messagesRef.current = next;
    setMessages(next);
  }, []);

  // ====================================================
  // SCROLL TO LATEST MESSAGE
  // ====================================================

  const scrollToLatest = useCallback(() => {
    const feed = feedRef.current;

    if (!feed) return;

    feed.scrollTo({
      top: feed.scrollHeight,
      behavior: "smooth",
    });

    setShowJump(false);
  }, []);

  // ====================================================
  // RESET WHEN MONTH CHANGES
  // ====================================================

  useEffect(() => {
    const period = `${year}-${month}`;

    if (previousPeriodRef.current === period) {
      return;
    }

    previousPeriodRef.current = period;

    generationRef.current += 1;
    busyRef.current = false;
    messagesRef.current = [];

    setMessages([]);
    setDraft("");
    setSending(false);
    setError("");
    setShowJump(false);
  }, [year, month]);

  // ====================================================
  // KEEP NEW MESSAGES VISIBLE
  // ====================================================

  useEffect(() => {
    if (!showJump) {
      scrollToLatest();
    }
  }, [messages, sending, showJump, scrollToLatest]);

  // ====================================================
  // SEND MESSAGE TO BACKEND AI
  // ====================================================

  const sendMessage = useCallback(
    async (value) => {
      const message = String(value ?? "").trim();

      if (!message || busyRef.current) {
        return;
      }

      const generation = generationRef.current;

      // Send previous user/assistant messages as history.
      // The new user message is passed separately.

      const history = messagesRef.current
        .filter((item) => item.role === "user" || item.role === "assistant")
        .slice(-6)
        .map((item) => ({
          role: item.role,
          content: item.text.slice(0, 800),
        }));

      busyRef.current = true;

      setSending(true);
      setError("");
      setDraft("");
      setShowJump(false);

      // Add user's message immediately.

      appendMessage({
        id: ++nextIdRef.current,
        role: "user",
        text: message,
        time: Date.now(),
      });

      try {
        // Existing Wallet Wise backend API.

        const result = await sendDashboardCoachMessage({
          message,
          year: Number(year),
          month: Number(month),
          history,
        });

        // Ignore old replies after switching months.

        if (generation !== generationRef.current) {
          return;
        }

        const answer = getAnswer(result);

        if (!answer) {
          throw new Error(
            "The AI Coach returned an empty response. Please try again.",
          );
        }

        // Add AI response as a separate chat bubble.

        appendMessage({
          id: ++nextIdRef.current,
          role: "assistant",
          text: answer,
          time: Date.now(),
        });
      } catch (requestError) {
        if (generation === generationRef.current) {
          setError(getErrorMessage(requestError));
        }
      } finally {
        if (generation === generationRef.current) {
          busyRef.current = false;
          setSending(false);

          inputRef.current?.focus();
        }
      }
    },
    [appendMessage, year, month],
  );

  // ====================================================
  // HANDLE PROMPTS FROM DASHBOARD INSIGHTS
  // ====================================================

  useEffect(() => {
    const promptId = externalPrompt?.id;
    const promptText = externalPrompt?.text;

    if (promptId === undefined || promptId === null || !promptText) {
      return;
    }

    if (externalIdRef.current === promptId) {
      return;
    }

    externalIdRef.current = promptId;

    if (busyRef.current) {
      setDraft(String(promptText));
      inputRef.current?.focus();
    } else {
      void sendMessage(promptText);
    }
  }, [externalPrompt?.id, externalPrompt?.text, sendMessage]);

  // ====================================================
  // CLEAR CONVERSATION
  // ====================================================

  const clearConversation = () => {
    if (busyRef.current) return;

    messagesRef.current = [];

    setMessages([]);
    setError("");
    setDraft("");
    setShowJump(false);

    inputRef.current?.focus();
  };

  // ====================================================
  // DETECT WHEN USER SCROLLS UP
  // ====================================================

  const handleScroll = () => {
    const element = feedRef.current;

    if (!element) return;

    const distance =
      element.scrollHeight - element.scrollTop - element.clientHeight;

    setShowJump(distance > 80);
  };

  // ====================================================
  // FORM SUBMISSION
  // ====================================================

  const onSubmit = (event) => {
    event.preventDefault();

    void sendMessage(draft);
  };

  // ====================================================
  // RENDER
  // ====================================================

  return (
    <div className="ww-coach-chat">
      {/* ================================================
          CHAT STATUS
          ================================================ */}

      <div className="ww-coach-toolbar">
        <span className="ww-coach-online">
          <i aria-hidden="true" />
          Financial AI assistant
        </span>

        <button
          type="button"
          className="ww-coach-clear"
          disabled={sending || messages.length === 0}
          onClick={clearConversation}
        >
          Clear chat
        </button>
      </div>

      {/* ================================================
          SCROLLABLE MESSAGES
          ================================================ */}

      <div className="ww-coach-feed-wrap">
        <div
          className="ww-coach-feed"
          ref={feedRef}
          onScroll={handleScroll}
          role="log"
          aria-label="Conversation with Wallet Wise AI"
          aria-live="polite"
          aria-relevant="additions"
        >
          {/* INITIAL AI MESSAGE */}

          <div className="ww-coach-entry ww-coach-entry--assistant">
            <span className="ww-coach-avatar" aria-hidden="true">
              ✧
            </span>

            <div className="ww-coach-bubble">
              <span className="ww-coach-author">Wallet Wise AI</span>

              <div className="ww-coach-copy">{intro}</div>
            </div>
          </div>

          {/* SUGGESTED QUESTIONS */}

          {messages.length === 0 && (
            <div
              className="ww-coach-suggestions"
              aria-label="Suggested questions"
            >
              {QUICK_QUESTIONS.map((question) => (
                <button
                  key={question}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(question)}
                >
                  {question}
                </button>
              ))}
            </div>
          )}

          {/* USER AND AI CONVERSATION */}

          {messages.map((item) => (
            <div
              key={item.id}
              className={`ww-coach-entry ` + `ww-coach-entry--${item.role}`}
            >
              {item.role === "assistant" && (
                <span className="ww-coach-avatar" aria-hidden="true">
                  ✧
                </span>
              )}

              <div className="ww-coach-bubble">
                <span className="ww-coach-author">
                  {item.role === "assistant" ? "Wallet Wise AI" : "You"}
                </span>

                <div className="ww-coach-copy">
                  <MessageText text={item.text} />
                </div>

                <time
                  className="ww-coach-time"
                  dateTime={new Date(item.time).toISOString()}
                >
                  {formatTime(item.time)}
                </time>
              </div>
            </div>
          ))}

          {/* AI TYPING INDICATOR */}

          {sending && (
            <div className="ww-coach-entry ww-coach-entry--assistant">
              <span className="ww-coach-avatar" aria-hidden="true">
                ✧
              </span>

              <div
                className="ww-coach-bubble ww-coach-typing"
                role="status"
                aria-label="Wallet Wise AI is typing"
              >
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
        </div>

        {/* JUMP TO MOST RECENT MESSAGE */}

        {showJump && (
          <button
            type="button"
            className="ww-coach-jump"
            onClick={scrollToLatest}
          >
            Newest ↓
          </button>
        )}
      </div>

      {/* ================================================
          FIXED MESSAGE INPUT
          ================================================ */}

      <form className="ww-coach-form" onSubmit={onSubmit}>
        {error && (
          <div className="ww-coach-error" role="alert">
            {error}
          </div>
        )}

        <div className="ww-coach-composer">
          <textarea
            ref={inputRef}
            rows={1}
            maxLength={2000}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();

                if (!sending) {
                  void sendMessage(draft);
                }
              }
            }}
            placeholder="Ask Wallet Wise AI..."
            aria-label="Message Wallet Wise AI"
            disabled={sending}
          />

          <button
            type="submit"
            disabled={sending || !draft.trim()}
            aria-label="Send message"
            title="Send message"
          >
            <SendIcon />
          </button>
        </div>

        <div className="ww-coach-footer-note">
          Enter to send · Shift+Enter for a new line
        </div>
      </form>
    </div>
  );
}
