import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { applyTheme, readTheme } from "./app/theme.ts";
import { MotionProvider } from "./shared/ui/motion.tsx";
import "@fontsource-variable/inter/index.css";
import "./style.css";

applyTheme(readTheme());
createRoot(document.getElementById("root")!).render(<MotionProvider><App /></MotionProvider>);
