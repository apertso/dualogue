fn main() {
    // Tauri codegen
    #[allow(unused_must_use)]
    {
        tauri_build::try_build(tauri_build::Attributes::new());
    }

    // Embed Windows common controls v6 manifest to ensure comctl32 v6 is used.
    #[cfg(target_os = "windows")]
    {
        let mut res = tauri_winres::WindowsResource::new();
        // Enable ComCtl32 v6 to avoid TaskDialogIndirect missing entrypoint on older stacks.
        res.set_manifest(r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
    </dependentAssembly>
  </dependency>
</assembly>"#);
        let _ = res.compile();
    }
}


