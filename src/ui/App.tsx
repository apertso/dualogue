import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Send, Copy } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import ReactMarkdown from "react-markdown";

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [isAcceptingSuggestion, setIsAcceptingSuggestion] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);

  // Settings
  const [apiUrl, setApiUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("z-ai/glm-4.5-air:free");
  const [systemPrompt, setSystemPrompt] = useState(
    "Перепиши текст кратко и ясно, сохрани смысл."
  );
  const [acModel, setAcModel] = useState("z-ai/glm-4.5-air:free");
  const [acPrompt, setAcPrompt] = useState(
    "Сгенерируй подсказку для автодополнения текущего слова или фразы."
  );
  const [autocompleteEnabled, setAutocompleteEnabled] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const ghostInputRef = useRef<HTMLTextAreaElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const suggestTimerRef = useRef<number | null>(null);
  // Track where the last autocomplete acceptance (or reset) happened
  const lastAcResetIndexRef = useRef<number>(0);
  const minWordsForAutocomplete = 2;

  // Focus textarea on mount for blinking caret
  useEffect(() => {
    inputRef.current?.focus();
    // Load settings from backend
    (async () => {
      try {
        const s = (await invoke("load_settings")) as any;
        if (s) {
          setApiUrl(
            s.api_url || "https://openrouter.ai/api/v1/chat/completions"
          );
          setApiKey(s.api_key || "");
          setModel(s.model || "z-ai/glm-4.5-air:free");
          setSystemPrompt(
            s.system_prompt || "Перепиши текст кратко и ясно, сохрани смысл."
          );
          setAcModel(s.ac_model || "z-ai/glm-4.5-air:free");
          setAcPrompt(
            s.ac_prompt ||
              "Сгенерируй подсказку для автодополнения текущего слова или фразы."
          );
          setAutocompleteEnabled(!!s.autocomplete_on);
        }
      } catch (e) {
        // no-op
      }
    })();
  }, []);

  const debouncedSaveSettings = () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const settings = {
        api_url: apiUrl,
        api_key: apiKey,
        model,
        system_prompt: systemPrompt,
        ac_model: acModel,
        ac_prompt: acPrompt,
        autocomplete_on: autocompleteEnabled,
      };
      invoke("save_settings", { settings }).catch(() => {});
    }, 600);
  };

  useEffect(() => {
    debouncedSaveSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    apiUrl,
    apiKey,
    model,
    systemPrompt,
    acModel,
    acPrompt,
    autocompleteEnabled,
  ]);

  const handleSend = async () => {
    if (!input.trim()) return;
    setOutput("[sending...]");
    try {
      const result = (await invoke("process_text", {
        payload: {
          apiUrl,
          apiKey,
          model,
          prompt: systemPrompt,
          userText: input,
        },
      })) as string;

      // Truncate newlines at the beginning and end of the response
      const trimmedResult = result?.trim() || "";
      setOutput(trimmedResult);
    } catch (e: any) {
      setOutput(`[error] ${e?.toString?.() || "unknown"}`);
    }
    inputRef.current?.focus();
  };

  const acceptSuggestion = () => {
    if (!suggestion) return;
    setIsAcceptingSuggestion(true);
    const newInput = input + suggestion;
    setInput(newInput);
    setSuggestion("");
    // Reset the word counter after accepting autocomplete
    lastAcResetIndexRef.current = newInput.length;
    // Clear any pending suggestion timer to prevent immediate re-suggestion
    if (suggestTimerRef.current) {
      window.clearTimeout(suggestTimerRef.current);
      suggestTimerRef.current = null;
    }
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      // Reset the flag after a short delay to allow normal autocomplete to resume
      setTimeout(() => setIsAcceptingSuggestion(false), 100);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl/Cmd + Enter => process
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "enter") {
      e.preventDefault();
      handleSend();
      return;
    }
    // Ctrl/Cmd + G => accept suggestion
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
      if (suggestion) {
        e.preventDefault();
        acceptSuggestion();
      }
      return;
    }
    // Tab => accept suggestion if cursor is at the end
    if (e.key === "Tab") {
      if (suggestion && e.currentTarget.selectionStart === input.length) {
        e.preventDefault();
        acceptSuggestion();
      }
    }
  };

  const requestSuggestion = async (context: string) => {
    if (!context.trim()) {
      setSuggestion("");
      return;
    }
    try {
      const s = (await invoke("suggest_text", {
        payload: {
          apiUrl,
          apiKey,
          model: acModel,
          prompt: acPrompt,
          context,
        },
      })) as string;
      setSuggestion(s || "");
    } catch (_) {
      // ignore
    }
  };

  // Debounced autocomplete on input change
  useEffect(() => {
    if (!autocompleteEnabled || isAcceptingSuggestion) {
      setSuggestion("");
      return;
    }
    // Words typed since the last acceptance/reset
    const start = Math.min(lastAcResetIndexRef.current, input.length);
    const recentText = input.slice(start).trim();
    const wordsSinceReset = recentText
      ? recentText.split(/\s+/).filter(Boolean).length
      : 0;
    if (wordsSinceReset < minWordsForAutocomplete) {
      if (suggestTimerRef.current) window.clearTimeout(suggestTimerRef.current);
      setSuggestion("");
      return;
    }
    if (suggestTimerRef.current) window.clearTimeout(suggestTimerRef.current);
    suggestTimerRef.current = window.setTimeout(() => {
      requestSuggestion(input);
    }, 600);
    return () => {
      if (suggestTimerRef.current) window.clearTimeout(suggestTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    input,
    autocompleteEnabled,
    isAcceptingSuggestion,
    apiUrl,
    apiKey,
    acModel,
    acPrompt,
  ]);

  const handleCopyToClipboard = async () => {
    if (!output || output === "[sending...]" || output.startsWith("[error]"))
      return;

    try {
      await navigator.clipboard.writeText(output);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch (err) {
      // Fallback for older browsers
      const textArea = document.createElement("textarea");
      textArea.value = output;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    }
  };

  return (
    <div className="h-screen w-screen bg-white text-gray-900 antialiased flex flex-col overflow-hidden">
      {/* Top bar with arrow */}
      <div className="relative border-b border-gray-200">
        <button
          onClick={() => setSettingsOpen((v) => !v)}
          className="flex items-center gap-2 px-4 py-3 text-gray-700 hover:text-gray-900 w-full justify-center"
          aria-expanded={settingsOpen}
          aria-controls="settings-panel"
        >
          <motion.span
            animate={{ rotate: settingsOpen ? 180 : 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 20 }}
            className="inline-flex"
          >
            <ChevronDown className="h-5 w-5 text-gray-500" />
          </motion.span>
          <span className="sr-only">Toggle settings</span>
        </button>

        <AnimatePresence initial={false}>
          {settingsOpen && (
            <motion.div
              id="settings-panel"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: "tween", duration: 0.25 }}
              className="overflow-hidden border-t border-gray-200 bg-gray-50/70"
            >
              <div className="mx-auto max-w-6xl px-4 py-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Autocomplete toggle */}
                <label className="flex items-center gap-3 p-3 rounded-2xl bg-white border border-gray-200 shadow-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300"
                    checked={autocompleteEnabled}
                    onChange={(e) => setAutocompleteEnabled(e.target.checked)}
                  />
                  <span className="text-sm">Enable autocomplete</span>
                </label>

                {/* API URL */}
                <div className="p-3 rounded-2xl bg-white border border-gray-200 shadow-sm">
                  <label className="block text-sm mb-1">API URL</label>
                  <input
                    type="text"
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                    placeholder="https://openrouter.ai/api/v1/chat/completions"
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  />
                </div>

                {/* API Key */}
                <div className="p-3 rounded-2xl bg-white border border-gray-200 shadow-sm">
                  <label className="block text-sm mb-1">API Key</label>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  />
                </div>

                {/* Model */}
                <div className="p-3 rounded-2xl bg-white border border-gray-200 shadow-sm">
                  <label className="block text-sm mb-1">Model</label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="z-ai/glm-4.5-air:free"
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  />
                </div>

                {/* System prompt */}
                <div className="p-3 rounded-2xl bg-white border border-gray-200 shadow-sm md:col-span-2">
                  <label className="block text-sm mb-1">System prompt</label>
                  <input
                    type="text"
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    placeholder="System prompt"
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  />
                </div>

                {/* Autocomplete model */}
                <div className="p-3 rounded-2xl bg-white border border-gray-200 shadow-sm">
                  <label className="block text-sm mb-1">
                    Autocomplete model
                  </label>
                  <input
                    type="text"
                    value={acModel}
                    onChange={(e) => setAcModel(e.target.value)}
                    placeholder="z-ai/glm-4.5-air:free"
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  />
                </div>

                {/* Autocomplete prompt */}
                <div className="p-3 rounded-2xl bg-white border border-gray-200 shadow-sm md:col-span-2">
                  <label className="block text-sm mb-1">
                    Autocomplete prompt
                  </label>
                  <input
                    type="text"
                    value={acPrompt}
                    onChange={(e) => setAcPrompt(e.target.value)}
                    placeholder="Autocomplete prompt"
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Main split area */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 overflow-hidden">
        {/* Left: input */}
        <div className="relative border-r border-gray-200 bg-white">
          <div className="relative h-full w-full">
            <textarea
              ref={ghostInputRef}
              readOnly
              value={
                autocompleteEnabled && suggestion ? input + suggestion : ""
              }
              className="absolute inset-0 h-full w-full resize-none p-5 pr-16 text-base leading-6 bg-transparent text-gray-400 focus:outline-none pointer-events-none"
              tabIndex={-1}
            />
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                // Only clear suggestion if not accepting one (to avoid clearing during acceptSuggestion)
                if (!isAcceptingSuggestion) {
                  setSuggestion("");
                }
              }}
              onScroll={(e) => {
                if (ghostInputRef.current) {
                  ghostInputRef.current.scrollTop = e.currentTarget.scrollTop;
                  ghostInputRef.current.scrollLeft = e.currentTarget.scrollLeft;
                }
              }}
              onKeyDown={onKeyDown}
              placeholder="Type here..."
              className="absolute inset-0 h-full w-full resize-none p-5 pr-16 text-base leading-6 bg-transparent text-gray-900 focus:outline-none caret-gray-700"
            />
          </div>

          {/* Airplane send button in bottom-right */}
          <div className="pointer-events-none absolute bottom-4 right-4">
            <button
              onClick={handleSend}
              disabled={!input.trim()}
              className="pointer-events-auto inline-flex items-center gap-2 rounded-2xl border border-gray-300 bg-white px-4 py-2 shadow-sm hover:shadow-md disabled:opacity-50"
              aria-label="Send"
            >
              <Send className="h-4 w-4" />
              <span className="text-sm">Send</span>
            </button>
          </div>

          {/* Subtle helpers */}
          <div className="absolute left-5 bottom-4 text-xs text-gray-400 select-none">
            Press Ctrl/⌘ + Enter • Tab or Ctrl/⌘ + G to accept suggestion
          </div>
        </div>

        {/* Right: output */}
        <div className="relative">
          <div className="h-full w-full p-5 overflow-auto">
            {output &&
            output !== "[sending...]" &&
            !output.startsWith("[error]") ? (
              <div className="prose prose-sm max-w-none text-base leading-6 text-gray-800">
                <ReactMarkdown>{output}</ReactMarkdown>
              </div>
            ) : (
              <pre className="whitespace-pre-wrap text-base leading-6 text-gray-800">
                {output || "The response will be here..."}
              </pre>
            )}
          </div>

          {/* Copy button in bottom-right corner */}
          {output &&
            output !== "[sending...]" &&
            !output.startsWith("[error]") && (
              <div className="pointer-events-none absolute bottom-4 right-4">
                <button
                  onClick={handleCopyToClipboard}
                  className="pointer-events-auto inline-flex items-center gap-2 rounded-2xl border border-gray-300 bg-white px-4 py-2 shadow-sm hover:shadow-md transition-all duration-200"
                  aria-label="Copy to clipboard"
                >
                  <Copy className="h-4 w-4" />
                  <span className="text-sm">
                    {copySuccess ? "Copied!" : "Copy"}
                  </span>
                </button>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
