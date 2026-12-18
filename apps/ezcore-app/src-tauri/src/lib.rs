use std::sync::Arc;

use ezcore_core::{ActiveLink, TransportMux};
use tauri::State;

pub struct AppState {
    pub mux: Arc<TransportMux>,
}

#[tauri::command]
async fn get_active_link(state: State<'_, AppState>) -> Result<ActiveLink, String> {
    Ok(state.mux.active_link().await)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state = AppState {
        mux: Arc::new(TransportMux::new()),
    };

    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![get_active_link])
        .run(tauri::generate_context!())
        .expect("error while running ezCORE application");
}
