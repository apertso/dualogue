// Invoke wrapper that works in both Tauri and web environments
export async function invoke<T = any>(
  cmd: string,
  args?: Record<string, any>
): Promise<T> {
  if ("TAURI_INTERNALS__" in window) {
    // Running in Tauri app - use native invoke
    const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
    return tauriInvoke(cmd, args);
  } else {
    // Running as web app - use HTTP calls
    return webInvoke<T>(cmd, args);
  }
}

async function webInvoke<T = any>(
  cmd: string,
  args?: Record<string, any>
): Promise<T> {
  switch (cmd) {
    case "load_settings": {
      const settings = localStorage.getItem("app_settings");
      return (settings ? JSON.parse(settings) : {}) as T;
    }

    case "save_settings": {
      localStorage.setItem(
        "app_settings",
        JSON.stringify(args?.settings || {})
      );
      return undefined as T;
    }

    case "load_preset": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings ? JSON.parse(settings) : { presets: [] };
      const presetIndex = args?.preset_index || 0;
      return (parsed.presets?.[presetIndex] || null) as T;
    }

    case "save_preset": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings ? JSON.parse(settings) : { presets: [] };
      const presetIndex = args?.preset_index || 0;
      if (!parsed.presets) parsed.presets = [];
      parsed.presets[presetIndex] = args?.preset;
      localStorage.setItem("app_settings", JSON.stringify(parsed));
      return undefined as T;
    }

    case "delete_preset": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings ? JSON.parse(settings) : { presets: [] };
      const presetIndex = args?.preset_index || 0;
      if (parsed.presets && parsed.presets[presetIndex]) {
        parsed.presets[presetIndex] = {
          name: null,
          api_url: "",
          api_key: "",
          model: "",
          system_prompt: "",
          preprocessor: "",
          postprocessor: "",
        };
        if (parsed.current_preset === presetIndex) {
          parsed.current_preset = 0;
        }
      }
      localStorage.setItem("app_settings", JSON.stringify(parsed));
      return undefined as T;
    }

    case "switch_preset": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings ? JSON.parse(settings) : { presets: [] };
      const presetIndex = args?.preset_index || 0;
      const oldPreset = parsed.current_preset || 0;
      if (presetIndex < (parsed.presets?.length || 0)) {
        parsed.current_preset = presetIndex;
        localStorage.setItem("app_settings", JSON.stringify(parsed));
        return oldPreset as T;
      }
      return null as T;
    }

    case "load_preset_data": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings
        ? JSON.parse(settings)
        : { preset_inputs: [], preset_outputs: [] };
      const presetIndex = args?.preset_index || 0;
      const input = parsed.preset_inputs?.[presetIndex] || "";
      const output = parsed.preset_outputs?.[presetIndex] || "";
      return [input, output] as T;
    }

    case "save_preset_data": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings
        ? JSON.parse(settings)
        : { preset_inputs: [], preset_outputs: [] };
      const presetIndex = args?.preset_index || 0;
      if (!parsed.preset_inputs) parsed.preset_inputs = [];
      if (!parsed.preset_outputs) parsed.preset_outputs = [];
      parsed.preset_inputs[presetIndex] = args?.input || "";
      parsed.preset_outputs[presetIndex] = args?.output || "";
      localStorage.setItem("app_settings", JSON.stringify(parsed));
      return undefined as T;
    }

    case "save_attached_files": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings
        ? JSON.parse(settings)
        : { preset_attached_files: [] };
      const presetIndex = args?.preset_index || 0;
      if (!parsed.preset_attached_files) parsed.preset_attached_files = [];
      parsed.preset_attached_files[presetIndex] = args?.files || [];
      localStorage.setItem("app_settings", JSON.stringify(parsed));
      return undefined as T;
    }

    case "load_attached_files": {
      const settings = localStorage.getItem("app_settings");
      const parsed = settings
        ? JSON.parse(settings)
        : { preset_attached_files: [] };
      const presetIndex = args?.preset_index || 0;
      return (parsed.preset_attached_files?.[presetIndex] || []) as T;
    }

    case "read_file_content": {
      throw new Error("File reading is not supported in web mode");
    }

    case "process_text": {
      const { apiUrl, apiKey, model, prompt, userText } = args?.payload || {};

      if (!apiUrl || !apiKey) {
        throw new Error("API URL and API key are required");
      }

      const messages = [
        { role: "system", content: prompt },
        { role: "user", content: userText },
      ];

      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
        }),
      });

      if (!response.ok) {
        throw new Error(
          `API request failed: ${response.status} ${response.statusText}`
        );
      }

      const data = await response.json();
      return data.choices?.[0]?.message?.content || "";
    }

    default:
      throw new Error(`Unknown command: ${cmd}`);
  }
}
