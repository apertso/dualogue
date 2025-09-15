#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{env, fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::json;
#[cfg(target_os = "windows")]
use winreg::enums::*;
#[cfg(target_os = "windows")]
use winreg::RegKey;


#[derive(Default, Serialize, Deserialize, Clone)]
struct Settings {
    api_url: String,
    api_key: String,
    model: String,
    system_prompt: String,
    ac_model: String,
    ac_prompt: String,
    autocomplete_on: bool,
}

fn settings_path() -> PathBuf {
    let mut dir = dirs_next::config_dir().unwrap_or_else(|| PathBuf::from("."));
    dir.push("ai_mirror_editor");
    let _ = fs::create_dir_all(&dir);
    dir.push("settings.json");
    dir
}

fn load_settings_inner() -> Settings {
    let path = settings_path();
    if let Ok(s) = fs::read_to_string(&path) {
        if let Ok(cfg) = serde_json::from_str::<Settings>(&s) {
            return cfg;
        }
    }
    let mut s = Settings::default();
    if s.api_url.is_empty() {
        s.api_url = env::var("LLM_API_URL").unwrap_or_else(|_| "https://openrouter.ai/api/v1/chat/completions".into());
    }
    if s.api_key.is_empty() {
        s.api_key = env::var("OPENROUTER_API_KEY").unwrap_or_default();
    }
    if s.model.is_empty() {
        s.model = env::var("LLM_MODEL").unwrap_or_else(|_| "z-ai/glm-4.5-air:free".into());
    }
    if s.system_prompt.is_empty() {
        s.system_prompt = env::var("LLM_SYSTEM_PROMPT").unwrap_or_else(|_| "Перепиши текст кратко и ясно, сохрани смысл.".into());
    }
    if s.ac_model.is_empty() {
        s.ac_model = "z-ai/glm-4.5-air:free".into();
    }
    if s.ac_prompt.is_empty() {
        s.ac_prompt = "Сгенерируй подсказку для автодополнения текущего слова или фразы.".into();
    }
    s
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

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SuggRequest {
    api_url: String,
    api_key: String,
    model: String,
    prompt: String,
    context: String,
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

#[tauri::command]
async fn suggest_text(payload: SuggRequest) -> Result<String, String> {
    let result = tauri::async_runtime::spawn_blocking(move || {
        let req_body = json!({
            "model": payload.model,
            "messages": [
                { "role": "system", "content": payload.prompt },
                { "role": "user", "content": payload.context }
            ],
            "temperature": 0.6,
            "max_tokens": 128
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
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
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
                } else {
                    Err("failed to parse JSON response".to_string())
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
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            process_text,
            suggest_text
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}



