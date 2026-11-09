fn main() {
    #[cfg(feature = "proof")]
    {
        let config = std::env::var("TAURI_CONFIG")
            .ok()
            .and_then(|value| serde_json::from_str::<serde_json::Value>(&value).ok());
        let identifier = config
            .as_ref()
            .and_then(|config| config["identifier"].as_str());
        assert!(
            identifier.is_some_and(|id| !id.is_empty() && id != "local.lumen.learning.tauri"),
            "Build proof bundles with --config src-tauri/tauri.proof.conf.json to keep the learner identity separate."
        );
    }
    tauri_build::build()
}
