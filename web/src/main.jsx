import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import WorkbenchApp from "./pages/WorkbenchApp.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <WorkbenchApp />
  </StrictMode>,
);
