import { installBrowserApi } from "./browser-api";

await installBrowserApi();
await import("./main");
