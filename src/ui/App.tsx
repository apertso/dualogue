import React, { useState, useRef, useEffect, ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Copy, Settings, X, Paperclip } from "lucide-react";
import { invoke } from "../invoke";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";

interface Preset {
  name?: string;
  api_url: string;
  api_key: string;
  model: string;
  system_prompt: string;
  preprocessor: string;
  postprocessor: string;
}

interface Settings {
  presets: Preset[];
  current_preset: number;
  preset_inputs: string[];
  preset_outputs: string[];
}

interface SlidePanelProps {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode;
  closeAriaLabel: string;
  children: ReactNode;
  contentClassName?: string;
}

const SlidePanel = ({
  isOpen,
  onClose,
  title,
  closeAriaLabel,
  children,
  contentClassName = "flex-1 overflow-auto p-4 space-y-4",
}: SlidePanelProps) => (
  <AnimatePresence>
    {isOpen && (
      <>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/50 z-40"
          onClick={onClose}
        />
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "tween", duration: 0.3 }}
          className="fixed top-0 right-0 h-full w-full max-w-sm bg-white shadow-xl z-50 flex flex-col"
        >
          <div className="flex items-center justify-between p-4 border-b border-gray-200">
            <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
            <button
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-gray-100 transition-colors"
              aria-label={closeAriaLabel}
            >
              <X className="h-5 w-5 text-gray-500" />
            </button>
          </div>
          <div className={contentClassName}>{children}</div>
        </motion.div>
      </>
    )}
  </AnimatePresence>
);

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const ConfirmModal = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmModalProps) => (
  <AnimatePresence>
    {open && (
      <>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/50 z-50"
          onClick={onCancel}
        />
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.95, opacity: 0 }}
          transition={{ type: "tween", duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
            <div className="mt-2 text-sm text-gray-600">{description}</div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={onCancel}
                className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors"
              >
                {cancelLabel}
              </button>
              <button
                onClick={onConfirm}
                className="rounded-xl bg-red-500 px-4 py-2 text-sm font-medium text-white hover:bg-red-600 transition-colors"
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        </motion.div>
      </>
    )}
  </AnimatePresence>
);

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [copySuccess, setCopySuccess] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copySourcePreset, setCopySourcePreset] = useState(0);
  const [copyTargetPreset, setCopyTargetPreset] = useState(0);
  const [showOverwriteModal, setShowOverwriteModal] = useState(false);
  const [pendingCopy, setPendingCopy] = useState<{
    source: number;
    target: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Presets system
  const [presets, setPresets] = useState<Preset[]>([]);
  const [currentPreset, setCurrentPreset] = useState(0);
  const [presetInputs, setPresetInputs] = useState<string[]>([]);
  const [presetOutputs, setPresetOutputs] = useState<string[]>([]);
  const [attachedFiles, setAttachedFiles] = useState<string[]>([]);
  const [webModeFiles, setWebModeFiles] = useState<Map<string, File>>(
    new Map()
  );

  // Current preset settings (for editing)
  const [currentPresetSettings, setCurrentPresetSettings] = useState<Preset>({
    name: "",
    api_url: "",
    api_key: "",
    model: "",
    system_prompt: "",
    preprocessor: "",
    postprocessor: "",
  });

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  // Focus textarea on mount for blinking caret
  useEffect(() => {
    inputRef.current?.focus();
    // Load settings from backend
    (async () => {
      try {
        const s = (await invoke("load_settings")) as Settings;
        if (s) {
          setPresets(s.presets || []);
          setCurrentPreset(s.current_preset || 0);
          setPresetInputs(s.preset_inputs || []);
          setPresetOutputs(s.preset_outputs || []);

          // Load current preset data
          if (s.current_preset < (s.preset_inputs?.length || 0)) {
            setInput(s.preset_inputs[s.current_preset] || "");
          }
          if (s.current_preset < (s.preset_outputs?.length || 0)) {
            setOutput(s.preset_outputs[s.current_preset] || "");
          }

          // Load current preset settings
          if (s.presets?.[s.current_preset]) {
            setCurrentPresetSettings(s.presets[s.current_preset]);
          }

          // Load attached files for current preset
          const files = (await invoke("load_attached_files", {
            preset_index: s.current_preset || 0,
          })) as string[];
          setAttachedFiles(files || []);
        }
      } catch (e) {
        // no-op
      }
    })();
  }, []);

  // Save current preset data when input/output changes
  const saveCurrentPresetData = async () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        await invoke("save_preset_data", {
          preset_index: currentPreset,
          input,
          output,
        });
      } catch (e) {
        // no-op
      }
    }, 600);
  };

  useEffect(() => {
    saveCurrentPresetData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, output, currentPreset]);

  // Save attached files when they change
  useEffect(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        await invoke("save_attached_files", {
          preset_index: currentPreset,
          files: attachedFiles,
        });
      } catch (e) {
        // no-op
      }
    }, 600);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachedFiles, currentPreset]);

  // Load current preset settings when preset changes (always keep settings in sync)
  useEffect(() => {
    const loadCurrentPresetSettings = async () => {
      try {
        const preset = await invoke<Preset | null>("load_preset", {
          preset_index: currentPreset,
        });
        if (preset) {
          setCurrentPresetSettings(preset);
        } else {
          // Empty preset
          setCurrentPresetSettings({
            name: "",
            api_url: "",
            api_key: "",
            model: "",
            system_prompt: "",
            preprocessor: "",
            postprocessor: "",
          });
        }
      } catch (e) {
        // no-op
      }
    };

    loadCurrentPresetSettings();
  }, [currentPreset]);

  // Save current preset settings when they change
  const saveCurrentPresetSettings = async () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        await invoke("save_preset", {
          preset_index: currentPreset,
          preset: currentPresetSettings,
        });
        // Update presets array
        const newPresets = [...presets];
        newPresets[currentPreset] = currentPresetSettings;
        setPresets(newPresets);
      } catch (e) {
        // no-op
      }
    }, 600);
  };

  useEffect(() => {
    if (settingsOpen) {
      saveCurrentPresetSettings();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPresetSettings]);

  // Function to switch presets
  const switchToPreset = async (presetIndex: number) => {
    if (presetIndex < 0 || presetIndex >= 10) return; // Always allow switching to any of 10 presets

    // Save current preset data
    await invoke("save_preset_data", {
      preset_index: currentPreset,
      input,
      output,
    });

    // Save current attached files
    await invoke("save_attached_files", {
      preset_index: currentPreset,
      files: attachedFiles,
    });

    // Switch preset
    await invoke("switch_preset", { preset_index: presetIndex });

    // Load new preset data
    const data = await invoke<[string, string]>("load_preset_data", {
      preset_index: presetIndex,
    });

    setInput(data[0] || "");
    setOutput(data[1] || "");

    // Load attached files for new preset
    const files = (await invoke("load_attached_files", {
      preset_index: presetIndex,
    })) as string[];
    setAttachedFiles(files || []);

    // Очистить File объекты при смене пресета (веб-режим)
    setWebModeFiles(new Map());

    // Load preset settings
    const preset = await invoke<Preset | null>("load_preset", {
      preset_index: presetIndex,
    });
    if (preset) {
      setCurrentPresetSettings(preset);
      // Update presets array
      const newPresets = [...presets];
      newPresets[presetIndex] = preset;
      setPresets(newPresets);
    }

    setCurrentPreset(presetIndex);
  };

  // Handle keyboard events for closing slider and preset switching
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showOverwriteModal) {
          e.preventDefault();
          setShowOverwriteModal(false);
          setPendingCopy(null);
          return;
        }
        if (copyOpen) {
          e.preventDefault();
          setCopyOpen(false);
          setPendingCopy(null);
          return;
        }
        if (settingsOpen) {
          e.preventDefault();
          setSettingsOpen(false);
          return;
        }
      }

      // Copy result with Ctrl+Shift+C
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "c"
      ) {
        e.preventDefault();
        handleCopyToClipboard();
        return;
      }

      // Preset switching with Ctrl+number
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        const num = parseInt(e.key);
        if (num >= 1 && num <= 9) {
          e.preventDefault();
          switchToPreset(num - 1); // 1->0, 2->1, ..., 9->8
        } else if (e.key === "0") {
          e.preventDefault();
          switchToPreset(9); // 0->9
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [settingsOpen, copyOpen, showOverwriteModal, switchToPreset]);

  const handleSend = async () => {
    if (!input.trim() && attachedFiles.length === 0) return;
    setOutput("[sending...]");
    try {
      // Read attached file contents
      let fileContents = "";
      if (attachedFiles.length > 0) {
        if ("TAURI_INTERNALS__" in window) {
          // Tauri режим: читаем файлы с диска
          const fileReadPromises = attachedFiles.map(async (filePath) => {
            try {
              const content = (await invoke("read_file_content", {
                path: filePath,
              })) as string;
              return `\n\n--- File: ${filePath} ---\n${content}`;
            } catch (e) {
              return `\n\n--- File: ${filePath} ---\n[Error reading file: ${e}]`;
            }
          });
          const contents = await Promise.all(fileReadPromises);
          fileContents = contents.join("");
        } else {
          // Веб режим: читаем File объекты
          const fileReadPromises = attachedFiles.map(async (fileName) => {
            const file = webModeFiles.get(fileName);
            if (!file) {
              return `\n\n--- File: ${fileName} ---\n[Error: File not found]`;
            }
            try {
              const content = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = (e) => resolve(e.target?.result as string);
                reader.onerror = (e) => reject(e);
                reader.readAsText(file);
              });
              return `\n\n--- File: ${fileName} ---\n${content}`;
            } catch (e) {
              return `\n\n--- File: ${fileName} ---\n[Error reading file: ${e}]`;
            }
          });
          const contents = await Promise.all(fileReadPromises);
          fileContents = contents.join("");
        }
      }

      // Combine input with file contents
      const combinedInput = input + fileContents;

      // Apply preprocessor to input
      let processedInput = combinedInput;
      if (currentPresetSettings.preprocessor) {
        processedInput = currentPresetSettings.preprocessor.replace(
          "{user_text}",
          combinedInput
        );
      }

      const result = (await invoke("process_text", {
        payload: {
          apiUrl:
            currentPresetSettings.api_url ||
            "https://openrouter.ai/api/v1/chat/completions",
          apiKey: currentPresetSettings.api_key,
          model: currentPresetSettings.model || "z-ai/glm-4.5-air:free",
          prompt:
            currentPresetSettings.system_prompt ||
            "Перепиши текст кратко и ясно, сохрани смысл.",
          userText: processedInput,
        },
      })) as string;

      // Apply postprocessor to result
      let processedResult = result?.trim() || "";
      if (currentPresetSettings.postprocessor) {
        processedResult = currentPresetSettings.postprocessor.replace(
          "{response}",
          processedResult
        );
      }

      setOutput(processedResult);
    } catch (e: any) {
      setOutput(`[error] ${e?.toString?.() || "unknown"}`);
    }
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl/Cmd + Enter => process
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "enter") {
      e.preventDefault();
      handleSend();
      return;
    }
  };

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

  const isPresetEmpty = (index: number) => {
    const preset = presets[index];
    const hasSettings = !!(
      preset &&
      (preset.name ||
        preset.api_url ||
        preset.api_key ||
        preset.model ||
        preset.system_prompt ||
        preset.preprocessor ||
        preset.postprocessor)
    );
    const inputValue = presetInputs[index] || "";
    const outputValue = presetOutputs[index] || "";
    return !hasSettings && !inputValue && !outputValue;
  };

  // Helper function to determine preset color
  const getPresetColor = (index: number) => {
    if (index === currentPreset) {
      return "bg-blue-500 text-white"; // Selected (always blue)
    }
    const preset = presets[index];
    if (
      !preset ||
      (!preset.name &&
        !preset.api_url &&
        !preset.api_key &&
        !preset.model &&
        !preset.system_prompt)
    ) {
      return "bg-gray-200 text-gray-500"; // Not set
    }
    return "bg-white text-gray-900 border border-gray-300"; // Set but not selected
  };

  // Helper function to get preset display text
  const getPresetDisplayText = (index: number) => {
    const preset = presets[index];
    const num = index === 9 ? 0 : index + 1; // 0->1, 1->2, ..., 8->9, 9->0
    const name = preset?.name;
    return name ? `${num} ${name.substring(0, 12)}` : num.toString();
  };

  const openCopyPanel = () => {
    const emptyTarget = Array.from({ length: 10 }, (_, i) => i).find(
      (i) => i !== currentPreset && isPresetEmpty(i)
    );
    const fallbackTarget = (currentPreset + 1) % 10;
    setCopySourcePreset(currentPreset);
    setCopyTargetPreset(
      emptyTarget !== undefined ? emptyTarget : fallbackTarget
    );
    setCopyOpen(true);
  };

  const closeCopyPanel = () => {
    setCopyOpen(false);
    setPendingCopy(null);
    setShowOverwriteModal(false);
  };

  const performCopy = async (source: number, target: number) => {
    try {
      const [preset, data] = await Promise.all([
        invoke<Preset | null>("load_preset", { preset_index: source }),
        invoke<[string, string]>("load_preset_data", { preset_index: source }),
      ]);
      const sourcePreset: Preset = preset || {
        name: "",
        api_url: "",
        api_key: "",
        model: "",
        system_prompt: "",
        preprocessor: "",
        postprocessor: "",
      };
      const sourceInput = data?.[0] || "";
      const sourceOutput = data?.[1] || "";
      await invoke("save_preset", {
        preset_index: target,
        preset: sourcePreset,
      });
      await invoke("save_preset_data", {
        preset_index: target,
        input: sourceInput,
        output: sourceOutput,
      });
      setPresets((prev) => {
        const next = [...prev];
        next[target] = sourcePreset;
        return next;
      });
      setPresetInputs((prev) => {
        const next = [...prev];
        next[target] = sourceInput;
        return next;
      });
      setPresetOutputs((prev) => {
        const next = [...prev];
        next[target] = sourceOutput;
        return next;
      });
      if (target === currentPreset) {
        setCurrentPresetSettings(sourcePreset);
        setInput(sourceInput);
        setOutput(sourceOutput);
      }
      setCopyOpen(false);
      setShowOverwriteModal(false);
      setPendingCopy(null);
    } catch (e) {
      setShowOverwriteModal(false);
      setPendingCopy(null);
    }
  };

  const startCopy = () => {
    if (copySourcePreset === copyTargetPreset) return;
    if (isPresetEmpty(copyTargetPreset)) {
      performCopy(copySourcePreset, copyTargetPreset);
      return;
    }
    setPendingCopy({ source: copySourcePreset, target: copyTargetPreset });
    setShowOverwriteModal(true);
  };

  const pendingTargetLabel = pendingCopy
    ? getPresetDisplayText(pendingCopy.target)
    : "";

  // Проверка, является ли файл не бинарным по расширению
  const isNonBinaryFile = (filePath: string): boolean => {
    const textExtensions = [
      ".txt",
      ".md",
      ".js",
      ".jsx",
      ".ts",
      ".tsx",
      ".json",
      ".html",
      ".css",
      ".scss",
      ".py",
      ".java",
      ".c",
      ".cpp",
      ".h",
      ".hpp",
      ".rs",
      ".go",
      ".rb",
      ".php",
      ".xml",
      ".yml",
      ".yaml",
      ".toml",
      ".ini",
      ".conf",
      ".log",
      ".csv",
      ".sh",
      ".bash",
      ".ps1",
      ".bat",
      ".cmd",
      ".sql",
      ".r",
      ".swift",
      ".kt",
      ".scala",
      ".clj",
      ".ex",
      ".exs",
      ".erl",
      ".hrl",
      ".fs",
      ".fsx",
      ".ml",
      ".vim",
      ".lua",
      ".pl",
      ".pm",
      ".tcl",
      ".awk",
      ".sed",
      ".diff",
      ".patch",
    ];
    const lowerPath = filePath.toLowerCase();
    return textExtensions.some((ext) => lowerPath.endsWith(ext));
  };

  // Открыть диалог выбора файлов
  const handleOpenFilePicker = async () => {
    try {
      if ("TAURI_INTERNALS__" in window) {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const selected = await open({
          multiple: true,
          title: "Select files to attach",
        });

        if (selected) {
          const files = Array.isArray(selected) ? selected : [selected];
          const validFiles = files.filter(isNonBinaryFile);

          if (validFiles.length < files.length) {
            console.warn(
              `Skipped ${files.length - validFiles.length} binary file(s)`
            );
          }

          setAttachedFiles((prev) => {
            const combined = [...prev, ...validFiles];
            return Array.from(new Set(combined));
          });
        }
      } else {
        // Веб-режим: используем скрытый input
        fileInputRef.current?.click();
      }
    } catch (e) {
      console.error("Error opening file picker:", e);
    }
  };

  // Обработчик для веб-режима (input file)
  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const validFiles = files.filter((file) => isNonBinaryFile(file.name));

    if (validFiles.length < files.length) {
      console.warn(
        `Skipped ${files.length - validFiles.length} binary file(s)`
      );
    }

    // В веб-режиме сохраняем File объекты
    setWebModeFiles((prev) => {
      const newMap = new Map(prev);
      validFiles.forEach((file) => {
        newMap.set(file.name, file);
      });
      return newMap;
    });

    setAttachedFiles((prev) => {
      const combined = [...prev, ...validFiles.map((f) => f.name)];
      return Array.from(new Set(combined));
    });

    // Сброс input для возможности выбрать тот же файл снова
    if (e.target) {
      e.target.value = "";
    }
  };

  // Обработчики drag-and-drop
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    try {
      const items = e.dataTransfer.items;
      const fileNames: string[] = [];
      const webFiles: File[] = [];

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === "file") {
          const file = item.getAsFile();
          if (file) {
            if ("TAURI_INTERNALS__" in window) {
              // Tauri режим: используем полный путь
              const path = (file as any).path;
              if (path && isNonBinaryFile(path)) {
                fileNames.push(path);
              }
            } else {
              // Веб режим: сохраняем File объект
              if (isNonBinaryFile(file.name)) {
                fileNames.push(file.name);
                webFiles.push(file);
              }
            }
          }
        }
      }

      if (fileNames.length > 0) {
        // В веб-режиме сохраняем File объекты
        if (!("TAURI_INTERNALS__" in window)) {
          setWebModeFiles((prev) => {
            const newMap = new Map(prev);
            webFiles.forEach((file) => {
              newMap.set(file.name, file);
            });
            return newMap;
          });
        }

        setAttachedFiles((prev) => {
          const combined = [...prev, ...fileNames];
          return Array.from(new Set(combined));
        });
      }
    } catch (e) {
      console.error("Error handling file drop:", e);
    }
  };

  const removeAttachedFile = (filePath: string) => {
    setAttachedFiles((prev) => prev.filter((f) => f !== filePath));
    // Также удаляем из веб-режима File объектов
    setWebModeFiles((prev) => {
      const newMap = new Map(prev);
      newMap.delete(filePath);
      return newMap;
    });
  };

  const getFileName = (filePath: string): string => {
    return filePath.split(/[\\/]/).pop() || filePath;
  };

  return (
    <div
      className="h-screen w-screen bg-white text-gray-900 antialiased flex flex-col overflow-hidden"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Скрытый input для веб-режима */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".txt,.md,.js,.jsx,.ts,.tsx,.json,.html,.css,.scss,.py,.java,.c,.cpp,.h,.hpp,.rs,.go,.rb,.php,.xml,.yml,.yaml,.toml,.ini,.conf,.log,.csv,.sh,.bash,.ps1,.bat,.cmd,.sql,.r,.swift,.kt,.scala,.clj,.ex,.exs,.erl,.hrl,.fs,.fsx,.ml,.vim,.lua,.pl,.pm,.tcl,.awk,.sed,.diff,.patch"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Drag overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 bg-blue-500/20 backdrop-blur-sm flex items-center justify-center pointer-events-none">
          <div className="bg-white rounded-2xl shadow-2xl px-8 py-6 border-2 border-blue-500 border-dashed">
            <div className="flex items-center gap-3 text-blue-600">
              <Paperclip className="h-8 w-8" />
              <span className="text-xl font-medium">
                Drop files here to attach
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Preset selector */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-gray-200 bg-gray-50">
        <div className="flex items-center gap-1">
          {Array.from({ length: 10 }, (_, i) => {
            const displayNum = i + 1; // 1,2,3,4,5,6,7,8,9,10 but we want 1,2,3,4,5,6,7,8,9,0
            const actualNum = displayNum === 10 ? 0 : displayNum; // 10 -> 0
            const presetIndex = actualNum === 0 ? 9 : actualNum - 1; // 1->0, 2->1, ..., 9->8, 0->9
            return (
              <button
                key={presetIndex}
                onClick={() => switchToPreset(presetIndex)}
                className={`px-3 py-1 rounded text-sm font-medium transition-colors ${getPresetColor(
                  presetIndex
                )}`}
                title={`Preset ${actualNum}`}
              >
                {getPresetDisplayText(presetIndex)}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={openCopyPanel}
            className="p-2 rounded-lg hover:bg-gray-200 transition-colors"
            aria-label="Copy preset"
          >
            <Copy className="h-5 w-5 text-gray-600" />
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="p-2 rounded-lg hover:bg-gray-200 transition-colors"
            aria-label="Settings"
          >
            <Settings className="h-5 w-5 text-gray-600" />
          </button>
        </div>
      </div>

      {/* Keyboard shortcut hint */}
      <div className="px-4 py-1 text-xs text-gray-500 text-left bg-gray-50 border-b border-gray-200">
        Press Ctrl/⌘ + 0-9 to switch presets
      </div>

      {/* Main split area */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 overflow-hidden">
        {/* Left: input */}
        <div className="relative border-r border-gray-200 bg-white">
          <div className="relative h-full w-full">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Type here..."
              className="absolute inset-0 h-full w-full resize-none p-5 pr-16 pb-32 text-base leading-6 bg-transparent text-gray-900 focus:outline-none caret-gray-700"
            />
          </div>

          {/* Attachment strip */}
          {attachedFiles.length > 0 && (
            <div className="absolute bottom-16 left-5 right-5 pointer-events-none">
              <div className="pointer-events-auto bg-white/95 backdrop-blur-sm rounded-xl border border-gray-200 shadow-lg p-3 max-h-24 overflow-y-auto">
                <div className="flex flex-wrap gap-2">
                  {attachedFiles.map((filePath, index) => (
                    <div
                      key={index}
                      className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-700 rounded-lg px-2.5 py-1 text-xs border border-blue-200"
                      title={filePath}
                    >
                      <Paperclip className="h-3 w-3" />
                      <span className="max-w-[120px] truncate">
                        {getFileName(filePath)}
                      </span>
                      <button
                        onClick={() => removeAttachedFile(filePath)}
                        className="hover:bg-blue-100 rounded p-0.5 transition-colors"
                        aria-label="Remove file"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Input panel controls - positioned within the left section */}
          <div className="absolute bottom-4 left-5 flex items-center gap-2 pointer-events-none">
            <button
              onClick={handleOpenFilePicker}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white/95 backdrop-blur-sm px-3 py-1.5 text-xs hover:bg-gray-50 transition-colors"
              aria-label="Attach file"
            >
              <Paperclip className="h-3.5 w-3.5" />
              <span>Attach</span>
            </button>
            <div className="inline-block bg-white/90 backdrop-blur-sm px-2 py-1 rounded-lg shadow-sm">
              <div className="text-xs text-gray-500 select-none">
                Press Ctrl/⌘ + Enter
              </div>
            </div>
          </div>

          <div className="absolute bottom-4 right-5 pointer-events-none">
            <button
              onClick={handleSend}
              disabled={!input.trim() && attachedFiles.length === 0}
              className="pointer-events-auto inline-flex items-center gap-2 rounded-2xl border border-gray-300 bg-white/95 backdrop-blur-sm px-4 py-2 shadow-lg hover:shadow-xl disabled:opacity-50 transition-all duration-200"
              aria-label="Send"
            >
              <Send className="h-4 w-4" />
              <span className="text-sm">Send</span>
            </button>
          </div>
        </div>

        {/* Right: output */}
        <div className="relative overflow-hidden">
          <div className="h-full w-full p-5 pb-20 overflow-auto">
            {output &&
            output !== "[sending...]" &&
            !output.startsWith("[error]") ? (
              <div className="prose prose-sm max-w-none text-base leading-6 text-gray-800 prose-table:table-auto prose-th:border prose-th:border-gray-300 prose-th:bg-gray-50 prose-th:px-4 prose-th:py-2 prose-th:text-left prose-th:font-semibold prose-td:border prose-td:border-gray-300 prose-td:px-4 prose-td:py-2">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  rehypePlugins={[rehypeRaw]}
                >
                  {output}
                </ReactMarkdown>
              </div>
            ) : (
              <pre className="whitespace-pre-wrap text-base leading-6 text-gray-800">
                {output || "The response will be here..."}
              </pre>
            )}
          </div>

          {/* Output panel controls - positioned within the right section */}
          <div className="absolute bottom-4 left-5 pointer-events-none">
            <div className="inline-block bg-white/90 backdrop-blur-sm px-2 py-1 rounded-lg shadow-sm">
              <div className="text-xs text-gray-500 select-none">
                Press Ctrl/⌘+Shift+C
              </div>
            </div>
          </div>

          {output &&
            output !== "[sending...]" &&
            !output.startsWith("[error]") && (
              <div className="absolute bottom-4 right-5 pointer-events-none">
                <button
                  onClick={handleCopyToClipboard}
                  className="pointer-events-auto inline-flex items-center gap-2 rounded-2xl border border-gray-300 bg-white/95 backdrop-blur-sm px-4 py-2 shadow-lg hover:shadow-xl transition-all duration-200"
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

      <SlidePanel
        isOpen={copyOpen}
        onClose={closeCopyPanel}
        title="Copy Preset"
        closeAriaLabel="Close copy presets"
      >
        <div className="text-sm text-gray-600">
          Choose a source preset to copy from and a target preset to overwrite.
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <div className="text-sm font-medium mb-3 text-gray-700">
            Source preset
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 10 }, (_, i) => {
              const isSelected = copySourcePreset === i;
              return (
                <label
                  key={`copy-source-${i}`}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-sm cursor-pointer transition-colors ${
                    isSelected
                      ? "border-blue-500 bg-blue-50"
                      : "border-gray-300 hover:border-gray-400"
                  }`}
                >
                  <input
                    type="radio"
                    name="copy-source"
                    value={i}
                    checked={isSelected}
                    onChange={() => setCopySourcePreset(i)}
                    className="sr-only"
                  />
                  <span className="text-gray-700">
                    {getPresetDisplayText(i)}
                  </span>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      isSelected ? "bg-blue-500" : "border border-gray-400"
                    }`}
                  />
                </label>
              );
            })}
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <div className="text-sm font-medium mb-3 text-gray-700">
            Target preset
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 10 }, (_, i) => {
              const isSelected = copyTargetPreset === i;
              const hasData = !isPresetEmpty(i);
              return (
                <label
                  key={`copy-target-${i}`}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-sm cursor-pointer transition-colors ${
                    isSelected
                      ? "border-blue-500 bg-blue-50"
                      : "border-gray-300 hover:border-gray-400"
                  }`}
                >
                  <input
                    type="radio"
                    name="copy-target"
                    value={i}
                    checked={isSelected}
                    onChange={() => setCopyTargetPreset(i)}
                    className="sr-only"
                  />
                  <div className="flex flex-col">
                    <span className="text-gray-700">
                      {getPresetDisplayText(i)}
                    </span>
                    <span
                      className={`text-xs ${
                        hasData ? "text-red-500" : "text-gray-400"
                      }`}
                    >
                      {hasData ? "Existing data" : "Empty preset"}
                    </span>
                  </div>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      isSelected ? "bg-blue-500" : "border border-gray-400"
                    }`}
                  />
                </label>
              );
            })}
          </div>
        </div>

        <button
          onClick={startCopy}
          disabled={copySourcePreset === copyTargetPreset}
          className="w-full rounded-xl bg-blue-500 px-4 py-2 text-sm font-medium text-white hover:bg-blue-600 disabled:opacity-50 transition-colors"
        >
          Copy Preset
        </button>
      </SlidePanel>

      {/* Settings slider */}
      <SlidePanel
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title={`Preset ${
          currentPreset === 9 ? 0 : currentPreset + 1
        } - Settings`}
        closeAriaLabel="Close settings"
      >
        {/* Settings content */}
        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <label className="block text-sm font-medium mb-2 text-gray-700">
            Preset Name (optional, max 12 chars)
          </label>
          <input
            type="text"
            value={currentPresetSettings.name || ""}
            onChange={(e) =>
              setCurrentPresetSettings({
                ...currentPresetSettings,
                name: e.target.value.substring(0, 12),
              })
            }
            placeholder="Enter preset name"
            className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <label className="block text-sm font-medium mb-2 text-gray-700">
            API URL
          </label>
          <input
            type="text"
            value={currentPresetSettings.api_url}
            onChange={(e) =>
              setCurrentPresetSettings({
                ...currentPresetSettings,
                api_url: e.target.value,
              })
            }
            placeholder="https://openrouter.ai/api/v1/chat/completions"
            className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <label className="block text-sm font-medium mb-2 text-gray-700">
            API Key
          </label>
          <input
            type="password"
            value={currentPresetSettings.api_key}
            onChange={(e) =>
              setCurrentPresetSettings({
                ...currentPresetSettings,
                api_key: e.target.value,
              })
            }
            placeholder="sk-..."
            className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <label className="block text-sm font-medium mb-2 text-gray-700">
            Model
          </label>
          <input
            type="text"
            value={currentPresetSettings.model}
            onChange={(e) =>
              setCurrentPresetSettings({
                ...currentPresetSettings,
                model: e.target.value,
              })
            }
            placeholder="z-ai/glm-4.5-air:free"
            className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <label className="block text-sm font-medium mb-2 text-gray-700">
            System prompt
          </label>
          <textarea
            value={currentPresetSettings.system_prompt}
            onChange={(e) =>
              setCurrentPresetSettings({
                ...currentPresetSettings,
                system_prompt: e.target.value,
              })
            }
            placeholder="System prompt"
            rows={4}
            className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none"
          />
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <label className="block text-sm font-medium mb-2 text-gray-700">
            Preprocessor
          </label>
          <textarea
            value={currentPresetSettings.preprocessor}
            onChange={(e) =>
              setCurrentPresetSettings({
                ...currentPresetSettings,
                preprocessor: e.target.value,
              })
            }
            placeholder="Example: <input>{user_text}</input>"
            rows={3}
            className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none"
          />
        </div>

        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 shadow-sm">
          <label className="block text-sm font-medium mb-2 text-gray-700">
            Postprocessor
          </label>
          <textarea
            value={currentPresetSettings.postprocessor}
            onChange={(e) =>
              setCurrentPresetSettings({
                ...currentPresetSettings,
                postprocessor: e.target.value,
              })
            }
            placeholder="Example: <response>{response}</response>"
            rows={3}
            className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-gray-300 resize-none"
          />
        </div>

        <div className="p-3 rounded-2xl bg-red-50 border border-red-200 shadow-sm">
          <button
            onClick={async () => {
              await invoke("delete_preset", {
                preset_index: currentPreset,
              });
              const s = (await invoke("load_settings")) as Settings;
              setPresets(s.presets || []);
              const data = await invoke<[string, string]>("load_preset_data", {
                preset_index: currentPreset,
              });
              setInput(data[0] || "");
              setOutput(data[1] || "");
            }}
            className="w-full px-4 py-2 bg-red-500 text-white rounded-xl text-sm font-medium hover:bg-red-600 transition-colors"
          >
            Delete This Preset
          </button>
        </div>
      </SlidePanel>

      <ConfirmModal
        open={showOverwriteModal}
        title="Overwrite preset?"
        description={
          <>
            <p>
              Preset {pendingTargetLabel} already has data. Copying will
              overwrite existing preset data.
            </p>
            <p className="mt-2">Are you sure you want to continue?</p>
          </>
        }
        confirmLabel="Overwrite"
        cancelLabel="Cancel"
        onConfirm={() => {
          if (!pendingCopy) {
            setShowOverwriteModal(false);
            return;
          }
          performCopy(pendingCopy.source, pendingCopy.target);
        }}
        onCancel={() => {
          setShowOverwriteModal(false);
          setPendingCopy(null);
        }}
      />
    </div>
  );
}
