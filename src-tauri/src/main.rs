#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{env, fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::json;
#[cfg(target_os = "windows")]
use winreg::enums::*;
#[cfg(target_os = "windows")]
use winreg::RegKey;


#[derive(Default, Serialize, Deserialize, Clone)]
struct Preset {
    name: Option<String>,
    api_url: String,
    api_key: String,
    model: String,
    system_prompt: String,
    preprocessor: String,
    postprocessor: String,
}

#[derive(Default, Serialize, Deserialize, Clone)]
struct Settings {
    presets: Vec<Preset>,
    current_preset: usize,
    // Per-preset input/output storage
    preset_inputs: Vec<String>,
    preset_outputs: Vec<String>,
    #[serde(default)]
    preset_attached_files: Vec<Vec<String>>,
}

fn settings_path() -> PathBuf {
    let mut dir = dirs_next::config_dir().unwrap_or_else(|| PathBuf::from("."));
    dir.push("dualogue");
    let _ = fs::create_dir_all(&dir);
    dir.push("settings.json");
    dir
}

fn load_settings_inner() -> Settings {
    let path = settings_path();
    if let Ok(s) = fs::read_to_string(&path) {
        // Try to load as new preset-based settings
        if let Ok(mut cfg) = serde_json::from_str::<Settings>(&s) {
            // Ensure we have at least 10 presets (0-9)
            while cfg.presets.len() < 10 {
                cfg.presets.push(Preset::default());
                cfg.preset_inputs.push(String::new());
                cfg.preset_outputs.push(String::new());
                cfg.preset_attached_files.push(Vec::new());
            }
            // Ensure current_preset is valid
            if cfg.current_preset >= cfg.presets.len() {
                cfg.current_preset = 0;
            }
            return cfg;
        }

        // Try to load as old settings format and migrate
        #[derive(Deserialize)]
        struct OldSettings {
            api_url: String,
            api_key: String,
            model: String,
            system_prompt: String,
        }

        if let Ok(old_cfg) = serde_json::from_str::<OldSettings>(&s) {
            // Migrate old settings to preset 1 (index 0)
            let mut presets = vec![Preset::default(); 10];
            presets[0] = Preset {
                name: Some("Preset 1".to_string()),
                api_url: old_cfg.api_url,
                api_key: old_cfg.api_key,
                model: old_cfg.model,
                system_prompt: old_cfg.system_prompt,
                preprocessor: String::new(),
                postprocessor: String::new(),
            };

            return Settings {
                presets,
                current_preset: 0,
                preset_inputs: vec![String::new(); 10],
                preset_outputs: vec![String::new(); 10],
                preset_attached_files: vec![Vec::new(); 10],
            };
        }
    }

    // Create default settings with 10 empty presets
    let mut presets = vec![Preset::default(); 10];

    // Set up preset 1 with default values
    presets[0] = Preset {
        name: Some("Preset 1".to_string()),
        api_url: env::var("LLM_API_URL").unwrap_or_else(|_| "https://openrouter.ai/api/v1/chat/completions".into()),
        api_key: env::var("OPENROUTER_API_KEY").unwrap_or_default(),
        model: env::var("LLM_MODEL").unwrap_or_else(|_| "z-ai/glm-4.5-air:free".into()),
        system_prompt: env::var("LLM_SYSTEM_PROMPT").unwrap_or_else(|_| "Перепиши текст кратко и ясно, сохрани смысл.".into()),
        preprocessor: String::new(),
        postprocessor: String::new(),
    };

    Settings {
        presets,
        current_preset: 0,
        preset_inputs: vec![String::new(); 10],
        preset_outputs: vec![String::new(); 10],
        preset_attached_files: vec![Vec::new(); 10],
    }
}

fn save_settings_inner(s: &Settings) {
    if let Ok(txt) = serde_json::to_string_pretty(s) {
        let _ = fs::write(settings_path(), txt);
    }
}

#[cfg(target_os = "windows")]
fn get_system_proxy() -> Option<ureq::Proxy> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(internet_settings) = hkcu.open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings") {
        // Check if proxy is enabled
        let proxy_enable: u32 = internet_settings.get_value("ProxyEnable").unwrap_or(0);
        if proxy_enable == 0 {
            return None;
        }

        // Get proxy server string
        if let Ok(proxy_server) = internet_settings.get_value::<String, _>("ProxyServer") {
            // Parse proxy server string (format: "server:port" or "http=server:port;https=server:port")
            if proxy_server.contains('=') {
                // Multiple protocols format
                let parts: Vec<&str> = proxy_server.split(';').collect();
                for part in parts {
                    if part.starts_with("https=") {
                        let url_str = format!("http://{}", &part[6..]); // Convert to http:// for ureq
                        if let Ok(url) = url::Url::parse(&url_str) {
                            if let Ok(proxy) = ureq::Proxy::new(url) {
                                return Some(proxy);
                            }
                        }
                    } else if part.starts_with("http=") {
                        let url_str = format!("http://{}", &part[5..]);
                        if let Ok(url) = url::Url::parse(&url_str) {
                            if let Ok(proxy) = ureq::Proxy::new(url) {
                                return Some(proxy);
                            }
                        }
                    }
                }
                None
            } else {
                // Single proxy for all protocols
                let url_str = format!("http://{}", proxy_server);
                url::Url::parse(&url_str).ok().and_then(|url| ureq::Proxy::new(url).ok())
            }
        } else {
            None
        }
    } else {
        None
    }
}

#[cfg(not(target_os = "windows"))]
fn get_system_proxy() -> Option<ureq::Proxy> {
    None
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RequestPayload {
    api_url: String,
    api_key: String,
    model: String,
    prompt: String,
    user_text: String,
}


#[tauri::command]
fn load_settings() -> Settings {
    load_settings_inner()
}

#[tauri::command]
fn save_settings(settings: Settings) {
    save_settings_inner(&settings);
}

#[tauri::command]
fn load_preset(preset_index: usize) -> Option<Preset> {
    let settings = load_settings_inner();
    settings.presets.get(preset_index).cloned()
}

#[tauri::command]
fn save_preset(preset_index: usize, preset: Preset) {
    let mut settings = load_settings_inner();
    if preset_index < settings.presets.len() {
        settings.presets[preset_index] = preset;
        save_settings_inner(&settings);
    }
}

#[tauri::command]
fn delete_preset(preset_index: usize) {
    let mut settings = load_settings_inner();
    if preset_index < settings.presets.len() {
        settings.presets[preset_index] = Preset::default();
        // Switch to preset 1 (index 0) if current preset was deleted
        if settings.current_preset == preset_index {
            settings.current_preset = 0;
        }
        save_settings_inner(&settings);
    }
}

#[tauri::command]
fn switch_preset(preset_index: usize) -> Option<usize> {
    let mut settings = load_settings_inner();
    if preset_index < settings.presets.len() {
        let old_preset = settings.current_preset;
        settings.current_preset = preset_index;
        save_settings_inner(&settings);
        Some(old_preset)
    } else {
        None
    }
}

#[tauri::command]
fn load_preset_data(preset_index: usize) -> Option<(String, String)> {
    let settings = load_settings_inner();
    if preset_index < settings.preset_inputs.len() && preset_index < settings.preset_outputs.len() {
        Some((settings.preset_inputs[preset_index].clone(), settings.preset_outputs[preset_index].clone()))
    } else {
        None
    }
}

#[tauri::command]
fn save_preset_data(preset_index: usize, input: String, output: String) {
    let mut settings = load_settings_inner();
    if preset_index < settings.preset_inputs.len() && preset_index < settings.preset_outputs.len() {
        settings.preset_inputs[preset_index] = input;
        settings.preset_outputs[preset_index] = output;
        save_settings_inner(&settings);
    }
}

#[tauri::command]
fn save_attached_files(preset_index: usize, files: Vec<String>) {
    let mut settings = load_settings_inner();
    if preset_index < settings.preset_attached_files.len() {
        settings.preset_attached_files[preset_index] = files;
        save_settings_inner(&settings);
    }
}

#[tauri::command]
fn load_attached_files(preset_index: usize) -> Vec<String> {
    let settings = load_settings_inner();
    if preset_index < settings.preset_attached_files.len() {
        settings.preset_attached_files[preset_index].clone()
    } else {
        Vec::new()
    }
}

#[tauri::command]
fn read_file_content(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn process_text(payload: RequestPayload) -> Result<String, String> {
    let result = tauri::async_runtime::spawn_blocking(move || {
        let req_body = json!({
            "model": payload.model,
            "messages": [
                { "role": "system", "content": payload.prompt },
                { "role": "user", "content": payload.user_text }
            ],
            "temperature": 0.2,
            "max_tokens": 1024
        });
        let payload_string = serde_json::to_string(&req_body).unwrap_or_default();

        let agent = if let Some(proxy) = get_system_proxy() {
            ureq::AgentBuilder::new().proxy(proxy).build()
        } else {
            ureq::Agent::new()
        };

        let resp = agent.post(&payload.api_url)
            .set("Authorization", &format!("Bearer {}", payload.api_key))
            .set("Content-Type", "application/json")
            .set("HTTP-Referer", "http://localhost")
            .set("X-Title", "AI Mirror Editor")
            .send_string(&payload_string);

        match resp {
            Ok(r) => {
                let text = r.into_string().map_err(|e| e.to_string())?;
                match serde_json::from_str::<serde_json::Value>(&text) {
                    Ok(v) => {
                        if let Some(ans) = v
                            .get("choices")
                            .and_then(|c| c.get(0))
                            .and_then(|m| m.get("message"))
                            .and_then(|c| c.get("content"))
                            .and_then(|s| s.as_str())
                        {
                            Ok(ans.to_string())
                        } else if let Some(err) = v
                            .get("error")
                            .and_then(|e| e.get("message"))
                            .and_then(|m| m.as_str())
                        {
                            Err(format!("api error: {}", err))
                        } else {
                            Err("unknown api response format".to_string())
                        }
                    }
                    Err(e) => Err(format!("json parse error: {}", e)),
                }
            }
            Err(e) => match e {
                ureq::Error::Status(code, response) => {
                    let body = response
                        .into_string()
                        .unwrap_or_else(|_| "Could not read error response".into());
                    Err(format!("http error {}: {}", code, body))
                }
                ureq::Error::Transport(t) => Err(format!("transport error: {}", t)),
            },
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    result
}


fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            load_preset,
            save_preset,
            delete_preset,
            switch_preset,
            load_preset_data,
            save_preset_data,
            save_attached_files,
            load_attached_files,
            read_file_content,
            process_text
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}



