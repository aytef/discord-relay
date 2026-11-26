import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app";
import { applyAccent } from "@/lib/theme";
import "./index.css";

applyAccent(); // vor dem ersten Zeichnen, damit nichts umspringt
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
